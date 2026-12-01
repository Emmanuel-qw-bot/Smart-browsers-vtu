ALTER POLICY "Vault settings readable by authenticated" ON public.datalock_vault_settings TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')));
CREATE OR REPLACE FUNCTION public.get_customer_datalock_settings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (select auth.uid()) IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  RETURN (SELECT jsonb_build_object('enabled', enabled, 'premium_upgrade_price_kobo', premium_upgrade_price_kobo, 'daily_drip_enabled', daily_drip_enabled, 'pocket_safe_enabled', pocket_safe_enabled, 'service_fee_mode', service_fee_mode, 'service_fee_kobo', service_fee_kobo, 'service_fee_percent', service_fee_percent, 'minimum_release_mb', minimum_release_mb, 'maximum_release_mb', maximum_release_mb, 'schedules', schedules) FROM public.datalock_vault_settings WHERE id = true);
END;
$$;
REVOKE ALL ON FUNCTION public.get_customer_datalock_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_customer_datalock_settings() TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.guard_airtime_cash_payout()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.airtime_cash_settings%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO s FROM public.airtime_cash_settings WHERE id = true FOR SHARE;
    IF NOT FOUND OR NOT s.enabled THEN RAISE EXCEPTION 'Airtime-to-cash is unavailable'; END IF;
    IF NEW.amount_naira < s.minimum_amount_naira OR NEW.amount_naira > s.maximum_amount_naira THEN RAISE EXCEPTION 'Amount outside the configured limits'; END IF;
    IF NEW.network NOT IN ('MTN','Airtel','Glo','9mobile') OR NEW.sender_phone !~ '^(0[789][0-9]{9}|234[789][0-9]{9})$' THEN RAISE EXCEPTION 'Invalid network or phone number'; END IF;
    IF NEW.payout_method = 'bank' AND (NOT NEW.bank_details_confirmed OR coalesce(trim(NEW.bank_name),'') = '' OR coalesce(trim(NEW.bank_account_name),'') = '' OR coalesce(NEW.bank_account_number,'') !~ '^[0-9]{10}$') THEN RAISE EXCEPTION 'Complete and confirm your bank details'; END IF;
    NEW.fee_percent := s.fee_percent;
    NEW.payout_naira := floor(NEW.amount_naira::numeric * (100 - s.fee_percent) / 100)::integer;
    IF NEW.payout_naira < 1 THEN RAISE EXCEPTION 'Payout amount is too small'; END IF;
    NEW.status := 'pending'; NEW.wallet_transaction_id := NULL; NEW.admin_note := NULL;
  ELSE
    IF ROW(NEW.user_id, NEW.amount_naira, NEW.fee_percent, NEW.payout_naira, NEW.payout_method, NEW.network, NEW.sender_phone, NEW.bank_name, NEW.bank_account_number, NEW.bank_account_name, NEW.bank_details_confirmed) IS DISTINCT FROM ROW(OLD.user_id, OLD.amount_naira, OLD.fee_percent, OLD.payout_naira, OLD.payout_method, OLD.network, OLD.sender_phone, OLD.bank_name, OLD.bank_account_number, OLD.bank_account_name, OLD.bank_details_confirmed) THEN RAISE EXCEPTION 'Submitted conversion details cannot be changed'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_airtime_cash_payout() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_airtime_cash_payout BEFORE INSERT OR UPDATE ON public.airtime_cash_requests FOR EACH ROW EXECUTE FUNCTION public.guard_airtime_cash_payout();

-- Transactional regression checks: deliberately roll back test rows and settings.
DO $$
DECLARE u uuid; r public.airtime_cash_requests%ROWTYPE; blocked boolean;
BEGIN
  SELECT id INTO u FROM public.profiles LIMIT 1;
  IF u IS NULL THEN RAISE EXCEPTION 'Security regression requires an existing profile'; END IF;
  BEGIN
    UPDATE public.airtime_cash_settings SET enabled=true,fee_percent=20,minimum_amount_naira=500,maximum_amount_naira=50000 WHERE id=true;
    INSERT INTO public.airtime_cash_requests(user_id,sender_phone,network,amount_naira,fee_percent,payout_naira,payout_method,admin_note)
      VALUES(u,'08000000000','MTN',1000,-99,999999,'wallet','forged') RETURNING * INTO r;
    IF r.payout_naira <> 800 OR r.fee_percent <> 20 OR r.admin_note IS NOT NULL THEN RAISE EXCEPTION 'Forged payout was accepted'; END IF;
    blocked := false;
    BEGIN UPDATE public.airtime_cash_requests SET payout_naira=999999 WHERE id=r.id;
    EXCEPTION WHEN raise_exception THEN blocked := true; END;
    IF NOT blocked THEN RAISE EXCEPTION 'Payout modification was accepted'; END IF;
    blocked := false;
    BEGIN INSERT INTO public.airtime_cash_requests(user_id,sender_phone,network,amount_naira,fee_percent,payout_naira,payout_method) VALUES(u,'08000000000','MTN',499,20,400,'wallet');
    EXCEPTION WHEN raise_exception THEN blocked := true; END;
    IF NOT blocked THEN RAISE EXCEPTION 'Below-minimum request was accepted'; END IF;
    UPDATE public.airtime_cash_settings SET enabled=false WHERE id=true;
    blocked := false;
    BEGIN INSERT INTO public.airtime_cash_requests(user_id,sender_phone,network,amount_naira,fee_percent,payout_naira,payout_method) VALUES(u,'08000000000','MTN',1000,20,800,'wallet');
    EXCEPTION WHEN raise_exception THEN blocked := true; END;
    IF NOT blocked THEN RAISE EXCEPTION 'Disabled service accepted request'; END IF;
    RAISE EXCEPTION USING ERRCODE='Z0001',MESSAGE='Rollback successful security regression';
  EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL;
  END;
END;
$$;