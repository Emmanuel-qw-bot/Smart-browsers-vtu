-- Weekly Referral Competition. Separate from the existing deposit-based referral rewards.
CREATE TABLE public.weekly_referral_competition_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  first_prize_kobo bigint NOT NULL DEFAULT 500000 CHECK (first_prize_kobo >= 0),
  second_prize_kobo bigint NOT NULL DEFAULT 250000 CHECK (second_prize_kobo >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
INSERT INTO public.weekly_referral_competition_settings(id) VALUES(true) ON CONFLICT(id) DO NOTHING;
ALTER TABLE public.weekly_referral_competition_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weekly_referral_competition_settings FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.weekly_referral_competition_settings TO authenticated;
CREATE POLICY weekly_referral_settings_read ON public.weekly_referral_competition_settings FOR SELECT TO authenticated USING(true);
CREATE POLICY weekly_referral_settings_admin_update ON public.weekly_referral_competition_settings FOR UPDATE TO authenticated USING(public.has_role(auth.uid(),'admin')) WITH CHECK(public.has_role(auth.uid(),'admin'));

CREATE TABLE public.weekly_referral_competition_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start date NOT NULL,
  referrer_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  referred_user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  purchase_reference text NOT NULL UNIQUE REFERENCES public.vtu_purchase_attempts(reference) ON DELETE CASCADE,
  qualified_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(week_start,referred_user_id)
);
CREATE INDEX weekly_referral_entries_leaderboard_idx ON public.weekly_referral_competition_entries(week_start,referrer_user_id,qualified_at);
ALTER TABLE public.weekly_referral_competition_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weekly_referral_competition_entries FROM anon, authenticated;
GRANT ALL ON public.weekly_referral_competition_entries TO service_role;

CREATE TABLE public.weekly_referral_payout_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start date NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  place smallint NOT NULL CHECK(place IN (1,2)),
  amount_kobo bigint NOT NULL CHECK(amount_kobo >= 0),
  payout_method text NOT NULL CHECK(payout_method IN ('wallet','bank')),
  bank_name text,
  account_number text,
  account_holder_name text,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','paid')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE(week_start,user_id),
  CHECK ((payout_method='wallet' AND bank_name IS NULL AND account_number IS NULL AND account_holder_name IS NULL)
      OR (payout_method='bank' AND bank_name IS NOT NULL AND account_number IS NOT NULL AND account_number ~ '^[0-9]{10}
);
ALTER TABLE public.weekly_referral_payout_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weekly_referral_payout_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.weekly_referral_payout_requests TO service_role;

CREATE OR REPLACE FUNCTION public.weekly_referral_competition_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_referrer uuid; v_local timestamp; v_week date;
BEGIN
  IF NEW.status <> 'successful' OR OLD.status IS NOT DISTINCT FROM 'successful' OR NEW.service <> 'data' THEN
    RETURN NEW;
  END IF;
  IF NOT COALESCE((SELECT enabled FROM public.weekly_referral_competition_settings WHERE id=true),false) THEN
    RETURN NEW;
  END IF;
  -- A referred customer qualifies only on their first-ever successful data purchase.
  IF EXISTS (
    SELECT 1 FROM public.vtu_purchase_attempts p
    WHERE p.user_id=NEW.user_id AND p.service='data' AND p.status='successful'
      AND p.reference<>NEW.reference
      AND (p.updated_at, p.reference) <= (NEW.updated_at, NEW.reference)
  ) THEN RETURN NEW; END IF;
  SELECT referred_by INTO v_referrer FROM public.profiles WHERE id=NEW.user_id;
  IF v_referrer IS NULL OR v_referrer=NEW.user_id THEN RETURN NEW; END IF;
  v_local := NEW.updated_at AT TIME ZONE 'Africa/Lagos';
  v_week := v_local::date - (extract(isodow FROM v_local)::int - 1);
  INSERT INTO public.weekly_referral_competition_entries(week_start,referrer_user_id,referred_user_id,purchase_reference,qualified_at)
  VALUES(v_week,v_referrer,NEW.user_id,NEW.reference,NEW.updated_at)
  ON CONFLICT(referred_user_id) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS weekly_referral_competition_capture ON public.vtu_purchase_attempts;
CREATE TRIGGER weekly_referral_competition_capture
AFTER UPDATE OF status ON public.vtu_purchase_attempts
FOR EACH ROW EXECUTE FUNCTION public.weekly_referral_competition_capture();

CREATE OR REPLACE FUNCTION public.get_weekly_referral_leaderboard()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_now timestamp := now() AT TIME ZONE 'Africa/Lagos'; v_week date; v_end timestamptz; v_rows jsonb;
BEGIN
  v_week := v_now::date - (extract(isodow FROM v_now)::int - 1);
  v_end := ((v_week + 7)::timestamp AT TIME ZONE 'Africa/Lagos');
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'rank',ranked.rank,'username',ranked.masked_username,'valid_referrals',ranked.referral_count,
    'first_reached_at',ranked.reached_at,
    'prize_kobo',CASE ranked.rank WHEN 1 THEN s.first_prize_kobo WHEN 2 THEN s.second_prize_kobo ELSE 0 END
  ) ORDER BY ranked.rank),'[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT row_number() OVER(ORDER BY counts.referral_count DESC,counts.reached_at ASC,counts.user_id ASC) AS rank,
      counts.referral_count,counts.reached_at,
      CASE WHEN length(p.username)<=4 THEN left(p.username,1)||'***'
        ELSE left(p.username,2)||repeat('*',greatest(2,length(p.username)-4))||right(p.username,2) END AS masked_username
    FROM (
      SELECT referrer_user_id AS user_id,count(*)::int AS referral_count,
        (array_agg(qualified_at ORDER BY qualified_at, id))[count(*)] AS reached_at
      FROM public.weekly_referral_competition_entries
      WHERE week_start=v_week GROUP BY referrer_user_id
    ) counts JOIN public.profiles p ON p.id=counts.user_id
  ) ranked CROSS JOIN public.weekly_referral_competition_settings s WHERE s.id=true;
  RETURN jsonb_build_object('week_start',v_week,'week_end',v_end,'server_now',now(),
    'enabled',(SELECT enabled FROM public.weekly_referral_competition_settings WHERE id=true),
    'prizes',jsonb_build_object('first', (SELECT first_prize_kobo FROM public.weekly_referral_competition_settings WHERE id=true),
      'second',(SELECT second_prize_kobo FROM public.weekly_referral_competition_settings WHERE id=true)),
    'leaderboard',v_rows);
