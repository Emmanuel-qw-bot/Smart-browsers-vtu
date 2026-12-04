-- Secure Data Drop wallet funding. Funds are charged once and held against
-- the exact Arewabundle plan used for each recipient. A funded campaign is
-- NOT publicly claimable until provider settlement has been verified.
ALTER TABLE public.vtu_products
  ADD COLUMN IF NOT EXISTS data_size_mb integer;
ALTER TABLE public.vtu_products
  ADD CONSTRAINT vtu_products_data_size_mb_check
  CHECK (data_size_mb IS NULL OR (service='data' AND data_size_mb BETWEEN 1 AND 1000000));

ALTER TABLE public.data_drop_campaigns
  DROP CONSTRAINT IF EXISTS data_drop_campaigns_status_check;
ALTER TABLE public.data_drop_campaigns
  ADD CONSTRAINT data_drop_campaigns_status_check
  CHECK (status IN ('draft','funded','active','expired','closed'));
ALTER TABLE public.data_drop_campaigns
  ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.vtu_products(id),
  ADD COLUMN IF NOT EXISTS unit_price_kobo bigint CHECK (unit_price_kobo IS NULL OR unit_price_kobo>0),
  ADD COLUMN IF NOT EXISTS total_charge_kobo bigint CHECK (total_charge_kobo IS NULL OR total_charge_kobo>0),
  ADD COLUMN IF NOT EXISTS funding_reference text UNIQUE,
  ADD COLUMN IF NOT EXISTS funded_at timestamptz;

-- Preview is server-side only. It returns a price only when one exact, active
-- Arewabundle plan matches the campaign's network and per-recipient MB size.
CREATE OR REPLACE FUNCTION public.data_drop_funding_quote(_campaign_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 c public.data_drop_campaigns%ROWTYPE;
 p public.vtu_products%ROWTYPE;
 n integer;
BEGIN
 SELECT * INTO c FROM public.data_drop_campaigns WHERE id=_campaign_id AND creator_id=auth.uid();
 IF NOT FOUND OR c.status<>'draft' THEN RAISE EXCEPTION 'Only your own draft Data Drop can be funded.'; END IF;
 SELECT count(*) INTO n
 FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.data_plan_id IS NOT NULL
   AND x.selling_price_kobo IS NOT NULL
   AND v.adapter='arewabundle' AND v.enabled=true AND v.data_enabled=true;
 IF n=0 THEN RAISE EXCEPTION 'No active Arewabundle plan exactly matches % MB on %. Ask the admin to configure the exact plan size first.',c.per_claim_mb,c.network; END IF;
 IF n>1 THEN RAISE EXCEPTION 'More than one active provider plan matches this network and size. Ask the admin to resolve duplicate mappings.'; END IF;
 SELECT x.* INTO p FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.data_plan_id IS NOT NULL
   AND x.selling_price_kobo IS NOT NULL
   AND v.adapter='arewabundle' AND v.enabled=true AND v.data_enabled=true;
 RETURN jsonb_build_object('campaign_id',c.id,'network',c.network,'per_claim_mb',c.per_claim_mb,
   'max_claims',c.max_claims,'unit_price_kobo',p.selling_price_kobo,
   'total_charge_kobo',p.selling_price_kobo*c.max_claims,'plan_name',p.plan_name,
   'message','This is the total amount charged once for all recipient slots.');
END $$;
REVOKE ALL ON FUNCTION public.data_drop_funding_quote(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_funding_quote(uuid) TO authenticated;

-- Called only by the trusted server using service_role. Locks campaign and
-- wallet, checks the exact plan again, posts one idempotent debit and marks
-- the campaign funded in the same database transaction.
CREATE OR REPLACE FUNCTION public.data_drop_fund_campaign(_campaign_id uuid,_creator_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 c public.data_drop_campaigns%ROWTYPE;
 p public.vtu_products%ROWTYPE;
 v_price bigint;
 v_total bigint;
 v_ref text;
 v_tx uuid;
 n integer;
BEGIN
 SELECT * INTO c FROM public.data_drop_campaigns WHERE id=_campaign_id FOR UPDATE;
 IF NOT FOUND OR c.creator_id<>_creator_id THEN RAISE EXCEPTION 'Data Drop not found.'; END IF;
 IF c.status='funded' THEN
   RETURN jsonb_build_object('success',true,'already_funded',true,'reference',c.funding_reference,'total_charge_kobo',c.total_charge_kobo,'status',c.status);
 END IF;
 IF c.status<>'draft' THEN RAISE EXCEPTION 'Only a draft Data Drop can be funded.'; END IF;
 SELECT count(*) INTO n FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.data_plan_id IS NOT NULL
   AND x.selling_price_kobo IS NOT NULL
   AND v.adapter='arewabundle' AND v.enabled=true AND v.data_enabled=true;
 IF n<>1 THEN RAISE EXCEPTION 'An exact, unique active Arewabundle plan is required before funding.'; END IF;
 SELECT x.* INTO p FROM public.vtu_products x JOIN public.vtu_providers v ON v.id=x.provider_id
 WHERE x.service='data' AND x.archived=false AND x.active=true
   AND lower(trim(x.network_name))=lower(trim(c.network))
   AND x.data_size_mb=c.per_claim_mb AND x.data_plan_id IS NOT NULL
   AND x.selling_price_kobo IS NOT NULL
   AND v.adapter='arewabundle' AND v.enabled=true AND v.data_enabled=true;
 v_price:=p.selling_price_kobo;
 v_total:=v_price*c.max_claims;
 IF v_total<=0 OR v_total>9000000000000000 THEN RAISE EXCEPTION 'Calculated Data Drop price is invalid.'; END IF;
 v_ref:='DATA-DROP-'||c.id::text;
 v_tx:=public.wallet_post(_creator_id,'purchase',-v_total,v_ref,
   'Data Drop funding: '||c.title||' · '||c.max_claims||' slots · '||c.network);
 UPDATE public.data_drop_campaigns SET status='funded',product_id=p.id,
   unit_price_kobo=v_price,total_charge_kobo=v_total,funding_reference=v_ref,funded_at=now()
 WHERE id=c.id;
 RETURN jsonb_build_object('success',true,'already_funded',false,'reference',v_ref,
   'total_charge_kobo',v_total,'unit_price_kobo',v_price,'status','funded',
   'message','Wallet charged once. Funds are reserved; the link remains unpublished until provider delivery is verified.');
END $$;
REVOKE ALL ON FUNCTION public.data_drop_fund_campaign(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.data_drop_fund_campaign(uuid,uuid) TO service_role;
