-- Allow admins to delete campaigns without deleting purchase/transaction history.
-- Historical purchases retain their snapshots; only the optional campaign link is cleared.
ALTER TABLE public.data_campaign_purchases
  ALTER COLUMN campaign_id DROP NOT NULL;

ALTER TABLE public.data_campaign_purchases
  DROP CONSTRAINT IF EXISTS data_campaign_purchases_campaign_id_fkey;

ALTER TABLE public.data_campaign_purchases
  ADD CONSTRAINT data_campaign_purchases_campaign_id_fkey
  FOREIGN KEY (campaign_id) REFERENCES public.data_campaigns(id) ON DELETE SET NULL;

-- A pending purchase can still be refunded after its campaign has been deleted.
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
  v_campaign_found boolean := false;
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

  IF p.campaign_id IS NOT NULL THEN
    SELECT * INTO v_campaign FROM public.data_campaigns
    WHERE id = p.campaign_id FOR UPDATE;
    v_campaign_found := FOUND;
  END IF;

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

  IF v_campaign_found THEN
    UPDATE public.data_campaigns
    SET claimed_slots = greatest(0, claimed_slots - 1), updated_at = now()
    WHERE id = p.campaign_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'status', 'refunded', 'amount_kobo', p.amount_kobo);
END;
$$;
