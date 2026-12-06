-- Convert PaymentPoint customer funding accounts to permanent PalmPay accounts.
-- A zero amount_kobo identifies a permanent account: it accepts any positive transfer.
-- Dynamic legacy rows retain exact-amount matching.
ALTER TABLE public.paymentpoint_dynamic_accounts
  DROP CONSTRAINT IF EXISTS paymentpoint_dynamic_accounts_amount_kobo_check;

ALTER TABLE public.paymentpoint_dynamic_accounts
  ADD CONSTRAINT paymentpoint_dynamic_accounts_amount_kobo_check
  CHECK (amount_kobo >= 0);

ALTER TABLE public.paymentpoint_dynamic_accounts
  ALTER COLUMN bank_name SET DEFAULT 'PalmPay',
  ALTER COLUMN bank_code SET DEFAULT '20946';

UPDATE public.paymentpoint_dynamic_accounts
SET bank_name = 'PalmPay',
    bank_code = '20946',
    amount_kobo = 0
WHERE status IN ('creating','issued','review_required')
  AND account_number IS NULL;

CREATE OR REPLACE FUNCTION public.credit_paymentpoint_deposit(
  _transaction_id text,
  _account_number text,
  _amount_paid_kobo bigint,
  _credited_kobo bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid;
  v_dep public.payment_gateway_deposits%ROWTYPE;
  v_dep_id uuid;
  v_txn uuid;
  v_enabled boolean;
  v_dynamic_id uuid;
  v_expected_kobo bigint;
  v_dynamic_status text;
  v_is_dynamic boolean := false;
  v_amount_matches boolean := false;
BEGIN
  IF coalesce(length(trim(_transaction_id)),0) < 3
     OR coalesce(length(trim(_account_number)),0) < 9
     OR _amount_paid_kobo <= 0
     OR _credited_kobo <= 0
     OR _credited_kobo > _amount_paid_kobo THEN
    RAISE EXCEPTION 'invalid PaymentPoint settlement details';
  END IF;

  SELECT enabled INTO v_enabled
  FROM public.payment_gateway_settings
  WHERE id = true;

  SELECT id, user_id, amount_kobo, status
    INTO v_dynamic_id, v_user, v_expected_kobo, v_dynamic_status
  FROM public.paymentpoint_dynamic_accounts
  WHERE account_number = _account_number
  FOR UPDATE;

  IF FOUND THEN
    v_is_dynamic := true;
    v_amount_matches :=
      v_dynamic_status = 'issued'
      AND (v_expected_kobo = 0 OR v_expected_kobo = _amount_paid_kobo);
  ELSE
    SELECT user_id INTO v_user
    FROM public.customer_virtual_accounts
    WHERE account_number = _account_number;
  END IF;

  SELECT * INTO v_dep
  FROM public.payment_gateway_deposits
  WHERE provider = 'paymentpoint'
    AND provider_transaction_id = _transaction_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_dep.status = 'credited' THEN
      RETURN jsonb_build_object('duplicate', true, 'credited', true);
    END IF;

    IF v_dep.status = 'held'
       AND v_user IS NOT NULL
       AND coalesce(v_enabled,false)
       AND (NOT v_is_dynamic OR v_amount_matches) THEN
      v_txn := public.wallet_post(
        v_user,
        'deposit',
        _credited_kobo,
        'paymentpoint:' || _transaction_id,
        'Wallet funding via PaymentPoint PalmPay dynamic account'
      );
      UPDATE public.payment_gateway_deposits
      SET status = 'credited',
          user_id = v_user,
          wallet_transaction_id = v_txn,
          credited_kobo = _credited_kobo
      WHERE id = v_dep.id;

      IF v_is_dynamic AND v_expected_kobo > 0 THEN
        UPDATE public.paymentpoint_dynamic_accounts
        SET status = 'paid', paid_at = now(), updated_at = now()
        WHERE id = v_dynamic_id AND status = 'issued';
      END IF;

      RETURN jsonb_build_object('duplicate', true, 'credited', true, 'reconciled', true);
    END IF;

    RETURN jsonb_build_object('duplicate', true, 'credited', false);
  END IF;

  INSERT INTO public.payment_gateway_deposits (
    provider_transaction_id,
    user_id,
    account_number,
    amount_paid_kobo,
    credited_kobo,
    status
  )
  VALUES (
    _transaction_id,
    v_user,
    _account_number,
    _amount_paid_kobo,
    _credited_kobo,
    CASE
      WHEN v_user IS NULL THEN 'unmatched'
      WHEN NOT coalesce(v_enabled,false) THEN 'held'
      WHEN v_is_dynamic AND NOT v_amount_matches THEN 'held'
      ELSE 'processing'
    END
  )
  ON CONFLICT (provider, provider_transaction_id) DO NOTHING
  RETURNING id INTO v_dep_id;

  IF v_dep_id IS NULL THEN
    RETURN jsonb_build_object('duplicate', true, 'credited', false);
  END IF;
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('credited', false, 'reason', 'unmatched_account');
  END IF;
  IF NOT coalesce(v_enabled,false) THEN
    RETURN jsonb_build_object('credited', false, 'reason', 'wallet_funding_disabled');
  END IF;
  IF v_is_dynamic AND NOT v_amount_matches THEN
    RETURN jsonb_build_object('credited', false, 'reason', 'dynamic_account_amount_or_status_mismatch');
  END IF;

  v_txn := public.wallet_post(
    v_user,
    'deposit',
    _credited_kobo,
    'paymentpoint:' || _transaction_id,
    CASE WHEN v_is_dynamic
      THEN 'Wallet funding via PaymentPoint PalmPay dynamic account'
      ELSE 'Wallet funding via PaymentPoint bank transfer'
    END
  );

  UPDATE public.payment_gateway_deposits
  SET status = 'credited', wallet_transaction_id = v_txn
  WHERE id = v_dep_id;

  IF v_is_dynamic AND v_expected_kobo > 0 THEN
    UPDATE public.paymentpoint_dynamic_accounts
    SET status = 'paid', paid_at = now(), updated_at = now()
    WHERE id = v_dynamic_id AND status = 'issued';
  END IF;

  RETURN jsonb_build_object('credited', true);
END
$$;

-- Preserve account_request table name for compatibility with deployed code.