END $$;
REVOKE EXECUTE ON FUNCTION public.get_weekly_referral_leaderboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_weekly_referral_leaderboard() TO authenticated;

CREATE OR REPLACE FUNCTION public.request_weekly_referral_payout(_method text,_bank_name text DEFAULT NULL,_account_number text DEFAULT NULL,_account_holder_name text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user uuid:=auth.uid(); v_now timestamp:=now() AT TIME ZONE 'Africa/Lagos'; v_week date; v_end timestamptz; v_place integer; v_amount bigint; v_id uuid; v_admin record;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _method NOT IN ('wallet','bank') THEN RAISE EXCEPTION 'Choose wallet or bank payout'; END IF;
  -- Payout requests during this week are for the most recently completed week.
  v_week:=(v_now::date-(extract(isodow FROM v_now)::int-1))-7;
  v_end:=((v_week+7)::timestamp AT TIME ZONE 'Africa/Lagos');
  SELECT id INTO v_id FROM public.weekly_referral_payout_requests
    WHERE week_start=v_week AND user_id=v_user;
  IF FOUND THEN RETURN v_id; END IF;
  WITH counts AS (
    SELECT referrer_user_id,count(*)::int AS referral_count,
      (array_agg(qualified_at ORDER BY qualified_at,id))[count(*)] AS reached_at
    FROM public.weekly_referral_competition_entries WHERE week_start=v_week GROUP BY referrer_user_id
  ), ranked AS (
    SELECT referrer_user_id,row_number() OVER(ORDER BY referral_count DESC,reached_at ASC,referrer_user_id ASC)::int AS place
    FROM counts
  ) SELECT r.place,CASE r.place WHEN 1 THEN s.first_prize_kobo ELSE s.second_prize_kobo END
    INTO v_place,v_amount FROM ranked r CROSS JOIN public.weekly_referral_competition_settings s
    WHERE r.referrer_user_id=v_user AND r.place<=2 AND s.id=true;
  IF v_place IS NULL THEN RAISE EXCEPTION 'Only the top two winners can request a prize'; END IF;
  IF _method='bank' AND (coalesce(trim(_bank_name),'')='' OR coalesce(_account_number,'') !~ '^[0-9]{10}) THEN
    RAISE EXCEPTION 'Enter bank name, a valid 10-digit account number and account holder name';
  END IF;
  IF _method='wallet' THEN
    PERFORM public.wallet_post(v_user,'reward',v_amount,'WRC-'||v_week||'-'||v_user,'Weekly Referral Competition prize');
    INSERT INTO public.weekly_referral_payout_requests(week_start,user_id,place,amount_kobo,payout_method,status,paid_at)
    VALUES(v_week,v_user,v_place,v_amount,'wallet','paid',now()) RETURNING id INTO v_id;
  ELSE
    INSERT INTO public.weekly_referral_payout_requests(week_start,user_id,place,amount_kobo,payout_method,bank_name,account_number,account_holder_name)
    VALUES(v_week,v_user,v_place,v_amount,'bank',trim(_bank_name),_account_number,trim(_account_holder_name)) RETURNING id INTO v_id;
    FOR v_admin IN SELECT user_id FROM public.user_roles WHERE role='admin' LOOP
      INSERT INTO public.user_notifications(user_id,notification_type,title,message,source_key,action_path)
      VALUES(v_admin.user_id,'system','Weekly competition bank payout requested',
        'A competition winner submitted a bank payout request. Review it in Admin → Weekly Referral Competition.',
        'weekly-referral-payout:'||v_id,'/admin/weekly-referral-competition')
      ON CONFLICT(user_id,notification_type,source_key) DO NOTHING;
    END LOOP;
  END IF;
  RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.request_weekly_referral_payout(text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_weekly_referral_payout(text,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_weekly_referral_competition()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_result jsonb;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator permission required'; END IF;
 SELECT jsonb_build_object(
  'settings',(SELECT to_jsonb(s) FROM public.weekly_referral_competition_settings s WHERE id=true),
  'payouts',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'week_start',r.week_start,'user_id',r.user_id,'username',p.username,'full_name',p.full_name,'place',r.place,'amount_kobo',r.amount_kobo,'payout_method',r.payout_method,'bank_name',r.bank_name,'account_number',r.account_number,'account_holder_name',r.account_holder_name,'status',r.status,'requested_at',r.requested_at) ORDER BY r.requested_at DESC) FROM public.weekly_referral_payout_requests r JOIN public.profiles p ON p.id=r.user_id),'[]'::jsonb)
 ) INTO v_result;
 RETURN v_result;
