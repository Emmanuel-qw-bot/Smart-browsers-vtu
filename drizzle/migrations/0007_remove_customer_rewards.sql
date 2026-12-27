-- Remove the obsolete email-verification welcome bonus programme.
-- Wallets and all historical wallet_transactions remain untouched.
DROP TRIGGER IF EXISTS profiles_welcome_bonus ON public.profiles;
DROP FUNCTION IF EXISTS public.grant_welcome_bonus();
DROP FUNCTION IF EXISTS public.stamp_bonus_settings();
DROP TABLE IF EXISTS public.welcome_bonus_settings;
