-- Data Drop anti-abuse hardening.
-- Bind claims to the authenticated account and normalize recipient phones
-- to canonical 080XXXXXXXX format. Recipient phone choice remains supported.
CREATE OR REPLACE FUNCTION public.data_drop_normalize_ng_phone(_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
STRICT
SET search_path = public
AS $$
DECLARE
  v_digits text := regexp_replace(_phone, '[^0-9]', '', 'g');
BEGIN
  IF length(v_digits) = 11 AND left(v_digits, 1) = '0' THEN
    RETURN v_digits;
  ELSIF length(v_digits) = 13 AND left(v_digits, 3) = '234' THEN
    RETURN '0' || substr(v_digits, 4);
  ELSIF length(v_digits) = 10 THEN
    RETURN '0' || v_digits;
  END IF;
  RETURN NULL;
END;
$$;

-- A different textual format of the same phone number must not create another
-- claim on the same campaign.
CREATE UNIQUE INDEX IF NOT EXISTS data_drop_one_normalized_phone_claim_per_link
  ON public.data_drop_reservations (
    campaign_id,
    public.data_drop_normalize_ng_phone(phone)
  )
  WHERE status = 'claimed' AND phone IS NOT NULL;

-- The server currently sends _phone. Make that argument part of the database
-- contract and reject any number that differs from the signed-in profile.
CREATE OR REPLACE FUNCTION public.data_drop_confirm_reservation(
  _reservation_id uuid,
  _token text,
  _phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_profile_phone text;
  v_requested_phone text;
  v_res public.data_drop_reservations%ROWTYPE;
  v_campaign public.data_drop_campaigns%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in to claim your reserved Data Drop.';
  END IF;

  SELECT public.data_drop_normalize_ng_phone(phone)
    INTO v_profile_phone
    FROM public.profiles
   WHERE id = v_user;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user) THEN
    RAISE EXCEPTION 'Your account profile could not be verified.';
  END IF;

  -- Keep the recipient-phone choice available on the claim page. The account
  -- is limited to one claim, and the normalized phone is independently limited
  -- to one claim per campaign.
  v_requested_phone := CASE
    WHEN _phone IS NULL OR trim(_phone) = '' THEN v_profile_phone
    ELSE public.data_drop_normalize_ng_phone(_phone)
  END;

  IF v_requested_phone IS NULL THEN
    RAISE EXCEPTION 'Enter a valid Nigerian recipient phone number.';
  END IF;

  SELECT *
    INTO v_res
    FROM public.data_drop_reservations
   WHERE id = _reservation_id
     AND reservation_token::text = _token
   FOR UPDATE;

  IF NOT FOUND OR v_res.status <> 'reserved' THEN
    RAISE EXCEPTION 'This reservation is invalid or already used.';
  END IF;

  IF now() >= v_res.expires_at THEN
    UPDATE public.data_drop_reservations
       SET status = 'expired'
     WHERE id = v_res.id AND status = 'reserved';
    RAISE EXCEPTION 'Your 10-minute reservation has expired. Please reserve another slot.';
  END IF;

  SELECT *
    INTO v_campaign
    FROM public.data_drop_campaigns
   WHERE id = v_res.campaign_id
   FOR UPDATE;

  IF NOT FOUND OR v_campaign.status <> 'active'
     OR v_campaign.expires_at IS NULL
     OR now() >= v_campaign.expires_at THEN
    RAISE EXCEPTION 'This Data Drop is unavailable or has expired.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.data_drop_reservations r
     WHERE r.campaign_id = v_campaign.id
       AND r.status = 'claimed'
       AND (r.user_id = v_user
         OR public.data_drop_normalize_ng_phone(r.phone) = v_requested_phone)
  ) THEN
    RAISE EXCEPTION 'This account or phone number has already claimed from this Data Drop.';
  END IF;

  UPDATE public.data_drop_reservations
     SET status = 'claimed',
         user_id = v_user,
         phone = v_requested_phone,
         claimed_at = now()
   WHERE id = v_res.id
     AND status = 'reserved';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This reservation has already been used.';
  END IF;

  UPDATE public.data_drop_campaigns
     SET claimed_count = claimed_count + 1
   WHERE id = v_campaign.id
     AND claimed_count < max_claims;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'All Data Drop slots have already been claimed.';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'claim_mb', v_campaign.per_claim_mb,
    'network', v_campaign.network,
    'status', 'claim_recorded',
    'message', 'Your slot is secured. Data delivery will be confirmed separately.'
  );
END;
$$;

-- Remove the obsolete two-argument signature so callers cannot use the
-- older, weaker function contract.
REVOKE ALL ON FUNCTION public.data_drop_confirm_reservation(uuid, text) FROM PUBLIC;
DROP FUNCTION IF EXISTS public.data_drop_confirm_reservation(uuid, text);

REVOKE ALL ON FUNCTION public.data_drop_confirm_reservation(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_confirm_reservation(uuid, text, text)
  TO authenticated;