END $$;
REVOKE EXECUTE ON FUNCTION public.get_admin_weekly_referral_competition() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_weekly_referral_competition() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_weekly_referral_payout(_request_id uuid,_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator permission required'; END IF;
 IF _status NOT IN ('processing','paid') THEN RAISE EXCEPTION 'Invalid payout status'; END IF;
 UPDATE public.weekly_referral_payout_requests SET status=_status,
   paid_at=CASE WHEN _status='paid' THEN now() ELSE paid_at END,
   paid_by=CASE WHEN _status='paid' THEN auth.uid() ELSE paid_by END
 WHERE id=_request_id AND payout_method='bank' AND status IN ('pending','processing');
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found or already completed'; END IF;
 RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_update_weekly_referral_payout(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_weekly_referral_payout(uuid,text) TO authenticated;
 AND account_holder_name IS NOT NULL))
);
ALTER TABLE public.weekly_referral_payout_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weekly_referral_payout_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.weekly_referral_payout_requests TO service_role;

CREATE OR REPLACE FUNCTION public.weekly_referral_competition_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_referrer uuid; v_local timestamp; v_week date;
BEGIN
  IF NEW.status <> 'successful' OR OLD.status IS NOT DISTINCT FROM 'successful' OR NEW.service <> 'data' THEN
    RETURN NEW;
  END IF;
  IF NOT COALESCE((SELECT enabled FROM public.weekly_referral_competition_settings WHERE id=true),false) THEN
    RETURN NEW;
  END IF;
  -- A referred customer qualifies only on their first-ever successful data purchase.
  IF EXISTS (
    SELECT 1 FROM public.vtu_purchase_attempts p
    WHERE p.user_id=NEW.user_id AND p.service='data' AND p.status='successful'
      AND p.reference<>NEW.reference
      AND (p.updated_at, p.reference) <= (NEW.updated_at, NEW.reference)
  ) THEN RETURN NEW; END IF;
  SELECT referred_by INTO v_referrer FROM public.profiles WHERE id=NEW.user_id;
  IF v_referrer IS NULL OR v_referrer=NEW.user_id THEN RETURN NEW; END IF;
  v_local := NEW.updated_at AT TIME ZONE 'Africa/Lagos';
  v_week := v_local::date - (extract(isodow FROM v_local)::int - 1);
  INSERT INTO public.weekly_referral_competition_entries(week_start,referrer_user_id,referred_user_id,purchase_reference,qualified_at)
  VALUES(v_week,v_referrer,NEW.user_id,NEW.reference,NEW.updated_at)
  ON CONFLICT(referred_user_id) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS weekly_referral_competition_capture ON public.vtu_purchase_attempts;
