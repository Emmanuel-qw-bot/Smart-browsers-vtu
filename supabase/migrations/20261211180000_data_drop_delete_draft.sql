-- Allow creators to remove only their own unfunded Data Drop drafts.
-- No campaign with reservations or purchase attempts can be deleted.
CREATE OR REPLACE FUNCTION public.data_drop_delete_draft(_campaign_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_deleted integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Please sign in to delete a Data Drop draft.';
  END IF;

  DELETE FROM public.data_drop_campaigns c
  WHERE c.id = _campaign_id
    AND c.creator_id = v_user
    AND c.status = 'draft'
    AND NOT EXISTS (
      SELECT 1 FROM public.data_drop_reservations r WHERE r.campaign_id = c.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.vtu_purchase_attempts a WHERE a.data_drop_campaign_id = c.id
    );

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted = 0 THEN
    RAISE EXCEPTION 'Only your own unfunded draft with no reservations or delivery records can be deleted.';
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.data_drop_delete_draft(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_delete_draft(uuid) TO authenticated;
