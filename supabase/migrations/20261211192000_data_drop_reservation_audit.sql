-- Record successful anonymous/public slot reservations using a one-way visitor
-- identifier. Raw IP addresses and user-agent strings are never stored.
CREATE TABLE IF NOT EXISTS public.data_drop_reservation_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.data_drop_campaigns(id) ON DELETE CASCADE,
  reservation_id uuid NOT NULL UNIQUE REFERENCES public.data_drop_reservations(id) ON DELETE CASCADE,
  visitor_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS data_drop_reservation_audit_campaign_visitor_time_idx
  ON public.data_drop_reservation_audit(campaign_id, visitor_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS data_drop_reservation_audit_created_at_idx
  ON public.data_drop_reservation_audit(created_at DESC);

ALTER TABLE public.data_drop_reservation_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.data_drop_reservation_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.data_drop_reservation_audit TO service_role;

-- Only the server can call the reservation function now. The public experience
-- remains anonymous because the server route below calls this function for
-- both signed-out and signed-in visitors.
REVOKE ALL ON FUNCTION public.data_drop_reserve(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.data_drop_reserve(text) TO service_role;

CREATE OR REPLACE FUNCTION public.data_drop_reserve_audited(
  _code text,
  _visitor_hash text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
  v_reservation_id uuid;
  v_campaign_id uuid;
BEGIN
  IF _visitor_hash IS NOT NULL AND _visitor_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid reservation audit identifier.';
  END IF;

  -- Preserve the existing atomic 10-minute reservation and slot decrement.
  v_result := public.data_drop_reserve(_code);
  v_reservation_id := (v_result->>'reservation_id')::uuid;

  SELECT campaign_id
    INTO v_campaign_id
    FROM public.data_drop_reservations
   WHERE id = v_reservation_id;

  INSERT INTO public.data_drop_reservation_audit(
    campaign_id, reservation_id, visitor_hash
  )
  VALUES (v_campaign_id, v_reservation_id, _visitor_hash);

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.data_drop_reserve_audited(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.data_drop_reserve_audited(text, text) TO service_role;

-- Admin-only summary for the upcoming reservation-abuse monitor. It reports
-- anonymous pseudonymous groups, never raw addresses or phone numbers.
CREATE OR REPLACE FUNCTION public.data_drop_admin_reservation_activity(_hours integer DEFAULT 24)
RETURNS TABLE (
  campaign_id uuid,
  campaign_code text,
  visitor_hash text,
  reservation_count bigint,
  active_holds bigint,
  first_reserved_at timestamptz,
  last_reserved_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hours integer := greatest(1, least(coalesce(_hours, 24), 168));
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Administrator permission required.';
  END IF;

  RETURN QUERY
  SELECT
    a.campaign_id,
    c.code,
    a.visitor_hash,
    count(*)::bigint,
    count(*) FILTER (
      WHERE r.status = 'reserved' AND r.expires_at > now()
    )::bigint,
    min(a.created_at),
    max(a.created_at)
  FROM public.data_drop_reservation_audit a
  JOIN public.data_drop_campaigns c ON c.id = a.campaign_id
  JOIN public.data_drop_reservations r ON r.id = a.reservation_id
  WHERE a.visitor_hash IS NOT NULL
    AND a.created_at >= now() - make_interval(hours => v_hours)
  GROUP BY a.campaign_id, c.code, a.visitor_hash
  HAVING count(*) >= 3
  ORDER BY count(*) DESC, max(a.created_at) DESC
  LIMIT 100;
END;
$$;

REVOKE ALL ON FUNCTION public.data_drop_admin_reservation_activity(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.data_drop_admin_reservation_activity(integer) TO authenticated;
