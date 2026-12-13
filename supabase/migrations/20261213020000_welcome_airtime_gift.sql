-- 25-slot ₦100 welcome airtime gift. A slot is consumed only after
-- a claim is reserved; confirmed provider failures release the slot.
CREATE TABLE IF NOT EXISTS public.welcome_airtime_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  is_active boolean NOT NULL DEFAULT true,
  total_slots integer NOT NULL DEFAULT 25 CHECK (total_slots > 0),
  claimed_slots integer NOT NULL DEFAULT 0 CHECK (claimed_slots >= 0 AND claimed_slots <= total_slots),
  airtime_amount_kobo bigint NOT NULL DEFAULT 10000 CHECK (airtime_amount_kobo = 10000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS welcome_airtime_one_active_campaign
  ON public.welcome_airtime_campaigns (is_active)
  WHERE is_active = true;

INSERT INTO public.welcome_airtime_campaigns
  (id, is_active, total_slots, claimed_slots, airtime_amount_kobo)
VALUES
  ('10000000-0000-4000-8000-000000000001'::uuid, true, 25, 0, 10000)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.welcome_airtime_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.welcome_airtime_campaigns(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  identity_id uuid NOT NULL REFERENCES public.paymentpoint_customer_identities(id) ON DELETE RESTRICT,
  phone text NOT NULL CHECK (phone ~ '^0[789][01][0-9]{8}$'),
  network_name text NOT NULL CHECK (network_name IN ('MTN','Glo','Airtel','9mobile')),
  amount_kobo bigint NOT NULL DEFAULT 10000 CHECK (amount_kobo = 10000),
  provider_adapter text CHECK (provider_adapter IS NULL OR provider_adapter = 'bigisub'),
  provider_reference text,
  provider_message text,
  last_checked_at timestamptz,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','uncertain','successful','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS welcome_airtime_one_active_claim_per_user
  ON public.welcome_airtime_claims(campaign_id, user_id)
  WHERE status <> 'failed';
CREATE UNIQUE INDEX IF NOT EXISTS welcome_airtime_one_active_claim_per_identity
  ON public.welcome_airtime_claims(campaign_id, identity_id)
  WHERE status <> 'failed';
CREATE UNIQUE INDEX IF NOT EXISTS welcome_airtime_one_active_claim_per_phone
  ON public.welcome_airtime_claims(campaign_id, phone)
  WHERE status <> 'failed';
CREATE INDEX IF NOT EXISTS welcome_airtime_claims_campaign_created_idx
  ON public.welcome_airtime_claims(campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS welcome_airtime_claims_status_created_idx
  ON public.welcome_airtime_claims(status, created_at DESC);

ALTER TABLE public.welcome_airtime_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.welcome_airtime_claims ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.welcome_airtime_campaigns, public.welcome_airtime_claims TO authenticated;
GRANT ALL ON public.welcome_airtime_campaigns, public.welcome_airtime_claims TO service_role;

DROP POLICY IF EXISTS welcome_airtime_campaign_read ON public.welcome_airtime_campaigns;
CREATE POLICY welcome_airtime_campaign_read ON public.welcome_airtime_campaigns
  FOR SELECT TO authenticated USING (is_active = true OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS welcome_airtime_claim_read ON public.welcome_airtime_claims;
CREATE POLICY welcome_airtime_claim_read ON public.welcome_airtime_claims
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

REVOKE INSERT, UPDATE, DELETE ON public.welcome_airtime_campaigns FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.welcome_airtime_claims FROM anon, authenticated;

-- Uses auth.uid() rather than a caller-supplied user ID. A campaign slot is
-- reserved atomically only for a customer with an issued/paid account linked
-- to a PaymentPoint identity record.
CREATE OR REPLACE FUNCTION public.welcome_airtime_reserve_slot(
  _phone text,
  _network text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_phone text := regexp_replace(coalesce(_phone,''), E'\\D', '', 'g');
  v_identity_id uuid;
  v_campaign public.welcome_airtime_campaigns%ROWTYPE;
  v_existing public.welcome_airtime_claims%ROWTYPE;
  v_claim public.welcome_airtime_claims%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to claim the welcome airtime gift.'; END IF;

  IF length(v_phone) = 13 AND left(v_phone, 3) = '234' THEN
    v_phone := '0' || right(v_phone, 10);
  ELSIF length(v_phone) = 10 THEN
    v_phone := '0' || v_phone;
  END IF;
  IF v_phone !~ '^0[789][01][0-9]{8}$' THEN
    RAISE EXCEPTION 'Enter a valid Nigerian phone number.';
  END IF;
  IF _network NOT IN ('MTN','Glo','Airtel','9mobile') THEN
    RAISE EXCEPTION 'Choose a supported network.';
  END IF;

  SELECT i.id INTO v_identity_id
  FROM public.paymentpoint_customer_identities i
  WHERE i.user_id = v_user
    AND EXISTS (
      SELECT 1
      FROM public.paymentpoint_dynamic_accounts a
      WHERE a.user_id = v_user
        AND a.identity_id = i.id
        AND a.status IN ('issued','paid')
        AND nullif(trim(a.account_number), '') IS NOT NULL
    )
  ORDER BY i.created_at DESC
  LIMIT 1;
  IF v_identity_id IS NULL THEN
    RAISE EXCEPTION 'Generate your verified PalmPay funding account with your own NIN or BVN before claiming.';
  END IF;

  SELECT * INTO v_campaign
  FROM public.welcome_airtime_campaigns
  WHERE is_active = true
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The welcome airtime campaign is currently closed.'; END IF;

  SELECT * INTO v_existing
  FROM public.welcome_airtime_claims
  WHERE campaign_id = v_campaign.id
    AND status <> 'failed'
    AND (user_id = v_user OR identity_id = v_identity_id OR phone = v_phone)
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true, 'created', false, 'claim_id', v_existing.id,
      'status', v_existing.status, 'amount_kobo', v_existing.amount_kobo
    );
  END IF;

  IF v_campaign.claimed_slots >= v_campaign.total_slots THEN
    RAISE EXCEPTION 'Sorry, all welcome airtime slots have been claimed.';
  END IF;

  INSERT INTO public.welcome_airtime_claims (
    campaign_id, user_id, identity_id, phone, network_name, amount_kobo, status
  ) VALUES (
    v_campaign.id, v_user, v_identity_id, v_phone, _network,
    v_campaign.airtime_amount_kobo, 'pending'
  )
  RETURNING * INTO v_claim;

  UPDATE public.welcome_airtime_campaigns
  SET claimed_slots = claimed_slots + 1, updated_at = now()
  WHERE id = v_campaign.id;

  RETURN jsonb_build_object(
    'success', true, 'created', true, 'claim_id', v_claim.id,
    'status', v_claim.status, 'amount_kobo', v_claim.amount_kobo,
    'phone', v_claim.phone, 'network', v_claim.network_name
  );
END;
$$;

-- Only the server service role may settle claims. A failed result releases
-- exactly one reserved slot; repeat settlement calls cannot decrement twice.
CREATE OR REPLACE FUNCTION public.welcome_airtime_finalize_claim(
  _claim_id uuid,
  _status text,
  _provider_adapter text DEFAULT NULL,
  _provider_reference text DEFAULT NULL,
  _provider_message text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claim public.welcome_airtime_claims%ROWTYPE;
  v_campaign public.welcome_airtime_campaigns%ROWTYPE;
BEGIN
  IF _status NOT IN ('pending','uncertain','successful','failed') THEN
    RAISE EXCEPTION 'Invalid welcome airtime claim status.';
  END IF;
  IF _provider_adapter IS NOT NULL AND _provider_adapter <> 'bigisub' THEN
    RAISE EXCEPTION 'Welcome airtime delivery is Bigisub-only.';
  END IF;
  SELECT * INTO v_claim FROM public.welcome_airtime_claims
  WHERE id = _claim_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Welcome airtime claim was not found.'; END IF;

  IF v_claim.status IN ('successful','failed') THEN
    RETURN jsonb_build_object('success', true, 'already_settled', true, 'status', v_claim.status);
  END IF;

  IF _status = 'failed' THEN
    SELECT * INTO v_campaign FROM public.welcome_airtime_campaigns
    WHERE id = v_claim.campaign_id FOR UPDATE;
    UPDATE public.welcome_airtime_claims
    SET status = 'failed',
        provider_adapter = coalesce(_provider_adapter, provider_adapter),
        provider_reference = coalesce(nullif(_provider_reference,''), provider_reference),
        provider_message = left(coalesce(_provider_message,''),500),
        updated_at = now()
    WHERE id = v_claim.id;
    UPDATE public.welcome_airtime_campaigns
    SET claimed_slots = greatest(0, claimed_slots - 1), updated_at = now()
    WHERE id = v_claim.campaign_id;
  ELSE
    UPDATE public.welcome_airtime_claims
    SET status = _status,
        provider_adapter = coalesce(_provider_adapter, provider_adapter),
        provider_reference = coalesce(nullif(_provider_reference,''), provider_reference),
        provider_message = left(coalesce(_provider_message,''),500),
        updated_at = now()
    WHERE id = v_claim.id;
  END IF;

  RETURN jsonb_build_object('success', true, 'status', _status);
END;
$$;

REVOKE ALL ON FUNCTION public.welcome_airtime_reserve_slot(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.welcome_airtime_reserve_slot(text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.welcome_airtime_finalize_claim(uuid,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.welcome_airtime_finalize_claim(uuid,text,text,text,text) TO service_role;

