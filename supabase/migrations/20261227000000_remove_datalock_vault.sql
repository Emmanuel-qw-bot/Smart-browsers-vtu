-- Completely remove the retired DataLock Vault feature.
-- This is additive to migration history: it removes only DataLock-specific schema
-- and leaves wallets, transactions, Data Drop, Mini Shop and other services intact.

BEGIN;

DROP FUNCTION IF EXISTS public.get_customer_datalock_settings();

DROP TABLE IF EXISTS public.datalock_vault_settings;

ALTER TABLE IF EXISTS public.profiles
  DROP COLUMN IF EXISTS datalock_premium_activated_at,
  DROP COLUMN IF EXISTS account_tier;

ALTER TABLE IF EXISTS public.feature_availability_settings
  DROP COLUMN IF EXISTS datalock_enabled,
  DROP COLUMN IF EXISTS datalock_countdown_until,
  DROP COLUMN IF EXISTS datalock_disabled_message;

COMMIT;
