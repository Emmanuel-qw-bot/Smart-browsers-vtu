-- Data Drop: secure 10-minute holds and 24-hour campaign expiry.
-- Campaigns remain drafts until a trusted funding flow activates them.
-- Enforce one account per phone at database level, including concurrent signups.
CREATE UNIQUE INDEX IF NOT EXISTS profiles_phone_unique ON public.profiles(phone);
CREATE TABLE IF NOT EXISTS public.data_drop_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  creator_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'A Smart Browsers Data Drop',
  network text NOT NULL CHECK (network IN ('MTN','Airtel','Glo','9mobile')),
  total_mb integer NOT NULL CHECK (total_mb BETWEEN 100 AND 1000000),
  per_claim_mb integer NOT NULL CHECK (per_claim_mb BETWEEN 50 AND 100000),
  max_claims integer NOT NULL CHECK (max_claims BETWEEN 1 AND 500),
  claimed_count integer NOT NULL DEFAULT 0 CHECK (claimed_count >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','expired','closed')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (total_mb >= per_claim_mb * max_claims),
  CHECK (claimed_count <= max_claims)
);
ALTER TABLE public.data_drop_campaigns ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE public.data_drop_campaigns ALTER COLUMN expires_at DROP DEFAULT;
CREATE INDEX IF NOT EXISTS data_drop_campaigns_creator_idx ON public.data_drop_campaigns(creator_id,created_at DESC);
CREATE INDEX IF NOT EXISTS data_drop_campaigns_expiry_idx ON public.data_drop_campaigns(status,expires_at);

