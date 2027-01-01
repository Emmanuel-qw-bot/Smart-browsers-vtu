-- STEP 2 SAFETY PATCH. Run manually once; does not enable the offer.
BEGIN;
ALTER TABLE public.weekly_flash_purchases ADD COLUMN IF NOT EXISTS dispatched_at timestamptz;

-- Keep original atomic operations private behind serialized, validated wrappers.
DO $$ BEGIN
  IF to_regprocedure('public.weekly_flash_buy_pass_base(uuid)') IS NULL THEN
    ALTER FUNCTION public.weekly_flash_buy_pass(uuid) RENAME TO weekly_flash_buy_pass_base;
    ALTER FUNCTION public.weekly_flash_init_purchase(text,uuid,text,uuid) RENAME TO weekly_flash_init_purchase_base;
    ALTER FUNCTION public.weekly_flash_refund_purchase(uuid,text) RENAME TO weekly_flash_refund_purchase_base;
    ALTER FUNCTION public.weekly_flash_get_or_create_current_cycle() RENAME TO weekly_flash_current_cycle_base;
  END IF;
END $$;
-- PostgreSQL supports date + time, not timestamp + time. Repair the
-- original cycle helper while preserving its existing settings/snapshot logic.
DO $$ BEGIN
 EXECUTE replace(pg_get_functiondef('public.weekly_flash_current_cycle_base()'::regprocedure),
  '::timestamp + s.', '+ s.');
END $$;
REVOKE ALL ON FUNCTION public.weekly_flash_buy_pass_base(uuid),
 public.weekly_flash_init_purchase_base(text,uuid,text,uuid),
 public.weekly_flash_refund_purchase_base(uuid,text),
 public.weekly_flash_current_cycle_base() FROM PUBLIC, anon, authenticated, service_role;

-- All money/cycle operations use the same transaction lock. This also prevents
-- concurrent request-ID retries and refund/purchase lock-order deadlocks.
CREATE OR REPLACE FUNCTION public.weekly_flash_get_or_create_current_cycle()
RETURNS public.weekly_flash_cycles LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.weekly_flash_cycles;
BEGIN
 PERFORM pg_advisory_xact_lock(20270101, 50);
 c := public.weekly_flash_current_cycle_base();
 RETURN c;
END $$;

CREATE OR REPLACE FUNCTION public.weekly_flash_validate_configuration()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.weekly_flash_settings;
BEGIN
 SELECT * INTO STRICT s FROM public.weekly_flash_settings WHERE id=1;
 IF s.pass_fee_kobo <= 0 OR s.promo_share_kobo <= 0 OR s.promo_share_kobo > s.pass_fee_kobo THEN
  RAISE EXCEPTION 'Set a positive pass fee and a valid promo budget.';
 END IF;
 IF s.guaranteed_buys_per_pass < 1 OR NOT EXISTS (
  SELECT 1 FROM public.vtu_products p JOIN public.vtu_providers v ON v.id=p.provider_id
  WHERE p.id=s.guaranteed_product_id AND p.service='data' AND p.active AND NOT p.archived
   AND p.data_size_mb=1024 AND p.data_plan_id>0 AND p.network_id>0
   AND p.cost_kobo=s.guaranteed_cost_kobo AND s.guaranteed_price_kobo>=p.cost_kobo
   AND v.enabled AND v.data_enabled AND v.adapter='arewabundle'
 ) THEN RAISE EXCEPTION 'Link a verified Arewabundle 1GB guaranteed plan and update its actual cost first.'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.weekly_flash_plans WHERE active) THEN
  RAISE EXCEPTION 'Activate at least one linked promo plan.';
 END IF;
 IF EXISTS (
  SELECT 1 FROM public.weekly_flash_plans f
  LEFT JOIN public.vtu_products p ON p.id=f.product_id
  LEFT JOIN public.vtu_providers v ON v.id=p.provider_id
  WHERE f.active AND (p.id IS NULL OR p.service<>'data' OR NOT p.active OR p.archived
   OR p.data_plan_id IS NULL OR p.data_plan_id<=0 OR p.network_id<=0
   OR p.cost_kobo IS NULL OR p.cost_kobo<>f.cost_kobo
   OR p.data_size_mb IS NULL OR p.data_size_mb<>f.plan_size_mb
   OR upper(trim(p.network_name))<>upper(trim(f.network_name))
   OR NOT v.enabled OR NOT v.data_enabled OR v.adapter<>'arewabundle')
 ) THEN RAISE EXCEPTION 'A promo mapping or actual provider cost needs correction. Payments are blocked.'; END IF;
 IF (SELECT max(greatest(0,cost_kobo-promo_price_kobo)) FROM public.weekly_flash_plans WHERE active)=0 THEN
  RAISE EXCEPTION 'At least one flash plan must have a subsidy to calculate slots.';
 END IF;
