-- Store safe provider error details for OPay dynamic-account requests.
-- Raw BVN/NIN values must never be stored in this column.
ALTER TABLE public.paymentpoint_dynamic_accounts
  ADD COLUMN IF NOT EXISTS last_error text;
