-- PaymentPoint only confirmed OPay dynamic accounts for this integration.
-- Store keyed fingerprints of customer BVN/NIN, never the raw identifier.
UPDATE public.payment_gateway_settings
SET bank_codes = ARRAY['20897'], updated_at = now()
WHERE id = true;

CREATE TABLE IF NOT EXISTS public.paymentpoint_customer_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  identity_type text NOT NULL CHECK (identity_type IN ('bvn','nin')),
  identity_fingerprint text NOT NULL CHECK (identity_fingerprint ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT paymentpoint_identity_unique_per_type UNIQUE (identity_type, identity_fingerprint),
  CONSTRAINT paymentpoint_one_identifier_of_each_type_per_user UNIQUE (user_id, identity_type)
);
ALTER TABLE public.paymentpoint_customer_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paymentpoint_customer_identities FROM anon, authenticated;
GRANT ALL ON public.paymentpoint_customer_identities TO service_role;

CREATE TABLE IF NOT EXISTS public.paymentpoint_dynamic_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  identity_id uuid NOT NULL REFERENCES public.paymentpoint_customer_identities(id),
  account_number text UNIQUE,
  account_name text,
  bank_name text NOT NULL DEFAULT 'OPay',
  bank_code text NOT NULL DEFAULT '20897',
  provider_customer_id text,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  status text NOT NULL DEFAULT 'creating'
    CHECK (status IN ('creating','issued','paid','failed','review_required')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS paymentpoint_one_open_dynamic_account_per_user
  ON public.paymentpoint_dynamic_accounts(user_id)
  WHERE status IN ('creating','issued');
CREATE INDEX IF NOT EXISTS paymentpoint_dynamic_accounts_user_created_idx
  ON public.paymentpoint_dynamic_accounts(user_id, created_at DESC);
ALTER TABLE public.paymentpoint_dynamic_accounts ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.paymentpoint_dynamic_accounts TO authenticated;
GRANT ALL ON public.paymentpoint_dynamic_accounts TO service_role;
CREATE POLICY "Owners and admins read OPay dynamic accounts"
  ON public.paymentpoint_dynamic_accounts FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));

-- Extend the existing idempotent webhook settlement to support amount-specific OPay accounts.
CREATE OR REPLACE FUNCTION public.credit_paymentpoint_deposit(
  _transaction_id text, _account_number text, _amount_paid_kobo bigint, _credited_kobo bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid;
  v_dep uuid;
  v_txn uuid;
  v_enabled boolean;
  v_dynamic_id uuid;
  v_expected_kobo bigint;
  v_dynamic_status text;
  v_is_dynamic boolean := false;
  v_amount_matches boolean := false;
BEGIN
  IF _credited_kobo <= 0 OR _amount_paid_kobo <= 0 OR _credited_kobo > _amount_paid_kobo THEN
    RAISE EXCEPTION 'invalid amount';
  END IF;

  SELECT enabled INTO v_enabled FROM payment_gateway_settings WHERE id;

  SELECT id, user_id, amount_kobo, status
    INTO v_dynamic_id, v_user, v_expected_kobo, v_dynamic_status
    FROM paymentpoint_dynamic_accounts
    WHERE account_number = _account_number
    FOR UPDATE;

  IF FOUND THEN
    v_is_dynamic := true;
    v_amount_matches := (v_dynamic_status = 'issued' AND v_expected_kobo = _amount_paid_kobo);
  ELSE
    SELECT user_id INTO v_user
      FROM customer_virtual_accounts
      WHERE account_number = _account_number;
  END IF;

  INSERT INTO payment_gateway_deposits (
    provider_transaction_id, user_id, account_number, amount_paid_kobo, credited_kobo, status
  )
  VALUES (
    _transaction_id, v_user, _account_number, _amount_paid_kobo, _credited_kobo,
    CASE
      WHEN v_user IS NULL THEN 'unmatched'
      WHEN NOT coalesce(v_enabled,false) THEN 'held'
      WHEN v_is_dynamic AND NOT v_amount_matches THEN 'held'
      ELSE 'processing'
    END
  )
  ON CONFLICT (provider, provider_transaction_id) DO NOTHING
  RETURNING id INTO v_dep;

  IF v_dep IS NULL THEN RETURN jsonb_build_object('duplicate', true); END IF;
  IF v_user IS NULL THEN RETURN jsonb_build_object('credited', false, 'reason', 'unmatched_account'); END IF;
  IF NOT coalesce(v_enabled,false) THEN RETURN jsonb_build_object('credited', false, 'reason', 'wallet_funding_disabled'); END IF;
  IF v_is_dynamic AND NOT v_amount_matches THEN
    RETURN jsonb_build_object('credited', false, 'reason', 'dynamic_account_amount_or_status_mismatch');
  END IF;

  v_txn := wallet_post(v_user, 'deposit', _credited_kobo,
    'paymentpoint:' || _transaction_id, 'Wallet funding via PaymentPoint OPay dynamic account');

  UPDATE payment_gateway_deposits
    SET status = 'credited', wallet_transaction_id = v_txn
    WHERE id = v_dep;

  IF v_is_dynamic THEN
    UPDATE paymentpoint_dynamic_accounts
      SET status = 'paid', updated_at = now()
      WHERE id = v_dynamic_id AND status = 'issued';
  END IF;

  RETURN jsonb_build_object('credited', true);
END $$;

REVOKE EXECUTE ON FUNCTION public.credit_paymentpoint_deposit(text, text, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_paymentpoint_deposit(text, text, bigint, bigint) TO service_role;
