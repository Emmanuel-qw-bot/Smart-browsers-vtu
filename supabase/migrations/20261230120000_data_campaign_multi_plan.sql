-- Support up to three plans under one network and one shared campaign slot pool.
-- Existing campaign and purchase rows are retained; legacy campaigns are backfilled as one-plan campaigns.

CREATE TABLE IF NOT EXISTS public.data_campaign_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.data_campaigns(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.vtu_products(id) ON DELETE RESTRICT,
  plan_name text NOT NULL CHECK (char_length(trim(plan_name)) BETWEEN 2 AND 100),
  plan_size_mb integer NOT NULL CHECK (plan_size_mb BETWEEN 1 AND 1000000),
  promo_price_kobo bigint NOT NULL CHECK (promo_price_kobo > 0 AND promo_price_kobo <= 10000000),
  normal_price_kobo bigint NOT NULL CHECK (normal_price_kobo >= promo_price_kobo AND normal_price_kobo <= 10000000),
  sort_order smallint NOT NULL CHECK (sort_order BETWEEN 1 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, sort_order),
  UNIQUE (campaign_id, product_id)
);

-- Keep every existing campaign purchasable as a one-plan campaign after this migration.
INSERT INTO public.data_campaign_plans
  (campaign_id, product_id, plan_name, plan_size_mb, promo_price_kobo, normal_price_kobo, sort_order)
SELECT c.id, product.id, c.plan_name, c.plan_size_mb,
       c.promo_price_kobo, c.normal_price_kobo, 1
FROM public.data_campaigns c
LEFT JOIN LATERAL (
  SELECT p.id
  FROM public.vtu_products p
  WHERE p.provider_id = c.provider_id
    AND p.service = 'data'
    AND p.active = true AND p.archived = false
    AND lower(trim(p.network_name)) = lower(trim(c.network_name))
    AND lower(trim(p.plan_name)) = lower(trim(c.plan_name))
    AND p.data_size_mb = c.plan_size_mb
    AND p.data_plan_id IS NOT NULL
  ORDER BY p.id
  LIMIT 1
) product ON true
WHERE NOT EXISTS (
  SELECT 1 FROM public.data_campaign_plans cp WHERE cp.campaign_id = c.id
);

-- Keep the selected plan identity with the purchase even if an admin later edits
-- or removes that plan from the campaign. It is intentionally not a foreign key.
ALTER TABLE public.data_campaign_purchases
  ADD COLUMN IF NOT EXISTS campaign_plan_id uuid;

CREATE INDEX IF NOT EXISTS data_campaign_plans_campaign_order_idx
  ON public.data_campaign_plans(campaign_id, sort_order);

ALTER TABLE public.data_campaign_plans ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.data_campaign_plans TO authenticated;
GRANT ALL ON public.data_campaign_plans TO service_role;

DROP POLICY IF EXISTS data_campaign_plans_customer_read ON public.data_campaign_plans;
CREATE POLICY data_campaign_plans_customer_read ON public.data_campaign_plans
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.data_campaigns c
      WHERE c.id = data_campaign_plans.campaign_id
        AND c.is_active = true
        AND c.ends_at > now()
        AND c.claimed_slots < c.total_slots
    )
    OR public.has_role(auth.uid(), 'admin')
  );

REVOKE INSERT, UPDATE, DELETE ON public.data_campaign_plans FROM anon, authenticated;