CREATE TRIGGER weekly_referral_competition_capture
AFTER UPDATE OF status ON public.vtu_purchase_attempts
FOR EACH ROW EXECUTE FUNCTION public.weekly_referral_competition_capture();

CREATE OR REPLACE FUNCTION public.get_weekly_referral_leaderboard()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_now timestamp := now() AT TIME ZONE 'Africa/Lagos'; v_week date; v_end timestamptz; v_rows jsonb;
BEGIN
  v_week := v_now::date - (extract(isodow FROM v_now)::int - 1);
  v_end := ((v_week + 7)::timestamp AT TIME ZONE 'Africa/Lagos');
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'rank',ranked.rank,'username',ranked.masked_username,'valid_referrals',ranked.referral_count,
    'first_reached_at',ranked.reached_at,
    'prize_kobo',CASE ranked.rank WHEN 1 THEN s.first_prize_kobo WHEN 2 THEN s.second_prize_kobo ELSE 0 END
  ) ORDER BY ranked.rank),'[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT row_number() OVER(ORDER BY counts.referral_count DESC,counts.reached_at ASC,counts.user_id ASC) AS rank,
      counts.referral_count,counts.reached_at,
      CASE WHEN length(p.username)<=4 THEN left(p.username,1)||'***'
        ELSE left(p.username,2)||repeat('*',greatest(2,length(p.username)-4))||right(p.username,2) END AS masked_username
    FROM (
      SELECT referrer_user_id AS user_id,count(*)::int AS referral_count,
        (array_agg(qualified_at ORDER BY qualified_at, id))[count(*)] AS reached_at
      FROM public.weekly_referral_competition_entries
      WHERE week_start=v_week GROUP BY referrer_user_id
    ) counts JOIN public.profiles p ON p.id=counts.user_id
  ) ranked CROSS JOIN public.weekly_referral_competition_settings s WHERE s.id=true;
  RETURN jsonb_build_object('week_start',v_week,'week_end',v_end,'server_now',now(),
    'enabled',(SELECT enabled FROM public.weekly_referral_competition_settings WHERE id=true),
    'prizes',jsonb_build_object('first', (SELECT first_prize_kobo FROM public.weekly_referral_competition_settings WHERE id=true),
      'second',(SELECT second_prize_kobo FROM public.weekly_referral_competition_settings WHERE id=true)),
    'leaderboard',v_rows);
END $$;
REVOKE EXECUTE ON FUNCTION public.get_weekly_referral_leaderboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_weekly_referral_leaderboard() TO authenticated;

