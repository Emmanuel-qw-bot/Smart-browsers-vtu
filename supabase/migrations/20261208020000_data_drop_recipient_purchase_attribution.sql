-- Attribute prepaid Data Drop deliveries to recipients without changing
-- the creator's financial ownership used by settlement/refund verification.
ALTER TABLE public.vtu_purchase_attempts
  ADD COLUMN IF NOT EXISTS recipient_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS vtu_purchase_attempts_recipient_user_idx
  ON public.vtu_purchase_attempts(recipient_user_id, created_at DESC)
  WHERE recipient_user_id IS NOT NULL;