-- Admin save is performed through the service-role server function, which has already
-- checked the signed-in user's admin role. All parent/child changes are atomic here.
CREATE OR REPLACE FUNCTION public.admin_save_data_campaign(
  _campaign_id uuid,
  _is_active boolean,
  _network_name text,
  _provider_id uuid,
  _total_slots integer,
  _starts_at timestamptz,
  _ends_at timestamptz,
  _plans jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_campaign_id uuid := coalesce(_campaign_id, gen_random_uuid());
  v_provider public.vtu_providers%ROWTYPE;
  v_product public.vtu_products%ROWTYPE;
  v_first_product public.vtu_products%ROWTYPE;
  v_item jsonb;
  v_product_id uuid;
  v_promo bigint;
  v_normal bigint;
  v_count integer := 0;
  v_matching_count integer := 0;
  v_order integer := 0;
  v_campaign public.data_campaigns%ROWTYPE;
BEGIN
  IF _network_name IS NULL OR char_length(trim(_network_name)) < 2
     OR char_length(trim(_network_name)) > 40 THEN
    RAISE EXCEPTION 'Choose one valid campaign network.';
  END IF;
  IF _total_slots IS NULL OR _total_slots < 1 OR _total_slots > 100000 THEN
    RAISE EXCEPTION 'Total slots must be between 1 and 100000.';
  END IF;
  IF _starts_at IS NULL OR _ends_at IS NULL OR _ends_at <= _starts_at THEN
    RAISE EXCEPTION 'Sale end time must be later than its start time.';
  END IF;
  IF _plans IS NULL OR jsonb_typeof(_plans) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A campaign must contain between one and three plans.';
  END IF;
  IF jsonb_array_length(_plans) NOT BETWEEN 1 AND 3 THEN
    RAISE EXCEPTION 'A campaign must contain between one and three plans.';
  END IF;

  SELECT * INTO v_provider
  FROM public.vtu_providers
  WHERE id = _provider_id
    AND enabled = true AND data_enabled = true
    AND adapter IN ('arewabundle','bigisub')
    AND (adapter <> 'bigisub' OR connection_status = 'authenticated');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose an enabled provider with data purchases available.';
  END IF;

  -- Validate every selected exact provider product before changing any campaign rows.
  FOR v_item IN SELECT value FROM jsonb_array_elements(_plans)
  LOOP
    v_order := v_order + 1;
    BEGIN
      v_product_id := (v_item->>'productId')::uuid;
      v_promo := (v_item->>'promoPriceKobo')::bigint;
      v_normal := (v_item->>'normalPriceKobo')::bigint;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Each campaign plan needs a valid provider product and both prices.';
    END;

    SELECT * INTO v_product
    FROM public.vtu_products
    WHERE id = v_product_id
      AND provider_id = _provider_id
      AND service = 'data'
      AND active = true AND archived = false
      AND data_plan_id IS NOT NULL
      AND data_size_mb IS NOT NULL
      AND lower(trim(network_name)) = lower(trim(_network_name));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Every campaign plan must be an active data product on the selected provider and same network.';
    END IF;
    IF v_promo IS NULL OR v_normal IS NULL OR v_promo <= 0
       OR v_promo > 10000000 OR v_normal < v_promo OR v_normal > 10000000 THEN
      RAISE EXCEPTION 'Each normal price must be greater than or equal to its campaign price.';
    END IF;
    SELECT count(*) INTO v_matching_count
    FROM public.vtu_products p
    WHERE p.provider_id = _provider_id
      AND p.service = 'data'
      AND p.active = true AND p.archived = false
      AND p.data_plan_id IS NOT NULL
      AND lower(trim(p.network_name)) = lower(trim(_network_name))
      AND lower(trim(p.plan_name)) = lower(trim(v_product.plan_name))
      AND p.data_size_mb = v_product.data_size_mb;
    IF v_matching_count <> 1 THEN
      RAISE EXCEPTION 'Exactly one active provider product must match each campaign plan.';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM jsonb_array_elements(_plans) WITH ORDINALITY AS prior(value, ordinality)
      WHERE prior.value->>'productId' = v_product_id::text
        AND prior.ordinality < v_order
    ) THEN
      RAISE EXCEPTION 'A provider data plan can only be added once to a campaign.';
    END IF;

    IF v_order = 1 THEN v_first_product := v_product; END IF;
    v_count := v_count + 1;
  END LOOP;

  IF _campaign_id IS NOT NULL THEN
    SELECT * INTO v_campaign
    FROM public.data_campaigns
    WHERE id = _campaign_id
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found.'; END IF;
    IF _total_slots < v_campaign.claimed_slots THEN
      RAISE EXCEPTION 'Total slots cannot be lower than slots already claimed.';
    END IF;

    UPDATE public.data_campaigns
    SET is_active = coalesce(_is_active, false),
        network_name = trim(_network_name),
        plan_name = v_first_product.plan_name,
        plan_size_mb = v_first_product.data_size_mb,
        provider_id = _provider_id,
        promo_price_kobo = (( _plans->0->>'promoPriceKobo')::bigint),
        normal_price_kobo = (( _plans->0->>'normalPriceKobo')::bigint),
        total_slots = _total_slots,
        starts_at = _starts_at,
        ends_at = _ends_at,
        updated_at = now()
    WHERE id = _campaign_id;
  ELSE
    INSERT INTO public.data_campaigns (
      id, is_active, network_name, plan_name, plan_size_mb, provider_id,
      promo_price_kobo, normal_price_kobo, total_slots, starts_at, ends_at
    ) VALUES (
      v_campaign_id, coalesce(_is_active, false), trim(_network_name),
      v_first_product.plan_name, v_first_product.data_size_mb, _provider_id,
      ((_plans->0->>'promoPriceKobo')::bigint),
      ((_plans->0->>'normalPriceKobo')::bigint),
      _total_slots, _starts_at, _ends_at
    );
  END IF;

  DELETE FROM public.data_campaign_plans WHERE campaign_id = v_campaign_id;
  v_order := 0;
  FOR v_item IN SELECT value FROM jsonb_array_elements(_plans)
  LOOP
    v_order := v_order + 1;
    v_product_id := (v_item->>'productId')::uuid;
    v_promo := (v_item->>'promoPriceKobo')::bigint;
    v_normal := (v_item->>'normalPriceKobo')::bigint;
    SELECT * INTO v_product FROM public.vtu_products WHERE id = v_product_id;
    INSERT INTO public.data_campaign_plans (
      campaign_id, product_id, plan_name, plan_size_mb,
      promo_price_kobo, normal_price_kobo, sort_order
    ) VALUES (
      v_campaign_id, v_product.id, v_product.plan_name, v_product.data_size_mb,
      v_promo, v_normal, v_order
    );
  END LOOP;

  SELECT * INTO v_campaign FROM public.data_campaigns WHERE id = v_campaign_id;
  RETURN to_jsonb(v_campaign);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_data_campaign(uuid,boolean,text,uuid,integer,timestamptz,timestamptz,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_data_campaign(uuid,boolean,text,uuid,integer,timestamptz,timestamptz,jsonb)
  TO service_role;

-- New plan-aware purchase entry point. It retains the same atomic debit/slot reservation
-- and the existing success/refund settlement functions.
CREATE OR REPLACE FUNCTION public.data_campaign_init_plan_purchase(
  _campaign_id uuid,
  _campaign_plan_id uuid,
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
  v_plan public.data_campaign_plans%ROWTYPE;
  v_provider public.vtu_providers%ROWTYPE;
  v_product public.vtu_products%ROWTYPE;
  v_existing public.data_campaign_purchases%ROWTYPE;
  v_product_matches integer;
  v_purchase_id uuid := gen_random_uuid();
  v_reference text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to purchase this campaign.'; END IF;
  IF _request_id IS NULL OR _campaign_plan_id IS NULL THEN
    RAISE EXCEPTION 'Choose a campaign plan and retry.';
  END IF;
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
    IF (v_existing.campaign_id IS NOT NULL AND v_existing.campaign_id <> _campaign_id)
       OR v_existing.phone <> v_phone
       OR v_existing.campaign_plan_id IS DISTINCT FROM _campaign_plan_id THEN
      RAISE EXCEPTION 'Purchase request ID conflicts with another campaign purchase.';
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
  IF v_campaign.starts_at > now() THEN RAISE EXCEPTION 'This data campaign has not started yet.'; END IF;
  IF v_campaign.claimed_slots >= v_campaign.total_slots THEN
    RAISE EXCEPTION 'All campaign slots have been claimed.';
  END IF;

  SELECT * INTO v_plan
  FROM public.data_campaign_plans
  WHERE id = _campaign_plan_id AND campaign_id = _campaign_id
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a valid plan in this campaign.'; END IF;

  SELECT * INTO v_provider
  FROM public.vtu_providers
  WHERE id = v_campaign.provider_id
    AND enabled = true AND data_enabled = true
    AND adapter IN ('arewabundle','bigisub')
    AND (adapter <> 'bigisub' OR connection_status = 'authenticated');
  IF NOT FOUND THEN RAISE EXCEPTION 'The campaign provider is not enabled for data purchases.'; END IF;

  SELECT count(*) INTO v_product_matches
  FROM public.vtu_products
  WHERE provider_id = v_provider.id
    AND service = 'data' AND active = true AND archived = false
    AND lower(trim(network_name)) = lower(trim(v_campaign.network_name))
    AND lower(trim(plan_name)) = lower(trim(v_plan.plan_name))
    AND data_size_mb = v_plan.plan_size_mb
    AND data_plan_id IS NOT NULL;
  IF v_product_matches <> 1 THEN
    RAISE EXCEPTION 'Exactly one active provider plan must match this campaign plan. Resolve duplicate or missing mappings first.';
  END IF;

  SELECT * INTO v_product
  FROM public.vtu_products
  WHERE provider_id = v_provider.id
    AND service = 'data' AND active = true AND archived = false
    AND lower(trim(network_name)) = lower(trim(v_campaign.network_name))
    AND lower(trim(plan_name)) = lower(trim(v_plan.plan_name))
    AND data_size_mb = v_plan.plan_size_mb
    AND data_plan_id IS NOT NULL;

  IF v_plan.product_id IS NOT NULL AND v_product.id <> v_plan.product_id THEN
    RAISE EXCEPTION 'The selected provider product no longer matches this campaign plan.';
  END IF;

  v_reference := 'DATA-CAMPAIGN-' || v_purchase_id::text;
  PERFORM public.wallet_post(
    v_user, 'purchase'::public.wallet_txn_category,
    -v_plan.promo_price_kobo, v_reference,
    'Data Flash Sale: ' || v_plan.plan_name || ' · ' || v_campaign.network_name
  );

  INSERT INTO public.data_campaign_purchases (
    id, campaign_id, campaign_plan_id, user_id, request_id, reference, provider_id, product_id,
    provider_adapter, network_id, data_plan_id, plan_name, plan_size_mb,
    phone, network_name, amount_kobo, status
  ) VALUES (
    v_purchase_id, v_campaign.id, _campaign_plan_id, v_user, _request_id, v_reference,
    v_provider.id, v_product.id, v_provider.adapter, v_product.network_id,
    v_product.data_plan_id, v_product.plan_name, v_product.data_size_mb,
    v_phone, v_campaign.network_name, v_plan.promo_price_kobo, 'pending'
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
    'plan_name', v_plan.plan_name, 'plan_size_mb', v_plan.plan_size_mb,
    'status', 'pending'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.data_campaign_init_plan_purchase(uuid,uuid,text,uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.data_campaign_init_plan_purchase(uuid,uuid,text,uuid)
  TO authenticated;