CREATE OR REPLACE FUNCTION public.request_weekly_referral_payout(_method text,_bank_name text DEFAULT NULL,_account_number text DEFAULT NULL,_account_holder_name text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user uuid:=auth.uid(); v_now timestamp:=now() AT TIME ZONE 'Africa/Lagos'; v_week date; v_end timestamptz; v_place integer; v_amount bigint; v_id uuid; v_admin record;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _method NOT IN ('wallet','bank') THEN RAISE EXCEPTION 'Choose wallet or bank payout'; END IF;
  -- Payout requests during this week are for the most recently completed week.
  v_week:=(v_now::date-(extract(isodow FROM v_now)::int-1))-7;
  v_end:=((v_week+7)::timestamp AT TIME ZONE 'Africa/Lagos');
  SELECT id INTO v_id FROM public.weekly_referral_payout_requests
    WHERE week_start=v_week AND user_id=v_user;
  IF FOUND THEN RETURN v_id; END IF;
  WITH counts AS (
    SELECT referrer_user_id,count(*)::int AS referral_count,
      (array_agg(qualified_at ORDER BY qualified_at,id))[count(*)] AS reached_at
    FROM public.weekly_referral_competition_entries WHERE week_start=v_week GROUP BY referrer_user_id
  ), ranked AS (
    SELECT referrer_user_id,row_number() OVER(ORDER BY referral_count DESC,reached_at ASC,referrer_user_id ASC)::int AS place
    FROM counts
  ) SELECT r.place,CASE r.place WHEN 1 THEN s.first_prize_kobo ELSE s.second_prize_kobo END
    INTO v_place,v_amount FROM ranked r CROSS JOIN public.weekly_referral_competition_settings s
    WHERE r.referrer_user_id=v_user AND r.place<=2 AND s.id=true;
  IF v_place IS NULL THEN RAISE EXCEPTION 'Only the top two winners can request a prize'; END IF;
  IF _method='bank' AND (coalesce(trim(_bank_name),'')='' OR _account_number !~ '^[0-9]{10}$' OR coalesce(trim(_account_holder_name),'')='') THEN
    RAISE EXCEPTION 'Enter bank name, a valid 10-digit account number and account holder name';
  END IF;
  IF _method='wallet' THEN
    PERFORM public.wallet_post(v_user,'reward',v_amount,'WRC-'||v_week||'-'||v_user,'Weekly Referral Competition prize');
    INSERT INTO public.weekly_referral_payout_requests(week_start,user_id,place,amount_kobo,payout_method,status,paid_at)
    VALUES(v_week,v_user,v_place,v_amount,'wallet','paid',now()) RETURNING id INTO v_id;
  ELSE
    INSERT INTO public.weekly_referral_payout_requests(week_start,user_id,place,amount_kobo,payout_method,bank_name,account_number,account_holder_name)
    VALUES(v_week,v_user,v_place,v_amount,'bank',trim(_bank_name),_account_number,trim(_account_holder_name)) RETURNING id INTO v_id;
    FOR v_admin IN SELECT user_id FROM public.user_roles WHERE role='admin' LOOP
      INSERT INTO public.user_notifications(user_id,notification_type,title,message,source_key,action_path)
      VALUES(v_admin.user_id,'system','Weekly competition bank payout requested',
        'A competition winner submitted a bank payout request. Review it in Admin → Weekly Referral Competition.',
        'weekly-referral-payout:'||v_id,'/admin/weekly-referral-competition')
      ON CONFLICT(user_id,notification_type,source_key) DO NOTHING;
    END LOOP;
  END IF;
  RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.request_weekly_referral_payout(text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_weekly_referral_payout(text,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_weekly_referral_competition()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_result jsonb;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator permission required'; END IF;
 SELECT jsonb_build_object(
  'settings',(SELECT to_jsonb(s) FROM public.weekly_referral_competition_settings s WHERE id=true),
  'payouts',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'week_start',r.week_start,'user_id',r.user_id,'username',p.username,'full_name',p.full_name,'place',r.place,'amount_kobo',r.amount_kobo,'payout_method',r.payout_method,'bank_name',r.bank_name,'account_number',r.account_number,'account_holder_name',r.account_holder_name,'status',r.status,'requested_at',r.requested_at) ORDER BY r.requested_at DESC) FROM public.weekly_referral_payout_requests r JOIN public.profiles p ON p.id=r.user_id),'[]'::jsonb)
 ) INTO v_result;
 RETURN v_result;
