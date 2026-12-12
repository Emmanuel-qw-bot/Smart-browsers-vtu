-- Data Flash Sale Campaigns: atomic slot reservation, wallet debit and settlement.
CREATE TABLE IF NOT EXISTS public.data_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  is_active boolean NOT NULL DEFAULT false,
  network_name text NOT NULL CHECK (char_length(trim(network_name)) BETWEEN 2 AND 40),
  plan_name text NOT NULL CHECK (char_length(trim(plan_name)) BETWEEN 2 AND 100),
  plan_size_mb integer NOT NULL CHECK (plan_size_mb BETWEEN 1 AND 1000000),
  provider_id uuid NOT NULL REFERENCES public.vtu_providers(id) ON DELETE RESTRICT,
  promo_price_kobo bigint NOT NULL CHECK (promo_price_kobo > 0 AND promo_price_kobo <= 10000000),
  normal_price_kobo bigint NOT NULL CHECK (normal_price_kobo >= promo_price_kobo AND normal_price_kobo <= 10000000),
  total_slots integer NOT NULL CHECK (total_slots BETWEEN 1 AND 100000),
  claimed_slots integer NOT NULL DEFAULT 0 CHECK (claimed_slots >= 0 AND claimed_slots <= total_slots),
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.data_campaign_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.data_campaigns(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  reference text NOT NULL UNIQUE,
  provider_id uuid NOT NULL REFERENCES public.vtu_providers(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.vtu_products(id) ON DELETE RESTRICT,
  provider_adapter text NOT NULL CHECK (provider_adapter IN ('arewabundle','bigisub')),
  network_id integer NOT NULL CHECK (network_id > 0),
  data_plan_id integer NOT NULL CHECK (data_plan_id > 0),
  plan_name text NOT NULL,
  plan_size_mb integer NOT NULL CHECK (plan_size_mb BETWEEN 1 AND 1000000),
  phone text NOT NULL CHECK (phone ~ '^0[789][01][0-9]{8}$'),
  network_name text NOT NULL,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','uncertain','successful','refunded')),
  provider_reference text,
  provider_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, request_id)
);

CREATE INDEX IF NOT EXISTS data_campaigns_active_ends_idx
  ON public.data_campaigns(is_active, ends_at);
CREATE INDEX IF NOT EXISTS data_campaign_purchases_campaign_created_idx
  ON public.data_campaign_purchases(campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS data_campaign_purchases_user_created_idx
  ON public.data_campaign_purchases(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS data_campaign_purchases_provider_reference_unique
  ON public.data_campaign_purchases(provider_reference)
  WHERE provider_reference IS NOT NULL;

ALTER TABLE public.data_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_campaign_purchases ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.data_campaigns TO authenticated;
GRANT SELECT ON public.data_campaign_purchases TO authenticated;
GRANT ALL ON public.data_campaigns, public.data_campaign_purchases TO service_role;

DROP POLICY IF EXISTS data_campaigns_customer_read ON public.data_campaigns;
CREATE POLICY data_campaigns_customer_read ON public.data_campaigns
  FOR SELECT TO authenticated
  USING (
    (is_active = true AND ends_at > now() AND claimed_slots < total_slots)
    OR public.has_role(auth.uid(), 'admin')
  );

DROP POLICY IF EXISTS data_campaigns_admin_write ON public.data_campaigns;
CREATE POLICY data_campaigns_admin_write ON public.data_campaigns
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS data_campaign_purchases_read ON public.data_campaign_purchases;
CREATE POLICY data_campaign_purchases_read ON public.data_campaign_purchases
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

REVOKE INSERT, UPDATE, DELETE ON public.data_campaign_purchases FROM anon, authenticated;

-- A client-generated request ID makes retries of the same purchase idempotent.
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
  PERFORM public.wallet_post(
    v_user, 'purchase'::public.wallet_txn_category,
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

CREATE OR REPLACE FUNCTION public.data_campaign_finalize_success(
  _purchase_id uuid,
  _provider_txn text,
  _message text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE p public.data_campaign_purchases%ROWTYPE;
BEGIN
  SELECT * INTO p FROM public.data_campaign_purchases
  WHERE id = _purchase_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign purchase not found.'; END IF;
  IF p.status = 'refunded' THEN
    RAISE EXCEPTION 'A refunded campaign purchase cannot be marked successful automatically.';
  END IF;
  IF p.status = 'successful' THEN
    RETURN jsonb_build_object('success', true, 'already_settled', true, 'status', 'successful');
  END IF;
  UPDATE public.data_campaign_purchases
  SET status = 'successful',
      provider_reference = nullif(left(coalesce(_provider_txn,''),160),''),
      provider_message = left(coalesce(_message,''),500),
      updated_at = now()
  WHERE id = p.id;
  RETURN jsonb_build_object('success', true, 'status', 'successful');
END;
$$;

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
    PERFORM public.wallet_post(
      p.user_id, 'refund'::public.wallet_txn_category, p.amount_kobo,
      v_ref, 'Data Flash Sale refund: ' || p.reference
    );
  ELSIF v_refund.user_id <> p.user_id OR v_refund.category <> 'refund'
      OR v_refund.amount_kobo <> p.amount_kobo THEN
    RAISE EXCEPTION 'Existing refund ledger entry does not match this purchase.';
  END IF;

  SELECT * INTO v_refund FROM public.wallet_transactions WHERE reference = v_ref;
  IF NOT FOUND OR v_refund.user_id <> p.user_id OR v_refund.category <> 'refund'
      OR v_refund.amount_kobo <> p.amount_kobo THEN
    RAISE EXCEPTION 'Wallet refund could not be verified.';
  END IF;

  UPDATE public.data_campaign_purchases
  SET status = 'refunded', provider_message = left(coalesce(_message,''),500), updated_at = now()
  WHERE id = p.id;
  UPDATE public.data_campaigns
  SET claimed_slots = greatest(0, claimed_slots - 1), updated_at = now()
  WHERE id = v_campaign.id;

  RETURN jsonb_build_object('success', true, 'status', 'refunded', 'amount_kobo', p.amount_kobo);
END;
$$;

REVOKE ALL ON FUNCTION public.data_campaign_init_purchase(uuid,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.data_campaign_init_purchase(uuid,text,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.data_campaign_finalize_success(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.data_campaign_finalize_success(uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.data_campaign_refund_purchase(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.data_campaign_refund_purchase(uuid,text) TO service_role;
