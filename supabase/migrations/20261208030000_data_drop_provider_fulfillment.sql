-- Data Drop: activate atomically with funding and refund one prepaid slot
-- only after a provider has definitively confirmed that delivery failed.
CREATE OR REPLACE FUNCTION public.data_drop_funding_quote(_campaign_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.data_drop_campaigns%ROWTYPE; p public.vtu_products%ROWTYPE; n integer;
BEGIN
 SELECT * INTO c FROM public.data_drop_campaigns WHERE id=_campaign_id AND creator_id=auth.uid();
 IF NOT FOUND OR c.status<>'draft' THEN RAISE EXCEPTION 'Only your own draft Data Drop can be funded.'; END IF;
 SELECT count(*) INTO n
 FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.selling_price_kobo>0
   AND ((v.adapter='arewabundle' AND x.data_plan_id IS NOT NULL)
     OR (v.adapter='bigisub' AND x.data_plan_id IS NOT NULL))
   AND v.enabled=true AND v.data_enabled=true;
 IF n=0 THEN RAISE EXCEPTION 'No active Arewabundle or Bigisub plan exactly matches % MB on %. Configure the exact plan first.',c.per_claim_mb,c.network; END IF;
 IF n>1 THEN RAISE EXCEPTION 'More than one active provider plan matches this network and size. Resolve duplicate mappings first.'; END IF;
 SELECT x.* INTO p FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.selling_price_kobo>0
   AND x.data_plan_id IS NOT NULL AND v.enabled=true AND v.data_enabled=true
   AND v.adapter IN ('arewabundle','bigisub');
 RETURN jsonb_build_object('campaign_id',c.id,'network',c.network,'per_claim_mb',c.per_claim_mb,
   'max_claims',c.max_claims,'unit_price_kobo',p.selling_price_kobo,
   'total_charge_kobo',p.selling_price_kobo*c.max_claims,'plan_name',p.plan_name,
   'message','Total creator wallet charge for all recipient slots.');
END $$;
REVOKE ALL ON FUNCTION public.data_drop_funding_quote(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_funding_quote(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.data_drop_fund_campaign(_campaign_id uuid,_creator_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.data_drop_campaigns%ROWTYPE; p public.vtu_products%ROWTYPE;
 v_price bigint; v_total bigint; v_ref text; n integer;
BEGIN
 SELECT * INTO c FROM public.data_drop_campaigns WHERE id=_campaign_id FOR UPDATE;
 IF NOT FOUND OR c.creator_id<>_creator_id THEN RAISE EXCEPTION 'Data Drop not found.'; END IF;
 IF c.status IN ('funded','active') THEN
   RETURN jsonb_build_object('success',true,'already_funded',true,'reference',c.funding_reference,
     'total_charge_kobo',c.total_charge_kobo,'status',c.status,'code',c.code);
 END IF;
 IF c.status<>'draft' THEN RAISE EXCEPTION 'Only a draft Data Drop can be funded.'; END IF;
 SELECT count(*) INTO n FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.data_plan_id IS NOT NULL
   AND x.selling_price_kobo>0 AND v.enabled=true AND v.data_enabled=true
   AND v.adapter IN ('arewabundle','bigisub');
 IF n<>1 THEN RAISE EXCEPTION 'An exact unique active Arewabundle or Bigisub plan is required.'; END IF;
 SELECT x.* INTO p FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.data_plan_id IS NOT NULL
   AND x.selling_price_kobo>0 AND v.enabled=true AND v.data_enabled=true
   AND v.adapter IN ('arewabundle','bigisub');
 v_price:=p.selling_price_kobo; v_total:=v_price*c.max_claims;
 IF v_total<=0 OR v_total>9000000000000000 THEN RAISE EXCEPTION 'Calculated Data Drop price is invalid.'; END IF;
 v_ref:='DATA-DROP-'||c.id::text;
 PERFORM public.wallet_post(_creator_id,'purchase',-v_total,v_ref,
   'Data Drop funding: '||c.title||' · '||c.max_claims||' slots · '||c.network);
 UPDATE public.data_drop_campaigns SET status='active',product_id=p.id,
   unit_price_kobo=v_price,total_charge_kobo=v_total,funding_reference=v_ref,
   funded_at=now(),expires_at=now()+interval '24 hours'
 WHERE id=c.id;
 RETURN jsonb_build_object('success',true,'already_funded',false,'reference',v_ref,
   'total_charge_kobo',v_total,'unit_price_kobo',v_price,'status','active','code',c.code,
   'message','Wallet debited once and the Data Drop link is live for 24 hours.');
END $$;
REVOKE ALL ON FUNCTION public.data_drop_fund_campaign(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.data_drop_fund_campaign(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.data_drop_refund_failed_slot(_request_id text,_response text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a public.vtu_purchase_attempts%ROWTYPE; c public.data_drop_campaigns%ROWTYPE;
 tx public.wallet_transactions%ROWTYPE; refund_ref text; existing public.wallet_transactions%ROWTYPE;
BEGIN
 SELECT * INTO a FROM public.vtu_purchase_attempts
 WHERE reference=trim(_request_id) AND service='data' FOR UPDATE;
 IF NOT FOUND OR a.data_drop_campaign_id IS NULL OR a.data_drop_reservation_id IS NULL THEN
   RAISE EXCEPTION 'Data Drop delivery attempt not found.';
 END IF;
 SELECT * INTO c FROM public.data_drop_campaigns WHERE id=a.data_drop_campaign_id FOR UPDATE;
 IF NOT FOUND OR c.creator_id<>a.user_id OR c.unit_price_kobo<>a.amount_kobo THEN
   RAISE EXCEPTION 'Data Drop creator funding verification failed.';
 END IF;
 IF a.status='successful' THEN
   RETURN jsonb_build_object('success',true,'status','successful','already_settled',true);
 END IF;
 refund_ref:='refund:'||a.reference;
 SELECT * INTO tx FROM public.wallet_transactions
 WHERE reference=c.funding_reference AND user_id=c.creator_id
   AND category='purchase' AND amount_kobo=-c.total_charge_kobo;
 IF NOT FOUND THEN RAISE EXCEPTION 'Original campaign funding debit could not be verified.'; END IF;
 SELECT * INTO existing FROM public.wallet_transactions WHERE reference=refund_ref;
 IF FOUND THEN
   IF existing.user_id<>c.creator_id OR existing.category<>'refund' OR existing.amount_kobo<>a.amount_kobo THEN
     RAISE EXCEPTION 'Existing slot refund does not match this delivery.';
   END IF;
 ELSE
   PERFORM public.wallet_post(c.creator_id,'refund'::public.wallet_txn_category,a.amount_kobo,
     refund_ref,'Data Drop slot refund: provider confirmed failed delivery '||a.reference);
 END IF;
 SELECT * INTO existing FROM public.wallet_transactions WHERE reference=refund_ref;
 IF NOT FOUND OR existing.user_id<>c.creator_id OR existing.category<>'refund'
    OR existing.amount_kobo<>a.amount_kobo THEN
   RAISE EXCEPTION 'Creator slot refund could not be verified.';
 END IF;
 UPDATE public.vtu_purchase_attempts SET status='refunded',
   provider_message=left(coalesce(nullif(_response,''),'Provider confirmed failed Data Drop delivery.')||' Creator slot refund verified.',
   500),updated_at=now() WHERE reference=a.reference;
 UPDATE public.data_drop_reservations SET status='failed'
 WHERE id=a.data_drop_reservation_id AND campaign_id=a.data_drop_campaign_id AND status='claimed';
 -- The refunded slot is closed, not re-opened: the creator has received its value back.
 RETURN jsonb_build_object('success',true,'status','refunded','amount_kobo',a.amount_kobo);
END $$;
REVOKE ALL ON FUNCTION public.data_drop_refund_failed_slot(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.data_drop_refund_failed_slot(text,text) TO service_role;