END $$;
REVOKE EXECUTE ON FUNCTION public.get_admin_weekly_referral_competition() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_weekly_referral_competition() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_weekly_referral_payout(_request_id uuid,_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator permission required'; END IF;
 IF _status NOT IN ('processing','paid') THEN RAISE EXCEPTION 'Invalid payout status'; END IF;
 UPDATE public.weekly_referral_payout_requests SET status=_status,
   paid_at=CASE WHEN _status='paid' THEN now() ELSE paid_at END,
   paid_by=CASE WHEN _status='paid' THEN auth.uid() ELSE paid_by END
 WHERE id=_request_id AND payout_method='bank' AND status IN ('pending','processing');
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found or already completed'; END IF;
 RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_update_weekly_referral_payout(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_weekly_referral_payout(uuid,text) TO authenticated;
 OR coalesce(trim(_account_holder_name),'')='') THEN
    RAISE EXCEPTION 'Enter bank name, a valid 10-digit account number and account holder name';
  END IF;
  IF _method='wallet' THEN
    PERFORM public.wallet_post(v_user,'reward',v_amount,'WRC-'||v_week||'-'||v_user,'Weekly Referral Competition prize');
    INSERT INTO public.weekly_referral_payout_requests(week_start,user_id,place,amount_kobo,payout_method,status,paid_at)
    VALUES(v_week,v_user,v_place,v_amount,'wallet','paid',now()) RETURNING id INTO v_id;
  ELSE
    INSERT INTO public.weekly_referral_payout_requests(week_start,user_id,place,amount_kobo,payout_method,bank_name,account_number,account_holder_name)
    VALUES(v_week,v_user,v_place,v_amount,'bank',trim(_bank_name),_account_number,trim(_account_holder_name)) RETURNING id INTO v_id;
    FOR v_admin IN SELECT user_id FROM public.user_roles WHERE role='admin' LOOP
      INSERT INTO public.user_notifications(user_id,notification_type,title,message,source_key,action_path)
      VALUES(v_admin.user_id,'system','Weekly competition bank payout requested',
        'A competition winner submitted a bank payout request. Review it in Admin → Weekly Referral Competition.',
        'weekly-referral-payout:'||v_id,'/admin/weekly-referral-competition')
      ON CONFLICT(user_id,notification_type,source_key) DO NOTHING;
    END LOOP;
  END IF;
  RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.request_weekly_referral_payout(text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_weekly_referral_payout(text,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_weekly_referral_competition()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_result jsonb;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator permission required'; END IF;
 SELECT jsonb_build_object(
  'settings',(SELECT to_jsonb(s) FROM public.weekly_referral_competition_settings s WHERE id=true),
  'payouts',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'week_start',r.week_start,'user_id',r.user_id,'username',p.username,'full_name',p.full_name,'place',r.place,'amount_kobo',r.amount_kobo,'payout_method',r.payout_method,'bank_name',r.bank_name,'account_number',r.account_number,'account_holder_name',r.account_holder_name,'status',r.status,'requested_at',r.requested_at) ORDER BY r.requested_at DESC) FROM public.weekly_referral_payout_requests r JOIN public.profiles p ON p.id=r.user_id),'[]'::jsonb)
 ) INTO v_result;
 RETURN v_result;
END $$;
REVOKE EXECUTE ON FUNCTION public.get_admin_weekly_referral_competition() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_weekly_referral_competition() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_weekly_referral_payout(_request_id uuid,_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator permission required'; END IF;
 IF _status NOT IN ('processing','paid') THEN RAISE EXCEPTION 'Invalid payout status'; END IF;
 UPDATE public.weekly_referral_payout_requests SET status=_status,
   paid_at=CASE WHEN _status='paid' THEN now() ELSE paid_at END,
   paid_by=CASE WHEN _status='paid' THEN auth.uid() ELSE paid_by END
 WHERE id=_request_id AND payout_method='bank' AND status IN ('pending','processing');
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found or already completed'; END IF;
 RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_update_weekly_referral_payout(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_weekly_referral_payout(uuid,text) TO authenticated;
 AND account_holder_name IS NOT NULL))
);
ALTER TABLE public.weekly_referral_payout_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weekly_referral_payout_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.weekly_referral_payout_requests TO service_role;

CREATE OR REPLACE FUNCTION public.weekly_referral_competition_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_referrer uuid; v_local timestamp; v_week date;
BEGIN
  IF NEW.status <> 'successful' OR OLD.status IS NOT DISTINCT FROM 'successful' OR NEW.service <> 'data' THEN
    RETURN NEW;
  END IF;
  IF NOT COALESCE((SELECT enabled FROM public.weekly_referral_competition_settings WHERE id=true),false) THEN
    RETURN NEW;
  END IF;
  -- A referred customer qualifies only on their first-ever successful data purchase.
  IF EXISTS (
    SELECT 1 FROM public.vtu_purchase_attempts p
    WHERE p.user_id=NEW.user_id AND p.service='data' AND p.status='successful'
      AND p.reference<>NEW.reference
      AND (p.updated_at, p.reference) <= (NEW.updated_at, NEW.reference)
  ) THEN RETURN NEW; END IF;
  SELECT referred_by INTO v_referrer FROM public.profiles WHERE id=NEW.user_id;
  IF v_referrer IS NULL OR v_referrer=NEW.user_id THEN RETURN NEW; END IF;
  v_local := NEW.updated_at AT TIME ZONE 'Africa/Lagos';
  v_week := v_local::date - (extract(isodow FROM v_local)::int - 1);
  INSERT INTO public.weekly_referral_competition_entries(week_start,referrer_user_id,referred_user_id,purchase_reference,qualified_at)
  VALUES(v_week,v_referrer,NEW.user_id,NEW.reference,NEW.updated_at)
  ON CONFLICT(referred_user_id) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS weekly_referral_competition_capture ON public.vtu_purchase_attempts;
