-- Public, read-only Data Drop summary. No phone numbers or claimant identities are exposed.
CREATE OR REPLACE FUNCTION public.data_drop_public_details(_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  c public.data_drop_campaigns%ROWTYPE;
  v_reserved integer;
  v_available integer;
BEGIN
  SELECT * INTO c FROM public.data_drop_campaigns WHERE code=upper(trim(_code));
  IF NOT FOUND OR c.status<>'active' OR c.expires_at IS NULL OR now()>=c.expires_at THEN
    IF FOUND AND c.status='active' AND c.expires_at IS NOT NULL AND now()>=c.expires_at THEN
      UPDATE public.data_drop_campaigns SET status='expired' WHERE id=c.id;
    END IF;
    RAISE EXCEPTION 'This Data Drop is unavailable or has expired.';
  END IF;
  UPDATE public.data_drop_reservations SET status='expired'
    WHERE campaign_id=c.id AND status='reserved' AND expires_at<=now();
  SELECT count(*) INTO v_reserved FROM public.data_drop_reservations
    WHERE campaign_id=c.id AND status='reserved' AND expires_at>now();
  v_available:=greatest(0,c.max_claims-c.claimed_count-v_reserved);
  RETURN jsonb_build_object(
    'id',c.id,'code',c.code,'title',c.title,'network',c.network,
    'per_claim_mb',c.per_claim_mb,'max_claims',c.max_claims,
    'claimed_count',c.claimed_count,'reserved_count',v_reserved,
    'available_slots',v_available,'status',c.status,'expires_at',c.expires_at
  );
END $$;
REVOKE ALL ON FUNCTION public.data_drop_public_details(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_public_details(text) TO anon,authenticated;