END $$;

-- Do not change promises/prices midway through a paid cycle. Pause remains available.
CREATE OR REPLACE FUNCTION public.weekly_flash_freeze_paid_offer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(20270101,50);
 IF EXISTS (SELECT 1 FROM public.weekly_flash_cycles WHERE passes_sold>0 AND week_closes_at>now()) THEN
  IF TG_TABLE_NAME='weekly_flash_settings' AND TG_OP='UPDATE'
   AND (to_jsonb(NEW)-'enabled'-'updated_at')=(to_jsonb(OLD)-'enabled'-'updated_at') THEN
   RETURN NEW;
  END IF;
  RAISE EXCEPTION 'This paid week is locked. Pause it if needed; edit the offer after the week ends.';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS weekly_flash_freeze_settings ON public.weekly_flash_settings;
CREATE TRIGGER weekly_flash_freeze_settings BEFORE UPDATE OR DELETE ON public.weekly_flash_settings
 FOR EACH ROW EXECUTE FUNCTION public.weekly_flash_freeze_paid_offer();
DROP TRIGGER IF EXISTS weekly_flash_freeze_plans ON public.weekly_flash_plans;
CREATE TRIGGER weekly_flash_freeze_plans BEFORE INSERT OR UPDATE OR DELETE ON public.weekly_flash_plans
 FOR EACH ROW EXECUTE FUNCTION public.weekly_flash_freeze_paid_offer();