CREATE TRIGGER weekly_referral_competition_capture
AFTER UPDATE OF status ON public.vtu_purchase_attempts
FOR EACH ROW EXECUTE FUNCTION public.weekly_referral_competition_capture();

CREATE OR REPLACE FUNCTION public.get_weekly_referral_leaderboard()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE v_now timestamp := now() AT TIME ZONE 'Africa/Lagos'; v_week date; v_end timestamptz; v_rows jsonb;
BEGIN
  v_week := v_now::date - (extract(isodow FROM v_now)::int - 1);
  v_end := ((v_week + 7)::timestamp AT TIME ZONE 'Africa/Lagos');
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'rank',ranked.rank,'username',ranked.masked_username,'valid_referrals',ranked.referral_count,
    'first_reached_at',ranked.reached_at,
    'prize_kobo',CASE ranked.rank WHEN 1 THEN s.first_prize_kobo WHEN 2 THEN s.second_prize_kobo ELSE 0 END
  ) ORDER BY ranked.rank),'[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT row_number() OVER(ORDER BY counts.referral_count DESC,counts.reached_at ASC,counts.user_id ASC) AS rank,
      counts.referral_count,counts.reached_at,
      CASE WHEN length(p.username)<=4 THEN left(p.username,1)||'***'
        ELSE left(p.username,2)||repeat('*',greatest(2,length(p.username)-4))||right(p.username,2) END AS masked_username
    FROM (
      SELECT referrer_user_id AS user_id,count(*)::int AS referral_count,
        (array_agg(qualified_at ORDER BY qualified_at, id))[count(*)] AS reached_at
      FROM public.weekly_referral_competition_entries
      WHERE week_start=v_week GROUP BY referrer_user_id
    ) counts JOIN public.profiles p ON p.id=counts.user_id
  ) ranked CROSS JOIN public.weekly_referral_competition_settings s WHERE s.id=true;
  RETURN jsonb_build_object('week_start',v_week,'week_end',v_end,'server_now',now(),
    'enabled',(SELECT enabled FROM public.weekly_referral_competition_settings WHERE id=true),
    'prizes',jsonb_build_object('first', (SELECT first_prize_kobo FROM public.weekly_referral_competition_settings WHERE id=true),
      'second',(SELECT second_prize_kobo FROM public.weekly_referral_competition_settings WHERE id=true)),
    'leaderboard',v_rows);
END $$;
REVOKE EXECUTE ON FUNCTION public.get_weekly_referral_leaderboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_weekly_referral_leaderboard() TO authenticated;

