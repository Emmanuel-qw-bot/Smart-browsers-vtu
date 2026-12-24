-- Smart Browsers split wallets and verified deposit allocation.
-- Existing balances remain in wallets (now Airtime & Services Wallet).
-- A new, separate Data Wallet starts at zero for every customer.

ALTER TABLE public.wallet_transactions
  ADD COLUMN IF NOT EXISTS wallet_type text NOT NULL DEFAULT 'airtime'
  CHECK (wallet_type IN ('airtime','data'));

CREATE TABLE IF NOT EXISTS public.data_wallets (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  balance_kobo bigint NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.data_wallets TO authenticated;
GRANT ALL ON public.data_wallets TO service_role;
ALTER TABLE public.data_wallets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Read own data wallet or admin" ON public.data_wallets;
CREATE POLICY "Read own data wallet or admin" ON public.data_wallets
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

INSERT INTO public.data_wallets(user_id)
SELECT id FROM public.profiles
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.create_data_wallet_for_profile()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  INSERT INTO public.data_wallets(user_id) VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS profiles_create_data_wallet ON public.profiles;
CREATE TRIGGER profiles_create_data_wallet
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.create_data_wallet_for_profile();
REVOKE ALL ON FUNCTION public.create_data_wallet_for_profile() FROM PUBLIC, anon, authenticated;

-- Keep the established wallet_post API for Airtime & Services. New Data Wallet
-- operations use this explicitly typed, server-only function.
CREATE OR REPLACE FUNCTION public.wallet_post_to_account(
  _user_id uuid,
  _wallet_type text,
  _category public.wallet_txn_category,
  _amount_kobo bigint,
  _reference text,
  _description text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_balance bigint;
  v_id uuid;
  v_user uuid;
  v_type text;
  v_category public.wallet_txn_category;
  v_amount bigint;
BEGIN
  IF _wallet_type NOT IN ('airtime','data') THEN
    RAISE EXCEPTION 'Invalid wallet type.';
  END IF;
  IF _wallet_type = 'airtime' THEN
    RETURN public.wallet_post(_user_id, _category, _amount_kobo, _reference, _description);
  END IF;

  -- Serialize all Data Wallet postings for this customer before checking
  -- the idempotency reference, so concurrent retries cannot double-post.
  SELECT balance_kobo INTO v_balance
  FROM public.data_wallets
  WHERE user_id = _user_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data Wallet not found.'; END IF;

  SELECT id, user_id, wallet_type, category, amount_kobo
    INTO v_id, v_user, v_type, v_category, v_amount
  FROM public.wallet_transactions
  WHERE reference = _reference;

  IF v_id IS NOT NULL THEN
    IF v_user <> _user_id OR v_type <> _wallet_type
       OR v_category <> _category OR v_amount <> _amount_kobo THEN
      RAISE EXCEPTION 'Idempotency reference conflicts with a different wallet transaction.';
    END IF;
    RETURN v_id;
  END IF;
  IF v_balance + _amount_kobo < 0 THEN RAISE EXCEPTION 'Insufficient Data Wallet balance.'; END IF;

  INSERT INTO public.wallet_transactions(
    user_id, category, amount_kobo, balance_after_kobo, reference, description, wallet_type
  ) VALUES (
    _user_id, _category, _amount_kobo, v_balance + _amount_kobo, _reference, _description, 'data'
  ) RETURNING id INTO v_id;

  UPDATE public.data_wallets
  SET balance_kobo = v_balance + _amount_kobo, updated_at = now()
  WHERE user_id = _user_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.wallet_post_to_account(uuid,text,public.wallet_txn_category,bigint,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_post_to_account(uuid,text,public.wallet_txn_category,bigint,text,text)
  TO service_role;

-- Deposits remain pending until the customer explicitly allocates them.
ALTER TABLE public.payment_gateway_deposits
  ADD COLUMN IF NOT EXISTS selected_wallet_type text
  CHECK (selected_wallet_type IN ('airtime','data'));

CREATE OR REPLACE FUNCTION public.credit_paymentpoint_deposit(
  _transaction_id text,
  _account_number text,
  _amount_paid_kobo bigint,
  _credited_kobo bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_user uuid;
  v_dep public.payment_gateway_deposits%ROWTYPE;
  v_dep_id uuid;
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
  FROM public.payment_gateway_settings WHERE id = true;

  SELECT id, user_id, amount_kobo, status
    INTO v_dynamic_id, v_user, v_expected_kobo, v_dynamic_status
  FROM public.paymentpoint_dynamic_accounts
  WHERE account_number = _account_number
  FOR UPDATE;

  IF FOUND THEN
    v_is_dynamic := true;
    v_amount_matches := v_dynamic_status = 'issued'
      AND (v_expected_kobo = 0 OR v_expected_kobo = _amount_paid_kobo);
  ELSE
    SELECT user_id INTO v_user
    FROM public.customer_virtual_accounts
    WHERE account_number = _account_number;
  END IF;

  SELECT * INTO v_dep
  FROM public.payment_gateway_deposits
  WHERE provider = 'paymentpoint' AND provider_transaction_id = _transaction_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_dep.status = 'credited' THEN
      RETURN jsonb_build_object('duplicate', true, 'credited', true, 'already_allocated', true);
    END IF;
    IF v_dep.status = 'awaiting_allocation' THEN
      RETURN jsonb_build_object('duplicate', true, 'awaiting_allocation', true);
    END IF;
    IF v_dep.status = 'held' AND v_user IS NOT NULL
       AND coalesce(v_enabled,false)
       AND (NOT v_is_dynamic OR v_amount_matches) THEN
      UPDATE public.payment_gateway_deposits
      SET status='awaiting_allocation', user_id=v_user,
          amount_paid_kobo=_amount_paid_kobo, credited_kobo=_credited_kobo
      WHERE id=v_dep.id;
      RETURN jsonb_build_object('duplicate', true, 'awaiting_allocation', true, 'reconciled', true);
    END IF;
    RETURN jsonb_build_object('duplicate', true, 'awaiting_allocation', false, 'credited', false);
  END IF;

  INSERT INTO public.payment_gateway_deposits(
    provider_transaction_id,user_id,account_number,amount_paid_kobo,credited_kobo,status
  ) VALUES (
    _transaction_id,v_user,_account_number,_amount_paid_kobo,_credited_kobo,
    CASE
      WHEN v_user IS NULL THEN 'unmatched'
      WHEN NOT coalesce(v_enabled,false) THEN 'held'
      WHEN v_is_dynamic AND NOT v_amount_matches THEN 'held'
      ELSE 'awaiting_allocation'
    END
  )
  ON CONFLICT (provider,provider_transaction_id) DO NOTHING
  RETURNING id INTO v_dep_id;

  IF v_dep_id IS NULL THEN
    RETURN jsonb_build_object('duplicate',true,'awaiting_allocation',false);
  END IF;
  IF v_user IS NULL THEN RETURN jsonb_build_object('credited',false,'reason','unmatched_account'); END IF;
  IF NOT coalesce(v_enabled,false) THEN RETURN jsonb_build_object('credited',false,'reason','wallet_funding_disabled'); END IF;
  IF v_is_dynamic AND NOT v_amount_matches THEN RETURN jsonb_build_object('credited',false,'reason','dynamic_account_amount_or_status_mismatch'); END IF;

  RETURN jsonb_build_object('received',true,'awaiting_allocation',true,'credited',false);
END;
$$;
REVOKE ALL ON FUNCTION public.credit_paymentpoint_deposit(text,text,bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.credit_paymentpoint_deposit(text,text,bigint,bigint) TO service_role;

CREATE TABLE IF NOT EXISTS public.data_campaign_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL REFERENCES public.data_campaigns(id) ON DELETE CASCADE,
  qualifying_date date NOT NULL,
  funded_amount_kobo bigint NOT NULL CHECK (funded_amount_kobo >= 200000),
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','redeemed')),
  purchase_id uuid REFERENCES public.data_campaign_purchases(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  redeemed_at timestamptz,
  UNIQUE (user_id,qualifying_date)
);
CREATE INDEX IF NOT EXISTS data_campaign_entitlements_available_idx
  ON public.data_campaign_entitlements(user_id,campaign_id,status,created_at);
ALTER TABLE public.data_campaign_entitlements ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.data_campaign_entitlements TO authenticated;
GRANT ALL ON public.data_campaign_entitlements TO service_role;
DROP POLICY IF EXISTS data_campaign_entitlements_owner_read ON public.data_campaign_entitlements;
CREATE POLICY data_campaign_entitlements_owner_read ON public.data_campaign_entitlements
  FOR SELECT TO authenticated
  USING (user_id=auth.uid() OR public.has_role(auth.uid(),'admin'));

CREATE OR REPLACE FUNCTION public.allocate_paymentpoint_deposit(
  _transaction_id text,
  _wallet_type text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_dep public.payment_gateway_deposits%ROWTYPE;
  v_txn uuid;
  v_dynamic_id uuid;
  v_expected_kobo bigint;
  v_lagos_date date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_daily_funding bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to allocate this deposit.'; END IF;
  IF _wallet_type NOT IN ('airtime','data') THEN RAISE EXCEPTION 'Choose a valid wallet.'; END IF;

  SELECT * INTO v_dep
  FROM public.payment_gateway_deposits
  WHERE provider='paymentpoint'
    AND provider_transaction_id=_transaction_id
    AND user_id=v_user
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verified deposit was not found for your account.'; END IF;

  IF v_dep.status='credited' THEN
    IF v_dep.selected_wallet_type=_wallet_type THEN
      RETURN jsonb_build_object('success',true,'already_allocated',true);
    END IF;
    RAISE EXCEPTION 'This deposit has already been allocated to the other wallet.';
  END IF;
  IF v_dep.status<>'awaiting_allocation' THEN
    RAISE EXCEPTION 'This deposit is not ready for wallet allocation. Current status: %.',v_dep.status;
  END IF;

  v_txn := public.wallet_post_to_account(
    v_user,_wallet_type,'deposit'::public.wallet_txn_category,v_dep.credited_kobo,
    'paymentpoint:'||_transaction_id,
    CASE WHEN _wallet_type='data'
      THEN 'Wallet funding via PaymentPoint · Data Wallet'
      ELSE 'Wallet funding via PaymentPoint · Airtime & Services Wallet'
    END
  );

  UPDATE public.payment_gateway_deposits
  SET status='credited', selected_wallet_type=_wallet_type, wallet_transaction_id=v_txn
  WHERE id=v_dep.id;

  SELECT id,amount_kobo INTO v_dynamic_id,v_expected_kobo
  FROM public.paymentpoint_dynamic_accounts
  WHERE account_number=v_dep.account_number;
  IF FOUND AND v_expected_kobo>0 THEN
    UPDATE public.paymentpoint_dynamic_accounts
    SET status='paid',paid_at=now(),updated_at=now()
    WHERE id=v_dynamic_id AND status='issued';
  END IF;

  -- A qualifying Data Wallet funding day creates a saved entitlement.
  -- The customer can redeem it later while this campaign remains available.
  IF _wallet_type='data' THEN
    v_lagos_date := (v_dep.created_at AT TIME ZONE 'Africa/Lagos')::date;
    v_day_start := (v_lagos_date::timestamp AT TIME ZONE 'Africa/Lagos');
    v_day_end := ((v_lagos_date+1)::timestamp AT TIME ZONE 'Africa/Lagos');
    SELECT coalesce(sum(amount_paid_kobo),0) INTO v_daily_funding
    FROM public.payment_gateway_deposits
    WHERE user_id=v_user AND status='credited' AND selected_wallet_type='data'
      AND created_at>=v_day_start AND created_at<v_day_end;

    IF v_daily_funding>=200000 THEN
      INSERT INTO public.data_campaign_entitlements(user_id,campaign_id,qualifying_date,funded_amount_kobo)
      SELECT v_user,c.id,v_lagos_date,v_daily_funding
      FROM public.data_campaigns c
      WHERE c.is_active=true AND c.ends_at>now() AND c.claimed_slots<c.total_slots
      ORDER BY c.created_at DESC
      LIMIT 1
      ON CONFLICT (user_id,qualifying_date) DO NOTHING;
    END IF;
  END IF;

  RETURN jsonb_build_object('success',true,'already_allocated',false);
END;
$$;
REVOKE ALL ON FUNCTION public.allocate_paymentpoint_deposit(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.allocate_paymentpoint_deposit(text,text) TO authenticated;

-- Recreate the Arewabundle data purchase initializer so it debits Data Wallet.
CREATE OR REPLACE FUNCTION public.vtu_begin_data_purchase(
  _user_id uuid,
  _request_id uuid,
  _product_id uuid,
  _phone text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_attempt public.vtu_purchase_attempts%ROWTYPE;
  v_product public.vtu_products%ROWTYPE;
  v_provider public.vtu_providers%ROWTYPE;
  v_reference text;
BEGIN
  IF _user_id IS NULL OR _request_id IS NULL OR _product_id IS NULL THEN
    RAISE EXCEPTION 'Invalid data purchase request.';
  END IF;
  IF _phone !~ '^0[789][01][0-9]{8}$' THEN
    RAISE EXCEPTION 'Enter a valid Nigerian phone number.';
  END IF;

  SELECT * INTO v_attempt
  FROM public.vtu_purchase_attempts
  WHERE user_id=_user_id AND request_id=_request_id
  FOR UPDATE;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'reference',v_attempt.reference,'status',v_attempt.status,'amount_kobo',v_attempt.amount_kobo,
      'plan_name',coalesce((SELECT plan_name FROM public.vtu_products WHERE id=v_attempt.product_id),''),
      'network_name',v_attempt.network_name,'phone',v_attempt.phone,
      'network_id',coalesce((SELECT network_id FROM public.vtu_products WHERE id=v_attempt.product_id),0),
      'data_plan_id',coalesce((SELECT data_plan_id FROM public.vtu_products WHERE id=v_attempt.product_id),0),
      'already_existing',true,'should_send',false
    );
  END IF;

  SELECT p.* INTO v_product
  FROM public.vtu_products p
  WHERE p.id=_product_id AND p.service='data' AND p.active=true AND p.archived=false;
  IF NOT FOUND THEN RAISE EXCEPTION 'This data plan is not currently available.'; END IF;

  SELECT pr.* INTO v_provider
  FROM public.vtu_providers pr
  WHERE pr.id=v_product.provider_id
    AND pr.enabled=true AND pr.data_enabled=true
    AND pr.adapter='arewabundle';
  IF NOT FOUND THEN RAISE EXCEPTION 'This Arewabundle data plan is not enabled.'; END IF;
  IF v_product.network_id IS NULL OR v_product.data_plan_id IS NULL
     OR v_product.selling_price_kobo<=0 THEN
    RAISE EXCEPTION 'This data plan is missing a verified provider mapping or price.';
  END IF;

  v_reference := 'DATA-'||gen_random_uuid()::text;
  INSERT INTO public.vtu_purchase_attempts(
    reference,user_id,request_id,service,provider,product_id,network_name,phone,amount_kobo,status
  ) VALUES (
    v_reference,_user_id,_request_id,'data','arewabundle',_product_id,
    v_product.network_name,_phone,v_product.selling_price_kobo,'initiated'
  );

  PERFORM public.wallet_post_to_account(
    _user_id,'data','purchase'::public.wallet_txn_category,-v_product.selling_price_kobo,
    v_reference,'Data: '||v_product.plan_name||' to '||_phone||' ('||v_product.network_name||')'
  );

  UPDATE public.vtu_purchase_attempts
  SET status='debited',updated_at=now()
  WHERE reference=v_reference;

  RETURN jsonb_build_object(
    'reference',v_reference,'status','debited','amount_kobo',v_product.selling_price_kobo,
    'plan_name',v_product.plan_name,'network_name',v_product.network_name,
    'network_id',v_product.network_id,'data_plan_id',v_product.data_plan_id,
    'phone',_phone,'already_existing',false,'should_send',true
  );
END;
$$;
REVOKE ALL ON FUNCTION public.vtu_begin_data_purchase(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vtu_begin_data_purchase(uuid,uuid,uuid,text) TO service_role;

-- Campaign purchases are data purchases and debit the Data Wallet.
CREATE OR REPLACE FUNCTION public.data_campaign_init_purchase(
  _campaign_id uuid,
  _phone text,
  _request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_phone text := regexp_replace(coalesce(_phone,''), '\D', '', 'g');
  v_campaign public.data_campaigns%ROWTYPE;
  v_provider public.vtu_providers%ROWTYPE;
  v_product public.vtu_products%ROWTYPE;
  v_existing public.data_campaign_purchases%ROWTYPE;
  v_entitlement public.data_campaign_entitlements%ROWTYPE;
  v_product_matches integer;
  v_purchase_id uuid := gen_random_uuid();
  v_reference text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to purchase this campaign.'; END IF;
  IF _request_id IS NULL THEN RAISE EXCEPTION 'Purchase request ID is required.'; END IF;
  IF length(v_phone) = 13 AND left(v_phone,3) = '234' THEN
    v_phone := '0' || right(v_phone,10);
  ELSIF length(v_phone) = 10 THEN
    v_phone := '0' || v_phone;
  END IF;
  IF v_phone !~ '^0[789][01][0-9]{8}$' THEN
    RAISE EXCEPTION 'Enter a valid Nigerian phone number.';
  END IF;

  SELECT * INTO v_existing
  FROM public.data_campaign_purchases
  WHERE user_id = v_user AND request_id = _request_id;
  IF FOUND THEN
    IF v_existing.campaign_id <> _campaign_id OR v_existing.phone <> v_phone THEN
      RAISE EXCEPTION 'Purchase request ID conflicts with another purchase.';
    END IF;
    RETURN jsonb_build_object(
      'success', true, 'already_initialized', true,
      'purchase_id', v_existing.id, 'reference', v_existing.reference,
      'network', v_existing.network_name, 'provider_id', v_existing.provider_id,
      'product_id', v_existing.product_id, 'provider_adapter', v_existing.provider_adapter,
      'network_id', v_existing.network_id, 'data_plan_id', v_existing.data_plan_id,
      'plan_name', v_existing.plan_name, 'plan_size_mb', v_existing.plan_size_mb,
      'status', v_existing.status
    );
  END IF;

  SELECT * INTO v_campaign
  FROM public.data_campaigns
  WHERE id = _campaign_id
  FOR UPDATE;
  IF NOT FOUND OR NOT v_campaign.is_active OR v_campaign.ends_at <= now() THEN
    RAISE EXCEPTION 'This data campaign has ended or is unavailable.';
  END IF;
  IF v_campaign.claimed_slots >= v_campaign.total_slots THEN
    RAISE EXCEPTION 'All campaign slots have been claimed.';
  END IF;

  -- One recipient phone can receive only one promo slot in this campaign,
  -- even when the claimant uses another account or qualifying funding day.
  IF EXISTS (
    SELECT 1 FROM public.data_campaign_purchases
    WHERE campaign_id = v_campaign.id
      AND phone = v_phone
      AND status IN ('pending', 'successful', 'uncertain')
  ) THEN
    RAISE EXCEPTION 'The phone number % has already received a promotional slot in this campaign.', v_phone;
  END IF;

  SELECT * INTO v_entitlement
  FROM public.data_campaign_entitlements
  WHERE user_id=v_user AND status='available'
  ORDER BY qualifying_date,created_at
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fund your Data Wallet with ₦2,000+ in one day to unlock this offer. Once unlocked, it stays available until you use it.';
  END IF;

  SELECT * INTO v_provider
  FROM public.vtu_providers
  WHERE id = v_campaign.provider_id
    AND enabled = true AND data_enabled = true
    AND adapter IN ('arewabundle','bigisub');
  IF NOT FOUND THEN RAISE EXCEPTION 'The campaign provider is not enabled for data purchases.'; END IF;

  SELECT count(*) INTO v_product_matches
  FROM public.vtu_products
  WHERE provider_id = v_provider.id
    AND service = 'data'
    AND active = true AND archived = false
    AND lower(trim(network_name)) = lower(trim(v_campaign.network_name))
    AND lower(trim(plan_name)) = lower(trim(v_campaign.plan_name))
    AND data_size_mb = v_campaign.plan_size_mb
    AND data_plan_id IS NOT NULL;
  IF v_product_matches <> 1 THEN
    RAISE EXCEPTION 'Exactly one active provider plan must match this campaign. Resolve duplicate or missing mappings first.';
  END IF;
  SELECT * INTO v_product
  FROM public.vtu_products
  WHERE provider_id = v_provider.id
    AND service = 'data'
    AND active = true AND archived = false
    AND lower(trim(network_name)) = lower(trim(v_campaign.network_name))
    AND lower(trim(plan_name)) = lower(trim(v_campaign.plan_name))
    AND data_size_mb = v_campaign.plan_size_mb
    AND data_plan_id IS NOT NULL;

  v_reference := 'DATA-CAMPAIGN-' || v_purchase_id::text;
  PERFORM public.wallet_post_to_account(
    v_user, 'data', 'purchase'::public.wallet_txn_category,
    -v_campaign.promo_price_kobo, v_reference,
    'Data Flash Sale: ' || v_campaign.plan_name || ' · ' || v_campaign.network_name
  );

  INSERT INTO public.data_campaign_purchases (
    id, campaign_id, user_id, request_id, reference, provider_id, product_id,
    provider_adapter, network_id, data_plan_id, plan_name, plan_size_mb,
    phone, network_name, amount_kobo, status
  ) VALUES (
    v_purchase_id, v_campaign.id, v_user, _request_id, v_reference,
    v_provider.id, v_product.id, v_provider.adapter, v_product.network_id,
    v_product.data_plan_id, v_product.plan_name, v_product.data_size_mb,
    v_phone, v_campaign.network_name, v_campaign.promo_price_kobo, 'pending'
  );

  UPDATE public.data_campaigns
  SET claimed_slots = claimed_slots + 1, updated_at = now()
  WHERE id = v_campaign.id;

  UPDATE public.data_campaign_entitlements
  SET status='redeemed',campaign_id=v_campaign.id,purchase_id=v_purchase_id,redeemed_at=now()
  WHERE id=v_entitlement.id AND status='available';
  IF NOT FOUND THEN RAISE EXCEPTION 'This data promo entitlement has already been used.'; END IF;

  RETURN jsonb_build_object(
    'success', true, 'already_initialized', false,
    'purchase_id', v_purchase_id, 'reference', v_reference,
    'network', v_campaign.network_name, 'provider_id', v_provider.id,
    'product_id', v_product.id, 'provider_adapter', v_provider.adapter,
    'network_id', v_product.network_id, 'data_plan_id', v_product.data_plan_id,
    'plan_name', v_product.plan_name, 'plan_size_mb', v_campaign.plan_size_mb,
    'status', 'pending'
  );
END;
$$;

-- Campaign failure refunds go back to the Data Wallet.
CREATE OR REPLACE FUNCTION public.data_campaign_refund_purchase(
  _purchase_id uuid,
  _message text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p public.data_campaign_purchases%ROWTYPE;
  v_campaign public.data_campaigns%ROWTYPE;
  v_debit public.wallet_transactions%ROWTYPE;
  v_refund public.wallet_transactions%ROWTYPE;
  v_ref text;
BEGIN
  SELECT * INTO p FROM public.data_campaign_purchases
  WHERE id = _purchase_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign purchase not found.'; END IF;
  IF p.status = 'successful' THEN
    RAISE EXCEPTION 'A confirmed successful delivery cannot be refunded automatically.';
  END IF;
  IF p.status = 'refunded' THEN
    RETURN jsonb_build_object('success', true, 'already_refunded', true, 'status', 'refunded');
  END IF;

  SELECT * INTO v_campaign FROM public.data_campaigns
  WHERE id = p.campaign_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign funding record not found.'; END IF;

  SELECT * INTO v_debit FROM public.wallet_transactions
  WHERE reference = p.reference AND user_id = p.user_id
    AND category = 'purchase' AND amount_kobo = -p.amount_kobo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Original campaign wallet debit could not be verified.'; END IF;

  v_ref := 'refund:' || p.reference;
  SELECT * INTO v_refund FROM public.wallet_transactions WHERE reference = v_ref;
  IF NOT FOUND THEN
    PERFORM public.wallet_post_to_account(
      p.user_id,
      v_debit.wallet_type, 'refund'::public.wallet_txn_category, p.amount_kobo,
      v_ref, 'Data Flash Sale refund: ' || p.reference
    );
  ELSIF v_refund.user_id <> p.user_id OR v_refund.category <> 'refund'
      OR v_refund.wallet_type <> v_debit.wallet_type
      OR v_refund.amount_kobo <> p.amount_kobo THEN
    RAISE EXCEPTION 'Existing refund ledger entry does not match this purchase.';
  END IF;

  SELECT * INTO v_refund FROM public.wallet_transactions WHERE reference = v_ref;
  IF NOT FOUND OR v_refund.user_id <> p.user_id OR v_refund.category <> 'refund'
      OR v_refund.wallet_type <> v_debit.wallet_type
      OR v_refund.amount_kobo <> p.amount_kobo THEN
    RAISE EXCEPTION 'Wallet refund could not be verified.';
  END IF;

  UPDATE public.data_campaign_purchases
  SET status = 'refunded', provider_message = left(coalesce(_message,''),500), updated_at = now()
  WHERE id = p.id;
  UPDATE public.data_campaigns
  SET claimed_slots = greatest(0, claimed_slots - 1), updated_at = now()
  WHERE id = v_campaign.id;

  UPDATE public.data_campaign_entitlements
  SET status='available',purchase_id=NULL,redeemed_at=NULL
  WHERE user_id=p.user_id AND campaign_id=p.campaign_id AND purchase_id=p.id;

  RETURN jsonb_build_object('success', true, 'status', 'refunded', 'amount_kobo', p.amount_kobo);
END;
$$;

-- Arewabundle callback refunds for ordinary data purchases go back to Data Wallet.
CREATE OR REPLACE FUNCTION public.arewabundle_apply_webhook(
  _request_id text,
  _status text,
  _response text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_attempt public.vtu_purchase_attempts%ROWTYPE;
  v_existing_refund public.wallet_transactions%ROWTYPE;
  v_purchase public.wallet_transactions%ROWTYPE;
  v_campaign public.data_drop_campaigns%ROWTYPE;
  v_refund_user uuid;
  v_refund_amount bigint;
  v_refund_reference text;
  v_campaign_id uuid;
  v_now timestamptz := now();
BEGIN
  IF _request_id IS NULL OR length(trim(_request_id)) < 8 OR length(_request_id) > 120 THEN
    RAISE EXCEPTION 'Invalid Arewabundle request reference.';
  END IF;
  IF lower(trim(_status)) NOT IN ('success','fail') THEN
    RAISE EXCEPTION 'Unsupported Arewabundle callback status.';
  END IF;

  SELECT * INTO v_attempt
  FROM public.vtu_purchase_attempts
  WHERE reference=trim(_request_id)
    AND provider='arewabundle'
    AND service='data'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('received',true,'matched',false,'applied',false);
  END IF;

  IF lower(trim(_status))='success' THEN
    IF v_attempt.status IN ('refunded','refund_failed','debit_failed','delivery_failed') THEN
      RETURN jsonb_build_object('received',true,'matched',true,'applied',false,'reason','Transaction is already refunded or was not debited.');
    END IF;
    UPDATE public.vtu_purchase_attempts
      SET status='successful',
          provider_reference=coalesce(provider_reference,trim(_request_id)),
          provider_message=left(coalesce(nullif(_response,''),'Arewabundle webhook confirmed success.'),500),
          updated_at=v_now
      WHERE reference=v_attempt.reference
        AND status NOT IN ('refunded','refund_failed','debit_failed');
    RETURN jsonb_build_object('received',true,'matched',true,'applied',true,'status','successful');
  END IF;

  IF v_attempt.status='successful' THEN
    RETURN jsonb_build_object('received',true,'matched',true,'applied',false,'reason','Success is already final.');
  END IF;
  IF v_attempt.status='refunded' THEN
    RETURN jsonb_build_object('received',true,'matched',true,'applied',false,'status','refunded');
  END IF;
  IF v_attempt.status='delivery_failed' THEN
    RETURN jsonb_build_object('received',true,'matched',true,'applied',false,'status','delivery_failed');
  END IF;
  IF v_attempt.status='debit_failed' THEN
    RETURN jsonb_build_object('received',true,'matched',true,'applied',false,'reason','Wallet debit did not complete.');
  END IF;

  IF v_attempt.data_drop_campaign_id IS NOT NULL THEN
    -- Data Drops are prepaid in full at campaign funding. A failed recipient
    -- delivery returns the slot to the prepaid pool; it must NOT also refund
    -- the creator, otherwise the reopened slot would be unfunded.
    SELECT * INTO v_campaign
    FROM public.data_drop_campaigns
    WHERE id=v_attempt.data_drop_campaign_id
    FOR UPDATE;
    IF NOT FOUND
       OR v_campaign.creator_id<>v_attempt.user_id
       OR v_campaign.unit_price_kobo IS NULL
       OR v_campaign.unit_price_kobo<>v_attempt.amount_kobo
       OR v_attempt.data_drop_reservation_id IS NULL THEN
      RAISE EXCEPTION 'Data Drop funding or recipient association is invalid for %.',v_attempt.reference;
    END IF;
    SELECT * INTO v_purchase
    FROM public.wallet_transactions
    WHERE reference=v_campaign.funding_reference
      AND user_id=v_campaign.creator_id
      AND category='purchase'
      AND amount_kobo=-v_campaign.total_charge_kobo;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Original Data Drop funding debit could not be verified for campaign %.',v_campaign.id;
    END IF;

    UPDATE public.vtu_purchase_attempts
      SET status='delivery_failed',
          provider_reference=coalesce(provider_reference,trim(_request_id)),
          provider_message=left(coalesce(nullif(_response,''),'Arewabundle confirmed failed delivery.')||' Prepaid slot returned to campaign.',500),
          updated_at=v_now
      WHERE reference=v_attempt.reference;

    UPDATE public.data_drop_reservations
      SET status='failed'
      WHERE id=v_attempt.data_drop_reservation_id
        AND campaign_id=v_attempt.data_drop_campaign_id
        AND status='claimed'
      RETURNING campaign_id INTO v_campaign_id;
    IF FOUND THEN
      UPDATE public.data_drop_campaigns
        SET claimed_count=greatest(0,claimed_count-1),
            remaining_slots=least(max_claims,remaining_slots+1)
        WHERE id=v_campaign_id;
    END IF;

    RETURN jsonb_build_object('received',true,'matched',true,'applied',true,'status','delivery_failed',
      'message','Failed delivery returned the prepaid slot to the campaign. No second wallet refund was posted.');
  END IF;

  -- Ordinary customer purchase: verify its original wallet debit.
  v_refund_user := v_attempt.user_id;
  v_refund_amount := v_attempt.amount_kobo;
  v_refund_reference := 'refund:'||v_attempt.reference;
  SELECT * INTO v_purchase
  FROM public.wallet_transactions
  WHERE reference=v_attempt.reference
    AND user_id=v_attempt.user_id
    AND category='purchase'
    AND amount_kobo=-v_attempt.amount_kobo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase debit could not be verified for Arewabundle reference %.',v_attempt.reference;
  END IF;

  -- Synchronous fail handling may already have posted this exact refund.
  -- Reuse it only when every ledger attribute matches.
  SELECT * INTO v_existing_refund
  FROM public.wallet_transactions
  WHERE reference=v_refund_reference;

  IF FOUND THEN
    IF v_existing_refund.user_id<>v_refund_user
       OR v_existing_refund.category<>'refund'
       OR v_existing_refund.amount_kobo<>v_refund_amount THEN
      RAISE EXCEPTION 'Existing refund ledger entry does not match Arewabundle reference %.',v_attempt.reference;
    END IF;
  ELSE
    PERFORM public.wallet_post_to_account(
      v_refund_user,
      v_purchase.wallet_type,
      'refund'::public.wallet_txn_category,
      v_refund_amount,
      v_refund_reference,
      'Arewabundle confirmed failed data delivery '||v_attempt.reference
    );
  END IF;

  SELECT * INTO v_existing_refund
  FROM public.wallet_transactions
  WHERE reference=v_refund_reference;
  IF NOT FOUND
     OR v_existing_refund.user_id<>v_refund_user
     OR v_existing_refund.category<>'refund'
     OR v_existing_refund.wallet_type<>v_purchase.wallet_type
     OR v_existing_refund.amount_kobo<>v_refund_amount THEN
    RAISE EXCEPTION 'Arewabundle failure refund could not be verified for %.',v_attempt.reference;
  END IF;

  UPDATE public.vtu_purchase_attempts
    SET status='refunded',
        provider_reference=coalesce(provider_reference,trim(_request_id)),
        provider_message=left(coalesce(nullif(_response,''),'Arewabundle webhook confirmed failure.')||' Wallet refund verified.',500),
        updated_at=v_now
    WHERE reference=v_attempt.reference;

  IF v_attempt.data_drop_reservation_id IS NOT NULL THEN
    UPDATE public.data_drop_reservations
      SET status='failed'
      WHERE id=v_attempt.data_drop_reservation_id
        AND campaign_id=v_attempt.data_drop_campaign_id
        AND status='claimed'
      RETURNING campaign_id INTO v_campaign_id;
    IF FOUND THEN
      UPDATE public.data_drop_campaigns
        SET claimed_count=greatest(0,claimed_count-1),
            remaining_slots=least(max_claims,remaining_slots+1)
        WHERE id=v_campaign_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('received',true,'matched',true,'applied',true,'status','refunded');
END;
$$;


-- Data Drop is also a data-delivery product: new creator funding is charged
-- to the Data Wallet. Failed slots refund the same wallet used for the
-- original campaign funding, preserving compatibility with older campaigns.
CREATE OR REPLACE FUNCTION public.data_drop_fund_campaign(_campaign_id uuid,_creator_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.data_drop_campaigns%ROWTYPE; p public.vtu_products%ROWTYPE;
 v_price bigint; v_total bigint; v_ref text; n integer;
BEGIN
 SELECT * INTO c FROM public.data_drop_campaigns WHERE id=_campaign_id FOR UPDATE;
 IF NOT FOUND OR c.creator_id<>_creator_id THEN RAISE EXCEPTION 'Data Drop not found.'; END IF;
 IF c.status IN ('funded','active') THEN
   RETURN jsonb_build_object('success',true,'already_funded',true,'reference',c.funding_reference,
     'total_charge_kobo',c.total_charge_kobo,'status',c.status,'code',c.code);
 END IF;
 IF c.status<>'draft' THEN RAISE EXCEPTION 'Only a draft Data Drop can be funded.'; END IF;
 SELECT count(*) INTO n FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.data_plan_id IS NOT NULL
   AND x.selling_price_kobo>0 AND v.enabled=true AND v.data_enabled=true
   AND v.adapter IN ('arewabundle','bigisub');
 IF n<>1 THEN RAISE EXCEPTION 'An exact unique active Arewabundle or Bigisub plan is required.'; END IF;
 SELECT x.* INTO p FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.data_plan_id IS NOT NULL
   AND x.selling_price_kobo>0 AND v.enabled=true AND v.data_enabled=true
   AND v.adapter IN ('arewabundle','bigisub');
 v_price:=p.selling_price_kobo; v_total:=v_price*c.max_claims;
 IF v_total<=0 OR v_total>9000000000000000 THEN RAISE EXCEPTION 'Calculated Data Drop price is invalid.'; END IF;
 v_ref:='DATA-DROP-'||c.id::text;
 PERFORM public.wallet_post_to_account(_creator_id,'data','purchase'::public.wallet_txn_category,-v_total,v_ref,
   'Data Drop funding: '||c.title||' · '||c.max_claims||' slots · '||c.network);
 UPDATE public.data_drop_campaigns SET status='active',product_id=p.id,
   unit_price_kobo=v_price,total_charge_kobo=v_total,funding_reference=v_ref,
   funded_at=now(),expires_at=now()+interval '24 hours'
 WHERE id=c.id;
 RETURN jsonb_build_object('success',true,'already_funded',false,'reference',v_ref,
   'total_charge_kobo',v_total,'unit_price_kobo',v_price,'status','active','code',c.code,
   'message','Data Wallet debited once and the Data Drop link is live for 24 hours.');
END $$;
REVOKE ALL ON FUNCTION public.data_drop_fund_campaign(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.data_drop_fund_campaign(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.data_drop_refund_failed_slot(_request_id text,_response text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.vtu_purchase_attempts%ROWTYPE; c public.data_drop_campaigns%ROWTYPE;
 tx public.wallet_transactions%ROWTYPE; refund_ref text; existing public.wallet_transactions%ROWTYPE;
BEGIN
 SELECT * INTO a FROM public.vtu_purchase_attempts
 WHERE reference=trim(_request_id) AND service='data' FOR UPDATE;
 IF NOT FOUND OR a.data_drop_campaign_id IS NULL OR a.data_drop_reservation_id IS NULL THEN
   RAISE EXCEPTION 'Data Drop delivery attempt not found.';
 END IF;
 SELECT * INTO c FROM public.data_drop_campaigns WHERE id=a.data_drop_campaign_id FOR UPDATE;
 IF NOT FOUND OR c.creator_id<>a.user_id OR c.unit_price_kobo<>a.amount_kobo THEN
   RAISE EXCEPTION 'Data Drop creator funding verification failed.';
 END IF;
 IF a.status='successful' THEN
   RETURN jsonb_build_object('success',true,'status','successful','already_settled',true);
 END IF;
 refund_ref:='refund:'||a.reference;
 SELECT * INTO tx FROM public.wallet_transactions
 WHERE reference=c.funding_reference AND user_id=c.creator_id
   AND category='purchase' AND amount_kobo=-c.total_charge_kobo;
 IF NOT FOUND THEN RAISE EXCEPTION 'Original campaign funding debit could not be verified.'; END IF;
 SELECT * INTO existing FROM public.wallet_transactions WHERE reference=refund_ref;
 IF FOUND THEN
   IF existing.user_id<>c.creator_id OR existing.category<>'refund'
      OR existing.wallet_type<>tx.wallet_type OR existing.amount_kobo<>a.amount_kobo THEN
     RAISE EXCEPTION 'Existing slot refund does not match this delivery.';
   END IF;
 ELSE
   PERFORM public.wallet_post_to_account(c.creator_id,tx.wallet_type,'refund'::public.wallet_txn_category,a.amount_kobo,
     refund_ref,'Data Drop slot refund: provider confirmed failed delivery '||a.reference);
 END IF;
 SELECT * INTO existing FROM public.wallet_transactions WHERE reference=refund_ref;
 IF NOT FOUND OR existing.user_id<>c.creator_id OR existing.category<>'refund'
    OR existing.wallet_type<>tx.wallet_type OR existing.amount_kobo<>a.amount_kobo THEN
   RAISE EXCEPTION 'Creator slot refund could not be verified.';
 END IF;
 UPDATE public.vtu_purchase_attempts SET status='refunded',
   provider_message=left(coalesce(nullif(_response,''),'Provider confirmed failed Data Drop delivery.')||' Creator slot refund verified.',
   500),updated_at=now() WHERE reference=a.reference;
 UPDATE public.data_drop_reservations SET status='failed'
 WHERE id=a.data_drop_reservation_id AND campaign_id=a.data_drop_campaign_id AND status='claimed';
 RETURN jsonb_build_object('success',true,'status','refunded','amount_kobo',a.amount_kobo);
END $$;
REVOKE EXECUTE ON FUNCTION public.data_drop_fund_campaign(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.data_drop_fund_campaign(uuid,uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.data_drop_refund_failed_slot(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.data_drop_refund_failed_slot(text,text) TO service_role;
