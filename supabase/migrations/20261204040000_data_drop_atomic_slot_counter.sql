-- Atomic Data Drop slot accounting.
-- The campaign row lock serializes reservation lifecycle changes; the conditional
-- UPDATE is the final guard so no concurrent requests can take the last slot twice.
ALTER TABLE public.data_drop_campaigns
  ADD COLUMN IF NOT EXISTS remaining_slots integer;

UPDATE public.data_drop_campaigns c
SET remaining_slots = greatest(0, c.max_claims - (
  SELECT count(*)::integer FROM public.data_drop_reservations r
  WHERE r.campaign_id=c.id AND (r.status='claimed' OR (r.status='reserved' AND r.expires_at>now()))
))
WHERE remaining_slots IS NULL;

ALTER TABLE public.data_drop_campaigns
  ALTER COLUMN remaining_slots SET NOT NULL;
ALTER TABLE public.data_drop_campaigns
  DROP CONSTRAINT IF EXISTS data_drop_campaigns_remaining_slots_check;
ALTER TABLE public.data_drop_campaigns
  ADD CONSTRAINT data_drop_campaigns_remaining_slots_check
  CHECK (remaining_slots BETWEEN 0 AND max_claims);

-- Keep new drafts' capacity initialized to their full number of slots.
CREATE OR REPLACE FUNCTION public.data_drop_create_draft(
  _network text, _total_mb integer, _max_claims integer, _title text DEFAULT 'A Smart Browsers Data Drop'
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_phone text;
  v_code text;
  v_id uuid;
  v_per_claim integer;
  v_title text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in to create a Data Drop.'; END IF;
  SELECT phone INTO v_phone FROM public.profiles WHERE id=v_user;
  IF v_phone IS NULL OR trim(v_phone)='' THEN RAISE EXCEPTION 'Add a phone number to your account before creating a Data Drop.'; END IF;
  IF _network NOT IN ('MTN','Airtel','Glo','9mobile') THEN RAISE EXCEPTION 'Choose a supported network.'; END IF;
  IF _total_mb IS NULL OR _total_mb<100 OR _total_mb>1000000 THEN RAISE EXCEPTION 'Total data must be between 100MB and 1,000,000MB.'; END IF;
  IF _max_claims IS NULL OR _max_claims<1 OR _max_claims>500 THEN RAISE EXCEPTION 'Choose between 1 and 500 recipients.'; END IF;
  IF _total_mb % _max_claims <> 0 THEN RAISE EXCEPTION 'Total data must divide evenly among recipients.'; END IF;
  v_per_claim := _total_mb / _max_claims;
  IF v_per_claim<50 OR v_per_claim>100000 THEN RAISE EXCEPTION 'Each recipient portion must be between 50MB and 100,000MB.'; END IF;
  v_title := left(coalesce(nullif(trim(_title),''),'A Smart Browsers Data Drop'),80);
  v_code := upper(substr(encode(gen_random_bytes(8),'hex'),1,12));
  INSERT INTO public.data_drop_campaigns(code,creator_id,title,network,total_mb,per_claim_mb,max_claims,remaining_slots,status,expires_at)
    VALUES(v_code,v_user,v_title,_network,_total_mb,v_per_claim,_max_claims,_max_claims,'draft',NULL)
    RETURNING id INTO v_id;
  RETURN jsonb_build_object('id',v_id,'code',v_code,'status','draft','total_mb',_total_mb,
    'per_claim_mb',v_per_claim,'max_claims',_max_claims,'remaining_slots',_max_claims,'network',_network,
    'expires_at',NULL,'message','Draft created. Funding and provider activation are not enabled yet.');
END $$;

CREATE OR REPLACE FUNCTION public.data_drop_reserve(_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_campaign public.data_drop_campaigns%ROWTYPE;
  v_reservation uuid;
  v_token uuid;
  v_expired integer;
  v_remaining integer;
BEGIN
  SELECT * INTO v_campaign FROM public.data_drop_campaigns
    WHERE code=upper(trim(_code)) FOR UPDATE;
  IF NOT FOUND OR v_campaign.status<>'active' THEN RAISE EXCEPTION 'This Data Drop is unavailable.'; END IF;
  IF v_campaign.expires_at IS NULL OR now() >= v_campaign.expires_at THEN
    UPDATE public.data_drop_campaigns SET status='expired' WHERE id=v_campaign.id;
    RAISE EXCEPTION 'This Data Drop has expired.';
  END IF;

  -- Return capacity for expired 10-minute holds exactly once.
  WITH expired AS (
    UPDATE public.data_drop_reservations SET status='expired'
    WHERE campaign_id=v_campaign.id AND status='reserved' AND expires_at<=now()
    RETURNING id
  ) SELECT count(*)::integer INTO v_expired FROM expired;
  IF v_expired>0 THEN
    UPDATE public.data_drop_campaigns
      SET remaining_slots=least(max_claims,remaining_slots+v_expired)
      WHERE id=v_campaign.id;
  END IF;

  -- Atomic decrement: concurrent requests cannot take capacity below zero.
  UPDATE public.data_drop_campaigns
    SET remaining_slots=remaining_slots-1
    WHERE id=v_campaign.id AND status='active' AND remaining_slots>0
    RETURNING remaining_slots INTO v_remaining;
  IF NOT FOUND THEN RAISE EXCEPTION 'All Data Drop slots are currently reserved or claimed.'; END IF;

  v_token := gen_random_uuid();
  INSERT INTO public.data_drop_reservations(campaign_id,reservation_token,expires_at)
    VALUES(v_campaign.id,v_token,now()+interval '10 minutes')
    RETURNING id INTO v_reservation;
  RETURN jsonb_build_object('reservation_id',v_reservation,'reservation_token',v_token,
    'expires_at',now()+interval '10 minutes','claim_mb',v_campaign.per_claim_mb,
    'network',v_campaign.network,'campaign_expires_at',v_campaign.expires_at,
    'remaining_slots',v_remaining);
END $$;

-- Public slot counts use the same atomic counter. Expired holds are released once.
CREATE OR REPLACE FUNCTION public.data_drop_public_details(_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  c public.data_drop_campaigns%ROWTYPE;
  v_reserved integer;
  v_expired integer;
BEGIN
  SELECT * INTO c FROM public.data_drop_campaigns WHERE code=upper(trim(_code)) FOR UPDATE;
  IF NOT FOUND OR c.status<>'active' OR c.expires_at IS NULL OR now()>=c.expires_at THEN
    IF FOUND AND c.status='active' AND c.expires_at IS NOT NULL AND now()>=c.expires_at THEN
      UPDATE public.data_drop_campaigns SET status='expired' WHERE id=c.id;
    END IF;
    RAISE EXCEPTION 'This Data Drop is unavailable or has expired.';
  END IF;
  WITH expired AS (
    UPDATE public.data_drop_reservations SET status='expired'
    WHERE campaign_id=c.id AND status='reserved' AND expires_at<=now()
    RETURNING id
  ) SELECT count(*)::integer INTO v_expired FROM expired;
  IF v_expired>0 THEN
    UPDATE public.data_drop_campaigns SET remaining_slots=least(max_claims,remaining_slots+v_expired)
    WHERE id=c.id;
  END IF;
  SELECT count(*)::integer INTO v_reserved FROM public.data_drop_reservations
    WHERE campaign_id=c.id AND status='reserved' AND expires_at>now();
  SELECT * INTO c FROM public.data_drop_campaigns WHERE id=c.id;
  RETURN jsonb_build_object(
    'id',c.id,'code',c.code,'title',c.title,'network',c.network,
    'per_claim_mb',c.per_claim_mb,'max_claims',c.max_claims,
    'claimed_count',c.claimed_count,'reserved_count',v_reserved,
    'available_slots',c.remaining_slots,'status',c.status,'expires_at',c.expires_at
  );
END $$;

REVOKE ALL ON FUNCTION public.data_drop_reserve(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_reserve(text) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.data_drop_public_details(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_public_details(text) TO anon,authenticated;
