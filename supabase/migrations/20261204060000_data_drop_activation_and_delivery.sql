-- Activate a funded Data Drop only after the server verifies that the
-- Arewabundle account has enough real provider credit for every recipient.
CREATE OR REPLACE FUNCTION public.data_drop_activate_campaign(
  _campaign_id uuid,
  _creator_id uuid,
  _provider_balance_kobo bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
DECLARE
  c public.data_drop_campaigns%ROWTYPE;
  p public.vtu_products%ROWTYPE;
  v_provider_cost bigint;
BEGIN
  IF _creator_id IS NULL OR _provider_balance_kobo IS NULL OR _provider_balance_kobo < 0 THEN
    RAISE EXCEPTION 'Provider balance verification is required.';
  END IF;

  SELECT * INTO c
  FROM public.data_drop_campaigns
  WHERE id=_campaign_id AND creator_id=_creator_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data Drop not found.'; END IF;

  IF c.status='active' AND c.expires_at>now() THEN
    RETURN jsonb_build_object('success',true,'already_active',true,'status','active','expires_at',c.expires_at);
  END IF;
  IF c.status<>'funded' THEN
    RAISE EXCEPTION 'Only a funded Data Drop can be activated.';
  END IF;
  IF c.product_id IS NULL OR c.unit_price_kobo IS NULL OR c.total_charge_kobo IS NULL
     OR c.total_charge_kobo<>c.unit_price_kobo*c.max_claims THEN
    RAISE EXCEPTION 'Data Drop funding details are incomplete.';
  END IF;

  SELECT x.* INTO p
  FROM public.vtu_products x
  JOIN public.vtu_providers v ON v.id=x.provider_id
  WHERE x.id=c.product_id
    AND x.service='data'
    AND x.active=true AND x.archived=false
    AND x.data_size_mb=c.per_claim_mb
    AND lower(trim(x.network_name))=lower(trim(c.network))
    AND x.data_plan_id IS NOT NULL
    AND x.cost_kobo IS NOT NULL AND x.cost_kobo>0
    AND x.selling_price_kobo=c.unit_price_kobo
    AND v.adapter='arewabundle' AND v.enabled=true AND v.data_enabled=true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The exact Arewabundle plan is no longer active. Contact support before activating.';
  END IF;

  v_provider_cost := p.cost_kobo*c.max_claims;
  IF v_provider_cost<=0 OR v_provider_cost>9000000000000000 THEN
    RAISE EXCEPTION 'Calculated provider fulfilment cost is invalid.';
  END IF;
  IF _provider_balance_kobo<v_provider_cost THEN
    RAISE EXCEPTION 'Arewabundle balance is insufficient. Required: % kobo; available: % kobo.',
      v_provider_cost,_provider_balance_kobo;
  END IF;

  UPDATE public.data_drop_campaigns
  SET status='active',expires_at=now()+interval '24 hours'
  WHERE id=c.id;

  RETURN jsonb_build_object('success',true,'already_active',false,'status','active',
    'expires_at',now()+interval '24 hours','provider_cost_kobo',v_provider_cost);
END;
$$;

REVOKE ALL ON FUNCTION public.data_drop_activate_campaign(uuid,uuid,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.data_drop_activate_campaign(uuid,uuid,bigint) TO service_role;

-- Track definitive provider failure separately from an actual wallet refund.
ALTER TABLE public.vtu_purchase_attempts
  DROP CONSTRAINT IF EXISTS vtu_purchase_attempts_status_check;
ALTER TABLE public.vtu_purchase_attempts
  ADD CONSTRAINT vtu_purchase_attempts_status_check
  CHECK (status IN ('initiated','debit_failed','debited','pending','uncertain','successful','refunded','refund_failed','delivery_failed'));
