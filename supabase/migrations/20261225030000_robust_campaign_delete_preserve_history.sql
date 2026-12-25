-- Robust campaign deletion: detach campaign purchase links, not transaction rows.
-- All purchase fields (reference, amount, status, phone, provider details, timestamps)
-- remain unchanged. Only the optional campaign_id relationship is cleared.

DO $$
DECLARE
  fk record;
BEGIN
  FOR fk IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.data_campaign_purchases'::regclass
      AND confrelid = 'public.data_campaigns'::regclass
      AND contype = 'f'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.data_campaign_purchases DROP CONSTRAINT %I',
      fk.conname
    );
  END LOOP;
END $$;

ALTER TABLE public.data_campaign_purchases
  ALTER COLUMN campaign_id DROP NOT NULL;

ALTER TABLE public.data_campaign_purchases
  ADD CONSTRAINT data_campaign_purchases_campaign_id_fkey
  FOREIGN KEY (campaign_id)
  REFERENCES public.data_campaigns(id)
  ON DELETE SET NULL;

-- Called only by the admin-guarded server function using the service role.
-- Updating the relationship and deleting the campaign happen in one transaction.
CREATE OR REPLACE FUNCTION public.delete_data_campaign_preserve_history(
  _campaign_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_preserved integer := 0;
BEGIN
  UPDATE public.data_campaign_purchases
  SET campaign_id = NULL
  WHERE campaign_id = _campaign_id;
  GET DIAGNOSTICS v_preserved = ROW_COUNT;

  DELETE FROM public.data_campaigns
  WHERE id = _campaign_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Campaign not found.';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'preserved_purchases', v_preserved
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_data_campaign_preserve_history(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_data_campaign_preserve_history(uuid)
  TO service_role;

-- Keep refunds working for pending purchases even after their campaign is deleted.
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
  v_campaign_found boolean := false;
  v_debit public.wallet_transactions%ROWTYPE;
  v_refund public.wallet_transactions%ROWTYPE;
  v_ref text;
BEGIN
  SELECT * INTO p
  FROM public.data_campaign_purchases
  WHERE id = _purchase_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Campaign purchase not found.'; END IF;
  IF p.status = 'successful' THEN
    RAISE EXCEPTION 'A confirmed successful delivery cannot be refunded automatically.';
  END IF;
  IF p.status = 'refunded' THEN
    RETURN jsonb_build_object('success', true, 'already_refunded', true, 'status', 'refunded');
  END IF;

  IF p.campaign_id IS NOT NULL THEN
    SELECT * INTO v_campaign
    FROM public.data_campaigns
    WHERE id = p.campaign_id
    FOR UPDATE;
    v_campaign_found := FOUND;
  END IF;

  SELECT * INTO v_debit
  FROM public.wallet_transactions
  WHERE reference = p.reference
    AND user_id = p.user_id
    AND category = 'purchase'
    AND amount_kobo = -p.amount_kobo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Original campaign wallet debit could not be verified.';
  END IF;

  v_ref := 'refund:' || p.reference;
  SELECT * INTO v_refund
  FROM public.wallet_transactions
  WHERE reference = v_ref;

  IF NOT FOUND THEN
    PERFORM public.wallet_post(
      p.user_id,
      'refund'::public.wallet_txn_category,
      p.amount_kobo,
      v_ref,
      'Data Flash Sale refund: ' || p.reference
    );
  ELSIF v_refund.user_id <> p.user_id
      OR v_refund.category <> 'refund'
      OR v_refund.amount_kobo <> p.amount_kobo THEN
    RAISE EXCEPTION 'Existing refund ledger entry does not match this purchase.';
  END IF;

  SELECT * INTO v_refund
  FROM public.wallet_transactions
  WHERE reference = v_ref;

  IF NOT FOUND
      OR v_refund.user_id <> p.user_id
      OR v_refund.category <> 'refund'
      OR v_refund.amount_kobo <> p.amount_kobo THEN
    RAISE EXCEPTION 'Wallet refund could not be verified.';
  END IF;

  UPDATE public.data_campaign_purchases
  SET status = 'refunded',
      provider_message = left(coalesce(_message,''),500),
      updated_at = now()
  WHERE id = p.id;

  IF v_campaign_found THEN
    UPDATE public.data_campaigns
    SET claimed_slots = greatest(0, claimed_slots - 1),
        updated_at = now()
    WHERE id = p.campaign_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'status', 'refunded',
    'amount_kobo', p.amount_kobo
  );
END;
$$;

REVOKE ALL ON FUNCTION public.data_campaign_refund_purchase(uuid,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.data_campaign_refund_purchase(uuid,text)
  TO service_role;
