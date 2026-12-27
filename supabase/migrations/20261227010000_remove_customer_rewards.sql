-- Retire all customer reward programmes and Social Data Wallet.
-- This removes only reward/referral campaign objects. Customer wallets,
-- wallet balances, wallet_transactions, VTU purchases, Data Drop and Mini Shop
-- are intentionally preserved. Historical wallet ledger entries remain intact.

BEGIN;

-- Keep signup operational, but stop requiring or assigning referral invitation codes.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $signup_fn$
DECLARE
  meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  v_name text := trim(COALESCE(meta->>'full_name', ''));
  v_username text := lower(trim(COALESCE(meta->>'username', '')));
  v_phone text := trim(COALESCE(meta->>'phone', ''));
  v_source text := lower(COALESCE(meta->>'registration_source', 'other'));
  v_other text := nullif(left(trim(COALESCE(meta->>'registration_source_other', '')), 100), '');
BEGIN
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'Please enter your full name';
  END IF;
  IF v_username !~ '^[a-zA-Z0-9_]{3,20}$' THEN
    RAISE EXCEPTION 'Username must be 3-20 letters, numbers or underscores';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(username)=lower(v_username)) THEN
    RAISE EXCEPTION 'USERNAME_TAKEN';
  END IF;
  IF v_phone !~ '^\+234[789][01][0-9]{8}$' THEN
    RAISE EXCEPTION 'Please enter a valid Nigerian phone number';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE phone=v_phone) THEN
    RAISE EXCEPTION 'PHONE_TAKEN';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(email)=lower(NEW.email)) THEN
    RAISE EXCEPTION 'EMAIL_TAKEN';
  END IF;
  IF v_source NOT IN ('friends','whatsapp','facebook','instagram','tiktok','google_search','other') THEN
    v_source := 'other';
  END IF;

  INSERT INTO public.profiles(
    id,full_name,username,email,phone,registration_source,
    registration_source_other,email_verified
  )
  VALUES(
    NEW.id,v_name,v_username,lower(NEW.email),v_phone,v_source::public.registration_source,
    v_other,NEW.email_confirmed_at IS NOT NULL
  );
  INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id,'customer');
  RETURN NEW;
END
$signup_fn$;

-- Remove triggers and helper functions belonging only to reward programmes.
DROP TRIGGER IF EXISTS profiles_welcome_bonus ON public.profiles;
DROP TRIGGER IF EXISTS purchase_milestone_notify ON public.wallet_transactions;
DO $do$
BEGIN
  IF to_regclass('public.welcome_bonus_settings') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS welcome_bonus_settings_stamp ON public.welcome_bonus_settings';
  END IF;
  IF to_regclass('public.weekend_giveaway_settings') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS weekend_rush_open_notify ON public.weekend_giveaway_settings';
    EXECUTE 'DROP TRIGGER IF EXISTS weekend_giveaway_settings_touch ON public.weekend_giveaway_settings';
    EXECUTE 'DROP TRIGGER IF EXISTS weekend_rush_settings_eligibility_refresh ON public.weekend_giveaway_settings';
  END IF;
  IF to_regclass('public.vtu_purchase_attempts') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS weekend_rush_vtu_eligibility_refresh ON public.vtu_purchase_attempts';
  END IF;
END $do$;

DROP FUNCTION IF EXISTS public.grant_welcome_bonus();
DROP FUNCTION IF EXISTS public.stamp_bonus_settings();
DROP FUNCTION IF EXISTS public.notify_purchase_milestone();
DROP FUNCTION IF EXISTS public.notify_weekend_rush_open();
DROP FUNCTION IF EXISTS public.touch_weekend_giveaway_updated_at();

DROP FUNCTION IF EXISTS public.admin_verify_referral_deposit(uuid,text);
DROP FUNCTION IF EXISTS public.invite_code_referrer_label(text);
DROP FUNCTION IF EXISTS public.get_my_referral_dashboard();
DROP FUNCTION IF EXISTS public.retry_referral_reward_claim(uuid);
DROP FUNCTION IF EXISTS public.admin_resolve_referral_reward_claim(uuid,text,text);
DROP FUNCTION IF EXISTS public.reserve_referral_reward_claim(text,text,uuid);
DROP FUNCTION IF EXISTS public.generate_invite_code();
DROP FUNCTION IF EXISTS public.invite_code_is_valid(text);

DROP FUNCTION IF EXISTS public.weekend_rush_claim_slot();
DROP FUNCTION IF EXISTS public.weekend_rush_save_recipient(text,text);
DROP FUNCTION IF EXISTS public.weekend_rush_campaign_key(timestamptz);
DROP FUNCTION IF EXISTS public.weekend_rush_refresh_eligibility(text);
DROP FUNCTION IF EXISTS public.weekend_rush_refresh_after_vtu();
DROP FUNCTION IF EXISTS public.weekend_rush_refresh_when_settings_change();
DROP FUNCTION IF EXISTS public.get_weekend_rush_slot_statuses(text);

DROP FUNCTION IF EXISTS public.welcome_airtime_reserve_slot(text,text);
DROP FUNCTION IF EXISTS public.welcome_airtime_finalize_claim(uuid,text,text,text,text);

-- Remove referral programme data and settings.
DROP TABLE IF EXISTS public.referral_reward_claim_qualifications;
DROP TABLE IF EXISTS public.referral_reward_claims;
DROP TABLE IF EXISTS public.referral_qualifications;
DROP TABLE IF EXISTS public.referral_audit;
DROP TABLE IF EXISTS public.referral_reward_settings;

-- Remove Weekend Rush / giveaway programme data and settings.
DROP TABLE IF EXISTS public.weekend_giveaway_claim_details;
DROP TABLE IF EXISTS public.weekend_giveaway_eligibility;
DROP TABLE IF EXISTS public.weekend_giveaway_slots;
DROP TABLE IF EXISTS public.weekend_giveaway_applications;
DROP TABLE IF EXISTS public.weekend_giveaway_settings;

-- Remove welcome airtime campaign and welcome bonus settings.
DROP TABLE IF EXISTS public.welcome_airtime_claims;
DROP TABLE IF EXISTS public.welcome_airtime_campaigns;
DROP TABLE IF EXISTS public.welcome_bonus_settings;

-- Invitation codes existed only to support the retired referral programme.
ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS referred_by,
  DROP COLUMN IF EXISTS invite_code;

-- Clear only reward-specific in-app notifications; keep all other notifications.
DELETE FROM public.user_notifications
WHERE notification_type IN ('reward_ready','weekend_rush');

COMMIT;
