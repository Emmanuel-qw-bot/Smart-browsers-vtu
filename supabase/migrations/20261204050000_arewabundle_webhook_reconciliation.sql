-- Arewabundle asynchronous webhook reconciliation.
-- The provider callback contract recovered from its documentation is:
-- {"request-id":"...","status":"success|fail","response":"..."}
-- The endpoint also uses a private URL token because no provider signature
-- header/secret was documented.

ALTER TABLE public.vtu_purchase_attempts
  ADD COLUMN IF NOT EXISTS data_drop_campaign_id uuid
    REFERENCES public.data_drop_campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS data_drop_reservation_id uuid
    REFERENCES public.data_drop_reservations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS vtu_purchase_attempts_data_drop_idx
  ON public.vtu_purchase_attempts(data_drop_campaign_id, data_drop_reservation_id)
  WHERE data_drop_campaign_id IS NOT NULL;

ALTER TABLE public.data_drop_reservations
  DROP CONSTRAINT IF EXISTS data_drop_reservations_status_check;
ALTER TABLE public.data_drop_reservations
  ADD CONSTRAINT data_drop_reservations_status_check
  CHECK (status IN ('reserved','claimed','expired','cancelled','failed'));

CREATE OR REPLACE FUNCTION public.arewabundle_apply_webhook(
  _request_id text,
  _status text,
  _response text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  v_attempt public.vtu_purchase_attempts%ROWTYPE;
  v_existing_refund public.wallet_transactions%ROWTYPE;
  v_purchase public.wallet_transactions%ROWTYPE;
  v_campaign_id uuid;
  v_now timestamptz := now();
BEGIN
  IF _request_id IS NULL OR length(trim(_request_id)) < 8 OR length(_request_id) > 120 THEN
    RAISE EXCEPTION 'Invalid Arewabundle request reference.';
  END IF;
  IF lower(trim(_status)) NOT IN ('success','fail') THEN
    RAISE EXCEPTION 'Unsupported Arewabundle callback status.';
  END IF;

  SELECT * INTO v_attempt
  FROM public.vtu_purchase_attempts
  WHERE reference=trim(_request_id)
    AND provider='arewabundle'
    AND service='data'
  FOR UPDATE;

  IF NOT FOUND THEN
    -- Acknowledge unknown/old references without changing any wallet.
    RETURN jsonb_build_object('received',true,'matched',false,'applied',false);
  END IF;

  IF lower(trim(_status))='success' THEN
    IF v_attempt.status IN ('refunded','refund_failed','debit_failed') THEN
      RETURN jsonb_build_object('received',true,'matched',true,'applied',false,'reason','Transaction is already refunded or was not debited.');
    END IF;
    UPDATE public.vtu_purchase_attempts
      SET status='successful',
          provider_reference=coalesce(provider_reference,trim(_request_id)),
          provider_message=left(coalesce(nullif(_response,''),'Arewabundle webhook confirmed success.'),500),
          updated_at=v_now
      WHERE reference=v_attempt.reference
        AND status NOT IN ('refunded','refund_failed','debit_failed');
    RETURN jsonb_build_object('received',true,'matched',true,'applied',true,'status','successful');
  END IF;

  -- A later failure callback must never reverse a transaction already
  -- confirmed successful by either the synchronous response or a callback.
  IF v_attempt.status='successful' THEN
    RETURN jsonb_build_object('received',true,'matched',true,'applied',false,'reason','Success is already final.');
  END IF;
  IF v_attempt.status='refunded' THEN
    RETURN jsonb_build_object('received',true,'matched',true,'applied',false,'status','refunded');
  END IF;
  IF v_attempt.status='debit_failed' THEN
    RETURN jsonb_build_object('received',true,'matched',true,'applied',false,'reason','Wallet debit did not complete.');
  END IF;

  -- Verify that the original purchase debit exists before issuing a refund.
  SELECT * INTO v_purchase
  FROM public.wallet_transactions
  WHERE reference=v_attempt.reference
    AND user_id=v_attempt.user_id
    AND category='purchase'
    AND amount_kobo=-v_attempt.amount_kobo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase debit could not be verified for Arewabundle reference %.',v_attempt.reference;
  END IF;

  -- Synchronous fail handling may already have posted this exact refund.
  -- Reuse it only when every ledger attribute matches.
  SELECT * INTO v_existing_refund
  FROM public.wallet_transactions
  WHERE reference='refund:'||v_attempt.reference;

  IF FOUND THEN
    IF v_existing_refund.user_id<>v_attempt.user_id
       OR v_existing_refund.category<>'refund'
       OR v_existing_refund.amount_kobo<>v_attempt.amount_kobo THEN
      RAISE EXCEPTION 'Existing refund ledger entry does not match Arewabundle reference %.',v_attempt.reference;
    END IF;
  ELSE
    PERFORM public.wallet_post(
      v_attempt.user_id,
      'refund'::public.wallet_txn_category,
      v_attempt.amount_kobo,
      'refund:'||v_attempt.reference,
      'Arewabundle confirmed failed data purchase '||v_attempt.reference
    );
  END IF;

  SELECT * INTO v_existing_refund
  FROM public.wallet_transactions
  WHERE reference='refund:'||v_attempt.reference;
  IF NOT FOUND
     OR v_existing_refund.user_id<>v_attempt.user_id
     OR v_existing_refund.category<>'refund'
     OR v_existing_refund.amount_kobo<>v_attempt.amount_kobo THEN
    RAISE EXCEPTION 'Arewabundle failure refund could not be verified for %.',v_attempt.reference;
  END IF;

  UPDATE public.vtu_purchase_attempts
    SET status='refunded',
        provider_reference=coalesce(provider_reference,trim(_request_id)),
        provider_message=left(coalesce(nullif(_response,''),'Arewabundle webhook confirmed failure.')||' Wallet refund verified.',500),
        updated_at=v_now
    WHERE reference=v_attempt.reference;

  -- If this attempt belongs to a Data Drop, release its failed recipient slot
  -- once and return the campaign capacity. Ordinary VTU purchases have NULLs.
  IF v_attempt.data_drop_reservation_id IS NOT NULL THEN
    UPDATE public.data_drop_reservations
      SET status='failed'
      WHERE id=v_attempt.data_drop_reservation_id
        AND status='claimed'
      RETURNING campaign_id INTO v_campaign_id;
    IF FOUND THEN
      UPDATE public.data_drop_campaigns
        SET claimed_count=greatest(0,claimed_count-1),
            remaining_slots=least(max_claims,remaining_slots+1)
        WHERE id=v_campaign_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('received',true,'matched',true,'applied',true,'status','refunded');
END;
$$;

REVOKE ALL ON FUNCTION public.arewabundle_apply_webhook(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.arewabundle_apply_webhook(text,text,text) TO service_role;
