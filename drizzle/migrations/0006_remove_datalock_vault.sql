-- Remove retired DataLock Vault objects from the Drizzle-managed database.
-- Safe to run after the Supabase cleanup migration as every drop is guarded.

DROP FUNCTION IF EXISTS public.get_customer_datalock_settings();
DROP TABLE IF EXISTS public.datalock_vault_settings;

ALTER TABLE IF EXISTS public.profiles
  DROP COLUMN IF EXISTS datalock_premium_activated_at,
  DROP COLUMN IF EXISTS account_tier;

ALTER TABLE IF EXISTS public.feature_availability_settings
  DROP COLUMN IF EXISTS datalock_enabled,
  DROP COLUMN IF EXISTS datalock_countdown_until,
  DROP COLUMN IF EXISTS datalock_disabled_message;