CREATE OR REPLACE FUNCTION public.request_weekly_referral_payout(_method text,_bank_name text DEFAULT NULL,_account_number text DEFAULT NULL,_account_holder_name text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user uuid:=auth.uid(); v_now timestamp:=now() AT TIME ZONE 'Africa/Lagos'; v_week date; v_end timestamptz; v_place integer; v_amount bigint; v_id uuid; v_admin record;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _method NOT IN ('wallet','bank') THEN RAISE EXCEPTION 'Choose wallet or bank payout'; END IF;
  -- Payout requests during this week are for the most recently completed week.
  v_week:=(v_now::date-(extract(isodow FROM v_now)::int-1))-7;
  v_end:=((v_week+7)::timestamp AT TIME ZONE 'Africa/Lagos');
  SELECT id INTO v_id FROM public.weekly_referral_payout_requests
    WHERE week_start=v_week AND user_id=v_user;
  IF FOUND THEN RETURN v_id; END IF;
  WITH counts AS (
    SELECT referrer_user_id,count(*)::int AS referral_count,
      (array_agg(qualified_at ORDER BY qualified_at,id))[count(*)] AS reached_at
    FROM public.weekly_referral_competition_entries WHERE week_start=v_week GROUP BY referrer_user_id
  ), ranked AS (
    SELECT referrer_user_id,row_number() OVER(ORDER BY referral_count DESC,reached_at ASC,referrer_user_id ASC)::int AS place
    FROM counts
  ) SELECT r.place,CASE r.place WHEN 1 THEN s.first_prize_kobo ELSE s.second_prize_kobo END
    INTO v_place,v_amount FROM ranked r CROSS JOIN public.weekly_referral_competition_settings s
    WHERE r.referrer_user_id=v_user AND r.place<=2 AND s.id=true;
  IF v_place IS NULL THEN RAISE EXCEPTION 'Only the top two winners can request a prize'; END IF;
  IF _method='bank' AND (coalesce(trim(_bank_name),'')='' OR _account_number !~ '^[0-9]{10}$' OR coalesce(trim(_account_holder_name),'')='') THEN
    RAISE EXCEPTION 'Enter bank name, a valid 10-digit account number and account holder name';
  END IF;
  IF _method='wallet' THEN
    PERFORM public.wallet_post(v_user,'reward',v_amount,'WRC-'||v_week||'-'||v_user,'Weekly Referral Competition prize');
    INSERT INTO public.weekly_referral_payout_requests(week_start,user_id,place,amount_kobo,payout_method,status,paid_at)
    VALUES(v_week,v_user,v_place,v_amount,'wallet','paid',now()) RETURNING id INTO v_id;
  ELSE
    INSERT INTO public.weekly_referral_payout_requests(week_start,user_id,place,amount_kobo,payout_method,bank_name,account_number,account_holder_name)
    VALUES(v_week,v_user,v_place,v_amount,'bank',trim(_bank_name),_account_number,trim(_account_holder_name)) RETURNING id INTO v_id;
    FOR v_admin IN SELECT user_id FROM public.user_roles WHERE role='admin' LOOP
      INSERT INTO public.user_notifications(user_id,notification_type,title,message,source_key,action_path)
      VALUES(v_admin.user_id,'system','Weekly competition bank payout requested',
        'A competition winner submitted a bank payout request. Review it in Admin → Weekly Referral Competition.',
        'weekly-referral-payout:'||v_id,'/admin/weekly-referral-competition')
      ON CONFLICT(user_id,notification_type,source_key) DO NOTHING;
    END LOOP;
  END IF;
  RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.request_weekly_referral_payout(text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_weekly_referral_payout(text,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_weekly_referral_competition()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_result jsonb;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator permission required'; END IF;
 SELECT jsonb_build_object(
  'settings',(SELECT to_jsonb(s) FROM public.weekly_referral_competition_settings s WHERE id=true),
  'payouts',coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'week_start',r.week_start,'user_id',r.user_id,'username',p.username,'full_name',p.full_name,'place',r.place,'amount_kobo',r.amount_kobo,'payout_method',r.payout_method,'bank_name',r.bank_name,'account_number',r.account_number,'account_holder_name',r.account_holder_name,'status',r.status,'requested_at',r.requested_at) ORDER BY r.requested_at DESC) FROM public.weekly_referral_payout_requests r JOIN public.profiles p ON p.id=r.user_id),'[]'::jsonb)
 ) INTO v_result;
 RETURN v_result;
END $$;
REVOKE EXECUTE ON FUNCTION public.get_admin_weekly_referral_competition() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_weekly_referral_competition() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_weekly_referral_payout(_request_id uuid,_status text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator permission required'; END IF;
 IF _status NOT IN ('processing','paid') THEN RAISE EXCEPTION 'Invalid payout status'; END IF;
 UPDATE public.weekly_referral_payout_requests SET status=_status,
   paid_at=CASE WHEN _status='paid' THEN now() ELSE paid_at END,
   paid_by=CASE WHEN _status='paid' THEN auth.uid() ELSE paid_by END
 WHERE id=_request_id AND payout_method='bank' AND status IN ('pending','processing');
 IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found or already completed'; END IF;
 RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION public.admin_update_weekly_referral_payout(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_weekly_referral_payout(uuid,text) TO authenticated;
