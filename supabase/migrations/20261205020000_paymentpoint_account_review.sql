-- Store safe provider error details for OPay dynamic-account requests.
-- Raw BVN/NIN values must never be stored in this column.
ALTER TABLE public.paymentpoint_dynamic_accounts
  ADD COLUMN IF NOT EXISTS last_error text;

-- Earlier versions marked every API response containing an errors array as "failed".
-- Some PaymentPoint responses create the customer but fail the bank-account step.
-- Quarantine prior failed requests without an account number so customers cannot
-- accidentally create duplicate provider customer records before reconciliation.
UPDATE public.paymentpoint_dynamic_accounts
SET status = 'review_required',
    last_error = COALESCE(
      last_error,
      'Earlier provider request was marked failed without preserving its response. Confirm with PaymentPoint whether a customer record or OPay account was created before releasing this request.'
    ),
    updated_at = now()
WHERE status = 'failed'
  AND account_number IS NULL;