CREATE TABLE IF NOT EXISTS public.data_drop_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.data_drop_campaigns(id) ON DELETE CASCADE,
  reservation_token uuid NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','claimed','expired','cancelled')),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  phone text,
  reserved_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes'),
  claimed_at timestamptz,
  CHECK ((status = 'claimed' AND user_id IS NOT NULL AND phone IS NOT NULL AND claimed_at IS NOT NULL)
      OR status <> 'claimed')
);
CREATE INDEX IF NOT EXISTS data_drop_reservations_expiry_idx ON public.data_drop_reservations(status,expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS data_drop_one_user_claim_per_link
  ON public.data_drop_reservations(campaign_id,user_id) WHERE status='claimed' AND user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS data_drop_one_phone_claim_per_link
  ON public.data_drop_reservations(campaign_id,phone) WHERE status='claimed' AND phone IS NOT NULL;

ALTER TABLE public.data_drop_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_drop_reservations ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.data_drop_campaigns TO authenticated;
GRANT SELECT ON public.data_drop_reservations TO authenticated;
CREATE POLICY "Creators view own Data Drops" ON public.data_drop_campaigns
  FOR SELECT TO authenticated USING (creator_id=auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "Users view own Data Drop reservations" ON public.data_drop_reservations
  FOR SELECT TO authenticated USING (user_id=auth.uid() OR public.has_role(auth.uid(),'admin') OR EXISTS (SELECT 1 FROM public.data_drop_campaigns c WHERE c.id=campaign_id AND c.creator_id=auth.uid()));
-- No direct writes: lifecycle changes happen through SECURITY DEFINER functions only.

CREATE OR REPLACE FUNCTION public.data_drop_reserve(_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_campaign public.data_drop_campaigns%ROWTYPE;
  v_reservation uuid;
  v_token uuid;
  v_active integer;
BEGIN
  SELECT * INTO v_campaign FROM public.data_drop_campaigns
    WHERE code=upper(trim(_code)) FOR UPDATE;
  IF NOT FOUND OR v_campaign.status<>'active' THEN RAISE EXCEPTION 'This Data Drop is unavailable.'; END IF;
  IF now() >= v_campaign.expires_at THEN
    UPDATE public.data_drop_campaigns SET status='expired' WHERE id=v_campaign.id;
    RAISE EXCEPTION 'This Data Drop has expired.';
  END IF;
  UPDATE public.data_drop_reservations SET status='expired'
    WHERE campaign_id=v_campaign.id AND status='reserved' AND expires_at<=now();
  SELECT count(*) INTO v_active FROM public.data_drop_reservations
    WHERE campaign_id=v_campaign.id AND status IN ('reserved','claimed');
  IF v_active >= v_campaign.max_claims THEN RAISE EXCEPTION 'All Data Drop slots are currently reserved or claimed.'; END IF;
  v_token := gen_random_uuid();
  INSERT INTO public.data_drop_reservations(campaign_id,reservation_token,expires_at)
    VALUES(v_campaign.id,v_token,now()+interval '10 minutes')
    RETURNING id INTO v_reservation;
  RETURN jsonb_build_object('reservation_id',v_reservation,'reservation_token',v_token,
    'expires_at',now()+interval '10 minutes','claim_mb',v_campaign.per_claim_mb,
    'network',v_campaign.network,'campaign_expires_at',v_campaign.expires_at);
END $$;

CREATE OR REPLACE FUNCTION public.data_drop_confirm_reservation(_reservation_id uuid,_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_res public.data_drop_reservations%ROWTYPE;
  v_campaign public.data_drop_campaigns%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in to claim your reserved Data Drop.'; END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id=v_user;
  IF NOT FOUND OR v_profile.phone IS NULL THEN RAISE EXCEPTION 'Complete your account phone details before claiming.'; END IF;
  SELECT * INTO v_res FROM public.data_drop_reservations
    WHERE id=_reservation_id AND reservation_token::text=_token FOR UPDATE;
  IF NOT FOUND OR v_res.status<>'reserved' THEN RAISE EXCEPTION 'This reservation is invalid or already used.'; END IF;
  IF now()>=v_res.expires_at THEN
    UPDATE public.data_drop_reservations SET status='expired' WHERE id=v_res.id;
    RAISE EXCEPTION 'Your 10-minute reservation has expired. Please reserve another slot.';
  END IF;
  SELECT * INTO v_campaign FROM public.data_drop_campaigns WHERE id=v_res.campaign_id FOR UPDATE;
  IF v_campaign.status<>'active' OR now()>=v_campaign.expires_at THEN
    UPDATE public.data_drop_campaigns SET status='expired' WHERE id=v_campaign.id AND status='active';
    RAISE EXCEPTION 'This Data Drop has expired.';
  END IF;
  IF EXISTS(SELECT 1 FROM public.data_drop_reservations
    WHERE campaign_id=v_campaign.id AND status='claimed' AND (user_id=v_user OR phone=v_profile.phone)) THEN
    RAISE EXCEPTION 'This account or phone number has already claimed from this Data Drop.';
  END IF;
  UPDATE public.data_drop_reservations SET status='claimed',user_id=v_user,phone=v_profile.phone,claimed_at=now()
    WHERE id=v_res.id;
  UPDATE public.data_drop_campaigns SET claimed_count=claimed_count+1 WHERE id=v_campaign.id;
  RETURN jsonb_build_object('success',true,'claim_mb',v_campaign.per_claim_mb,'network',v_campaign.network,
    'status','claim_recorded','message','Your slot is secured. Data delivery will be confirmed separately.');
END $$;

REVOKE ALL ON FUNCTION public.data_drop_reserve(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_reserve(text) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.data_drop_confirm_reservation(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_confirm_reservation(uuid,text) TO authenticated;


-- Customer-side creator workflow. Campaigns are drafts until funding/provider
-- fulfilment is connected and a separate trusted activation flow is available.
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
  INSERT INTO public.data_drop_campaigns(code,creator_id,title,network,total_mb,per_claim_mb,max_claims,status,expires_at)
    VALUES(v_code,v_user,v_title,_network,_total_mb,v_per_claim,_max_claims,'draft',NULL)
    RETURNING id INTO v_id;
  RETURN jsonb_build_object('id',v_id,'code',v_code,'status','draft','total_mb',_total_mb,
    'per_claim_mb',v_per_claim,'max_claims',_max_claims,'network',_network,
    'expires_at',NULL,'message','Draft created. Funding and provider activation are not enabled yet.');
END $$;
REVOKE ALL ON FUNCTION public.data_drop_create_draft(text,integer,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_create_draft(text,integer,integer,text) TO authenticated;
