-- PaymentPoint wallet funding: admin credentials, customer virtual accounts, deposit ledger.
CREATE TABLE IF NOT EXISTS public.payment_gateway_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  business_id text,
  api_key_encrypted text,
  api_secret_encrypted text,
  bank_codes text[] NOT NULL DEFAULT ARRAY['20946'],
  connection_status text NOT NULL DEFAULT 'not_configured',
  last_checked_at timestamptz,
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT ALL ON public.payment_gateway_settings TO service_role;
ALTER TABLE public.payment_gateway_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.payment_gateway_settings (id) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.customer_virtual_accounts (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'paymentpoint',
  account_number text NOT NULL UNIQUE,
  account_name text NOT NULL,
  bank_name text NOT NULL,
  bank_code text,
  provider_customer_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.customer_virtual_accounts TO authenticated;
GRANT ALL ON public.customer_virtual_accounts TO service_role;
ALTER TABLE public.customer_virtual_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners and admins read virtual accounts" ON public.customer_virtual_accounts
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));

CREATE TABLE IF NOT EXISTS public.payment_gateway_deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'paymentpoint',
  provider_transaction_id text NOT NULL,
  user_id uuid REFERENCES public.profiles(id),
  account_number text NOT NULL,
  amount_paid_kobo bigint NOT NULL,
  credited_kobo bigint NOT NULL,
  status text NOT NULL,
  wallet_transaction_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_transaction_id)
);
CREATE INDEX IF NOT EXISTS payment_gateway_deposits_user_idx ON public.payment_gateway_deposits (user_id, created_at DESC);
GRANT SELECT ON public.payment_gateway_deposits TO authenticated;
GRANT ALL ON public.payment_gateway_deposits TO service_role;
ALTER TABLE public.payment_gateway_deposits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read deposits" ON public.payment_gateway_deposits
  FOR SELECT TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')));

-- Called only by the verified webhook (service role). Idempotent per provider transaction.
CREATE OR REPLACE FUNCTION public.credit_paymentpoint_deposit(
  _transaction_id text, _account_number text, _amount_paid_kobo bigint, _credited_kobo bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid; v_dep uuid; v_txn uuid; v_enabled boolean;
BEGIN
  IF _credited_kobo <= 0 OR _amount_paid_kobo <= 0 THEN RAISE EXCEPTION 'invalid amount'; END IF;
  SELECT enabled INTO v_enabled FROM payment_gateway_settings WHERE id;
  SELECT user_id INTO v_user FROM customer_virtual_accounts WHERE account_number = _account_number;
  INSERT INTO payment_gateway_deposits (provider_transaction_id, user_id, account_number, amount_paid_kobo, credited_kobo, status)
  VALUES (_transaction_id, v_user, _account_number, _amount_paid_kobo, _credited_kobo,
          CASE WHEN v_user IS NULL THEN 'unmatched' WHEN NOT coalesce(v_enabled,false) THEN 'held' ELSE 'processing' END)
  ON CONFLICT (provider, provider_transaction_id) DO NOTHING RETURNING id INTO v_dep;
  IF v_dep IS NULL THEN RETURN jsonb_build_object('duplicate', true); END IF;
  IF v_user IS NULL OR NOT coalesce(v_enabled,false) THEN RETURN jsonb_build_object('credited', false); END IF;
  v_txn := wallet_post(v_user, 'deposit', _credited_kobo, 'paymentpoint:' || _transaction_id, 'Wallet funding via bank transfer');
  UPDATE payment_gateway_deposits SET status = 'credited', wallet_transaction_id = v_txn WHERE id = v_dep;
  RETURN jsonb_build_object('credited', true);
END $$;
REVOKE EXECUTE ON FUNCTION public.credit_paymentpoint_deposit(text, text, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_paymentpoint_deposit(text, text, bigint, bigint) TO service_role;
