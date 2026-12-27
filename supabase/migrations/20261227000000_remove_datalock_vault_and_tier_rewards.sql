-- Remove only the retired DataLock Vault and purchase-tier Rewards feature.
-- Referrals, Weekend Rush, Data Drop, wallet balances and wallet history stay intact.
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

-- Stop creating notifications for the removed purchase-count badge programme.
DROP TRIGGER IF EXISTS purchase_milestone_notify ON public.wallet_transactions;
DROP FUNCTION IF EXISTS public.notify_purchase_milestone();
DELETE FROM public.user_notifications WHERE notification_type = 'reward_ready';

COMMIT;