CREATE OR REPLACE FUNCTION public.weekly_flash_buy_pass(_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.weekly_flash_cycles; p public.weekly_flash_passes;
BEGIN
 IF auth.uid() IS NULL OR _request_id IS NULL THEN RAISE EXCEPTION 'Sign in and supply a request identifier.'; END IF;
 PERFORM pg_advisory_xact_lock(20270101,50);
 SELECT * INTO p FROM public.weekly_flash_passes WHERE user_id=auth.uid() AND request_id=_request_id;
 IF FOUND THEN RETURN jsonb_build_object('success',true,'already_purchased',true,'pass_id',p.id,'cycle_id',p.cycle_id); END IF;
 PERFORM public.weekly_flash_validate_configuration();
 c := public.weekly_flash_get_or_create_current_cycle();
 IF now()>=c.drop_opens_at THEN RAISE EXCEPTION 'Pass sales are closed for this week. Join next week.'; END IF;
 RETURN public.weekly_flash_buy_pass_base(_request_id);
END $$;

CREATE OR REPLACE FUNCTION public.weekly_flash_init_purchase(_purchase_type text,_plan_id uuid,_phone text,_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.weekly_flash_cycles; p public.weekly_flash_purchases; f public.weekly_flash_plans;
BEGIN
 IF auth.uid() IS NULL OR _request_id IS NULL OR _purchase_type IS NULL OR _purchase_type NOT IN ('guaranteed','flash') THEN
  RAISE EXCEPTION 'Invalid signed-in purchase request.';
 END IF;
 PERFORM pg_advisory_xact_lock(20270101,50);
 SELECT * INTO p FROM public.weekly_flash_purchases WHERE user_id=auth.uid() AND request_id=_request_id;
 IF FOUND THEN RETURN jsonb_build_object('success',true,'already_exists',true,'purchase_id',p.id,'status',p.status,'reference',p.reference); END IF;
 PERFORM public.weekly_flash_validate_configuration();
 c := public.weekly_flash_get_or_create_current_cycle();
 IF now()<c.pass_opens_at THEN RAISE EXCEPTION 'The weekly offer is not open yet.'; END IF;
 IF _purchase_type='flash' THEN
  SELECT * INTO f FROM public.weekly_flash_plans WHERE id=_plan_id AND active;
  IF NOT FOUND OR greatest(0,f.cost_kobo-f.promo_price_kobo)*c.flash_allowances_per_winner>c.max_loss_per_winner_kobo THEN
   RAISE EXCEPTION 'This plan exceeds the reserved subsidy budget.';
  END IF;
 END IF;
 RETURN public.weekly_flash_init_purchase_base(_purchase_type,_plan_id,_phone,_request_id);
END $$;

CREATE OR REPLACE FUNCTION public.weekly_flash_refund_purchase(_purchase_id uuid,_message text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r jsonb; p public.weekly_flash_purchases; t public.wallet_transactions;
BEGIN
 PERFORM pg_advisory_xact_lock(20270101,50);
 r := public.weekly_flash_refund_purchase_base(_purchase_id,_message);
 SELECT * INTO STRICT p FROM public.weekly_flash_purchases WHERE id=_purchase_id;
 SELECT * INTO t FROM public.wallet_transactions WHERE reference='refund:'||p.reference;
 IF NOT FOUND OR t.user_id<>p.user_id OR t.category<>'refund' OR t.amount_kobo<>p.amount_kobo THEN
  RAISE EXCEPTION 'Refund ledger verification failed. The transaction has been rolled back.';
 END IF;
 RETURN r;
END $$;

-- Claim dispatch ONCE, durably. A killed request never causes a second delivery.
CREATE OR REPLACE FUNCTION public.weekly_flash_claim_dispatch(_purchase_id uuid,_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE n integer;
BEGIN
 UPDATE public.weekly_flash_purchases SET dispatched_at=now(),updated_at=now()
 WHERE id=_purchase_id AND user_id=_user_id AND status='pending' AND dispatched_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n=1;
END $$;

-- Version check; new payment endpoints refuse to run without this patch.
CREATE OR REPLACE FUNCTION public.weekly_flash_safety_version()
RETURNS integer LANGUAGE sql STABLE SET search_path=public AS $$ SELECT 2 $$;

-- Aggregates over ALL purchases, not a truncated browser list. This is gross
-- contribution, not net business profit (ads, funding and operating costs excluded).
CREATE OR REPLACE FUNCTION public.weekly_flash_admin_report(_cycle_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.weekly_flash_cycles; confirmed bigint; held bigint; remaining bigint; slots_remaining bigint;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator permission required.'; END IF;
 SELECT * INTO STRICT c FROM public.weekly_flash_cycles WHERE id=_cycle_id;
 SELECT coalesce(sum(cost_kobo-amount_kobo) FILTER (WHERE status='successful'),0),
        coalesce(sum(subsidy_kobo) FILTER (WHERE status IN ('pending','uncertain')),0)
 INTO confirmed,held FROM public.weekly_flash_purchases WHERE cycle_id=c.id;
 slots_remaining := greatest(0,c.total_slots-c.claimed_slots)::bigint*c.max_loss_per_winner_kobo;
 SELECT coalesce(sum(greatest(0,c.flash_allowances_per_winner-p.flash_buys_used)::bigint*c.max_loss_per_winner_kobo/c.flash_allowances_per_winner),0)
 INTO remaining FROM public.weekly_flash_passes p WHERE p.cycle_id=c.id AND p.flash_slot_claimed;
 IF now()>=c.week_closes_at THEN remaining := 0; slots_remaining := 0; END IF;
 RETURN jsonb_build_object('cycle_id',c.id,'pass_cash_kobo',c.total_cash_kobo,
 'confirmed_purchase_loss_kobo',confirmed,'pending_subsidy_kobo',held,
 'remaining_commitment_kobo',remaining+slots_remaining,
 'gross_contribution_kobo',c.total_cash_kobo-confirmed,
 'conservative_contribution_kobo',c.total_cash_kobo-confirmed-held-remaining-slots_remaining,
 'is_final',now()>=c.week_closes_at AND held=0 AND NOT EXISTS (
  SELECT 1 FROM public.weekly_flash_purchases WHERE cycle_id=c.id AND status IN ('pending','uncertain')));
END $$;

REVOKE ALL ON FUNCTION public.weekly_flash_validate_configuration(),public.weekly_flash_freeze_paid_offer() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.weekly_flash_get_or_create_current_cycle(),public.weekly_flash_buy_pass(uuid),public.weekly_flash_init_purchase(text,uuid,text,uuid),public.weekly_flash_safety_version(),public.weekly_flash_admin_report(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.weekly_flash_get_or_create_current_cycle(),public.weekly_flash_buy_pass(uuid),public.weekly_flash_init_purchase(text,uuid,text,uuid),public.weekly_flash_safety_version(),public.weekly_flash_admin_report(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.weekly_flash_claim_dispatch(uuid,uuid),public.weekly_flash_refund_purchase(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.weekly_flash_claim_dispatch(uuid,uuid),public.weekly_flash_refund_purchase(uuid,text),public.weekly_flash_safety_version() TO service_role;
COMMIT;
