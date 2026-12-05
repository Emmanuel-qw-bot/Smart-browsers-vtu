-- Store safe provider error details for OPay dynamic-account requests.
-- Raw BVN/NIN values must never be stored in this column.
ALTER TABLE public.paymentpoint_dynamic_accounts
  ADD COLUMN IF NOT EXISTS last_error text;

-- Earlier versions marked every API response containing an errors array as "failed".
-- Some PaymentPoint responses create the customer but fail the bank-account step.
-- Preserve an audit note for every older failed request without an account number.
UPDATE public.paymentpoint_dynamic_accounts
SET last_error = COALESCE(
      last_error,
      'Earlier provider request was marked failed without preserving its response. Confirm with PaymentPoint whether a customer record or OPay account was created before treating this attempt as resolved.'
    ),
    updated_at = now()
WHERE status = 'failed'
  AND account_number IS NULL;

-- Only quarantine the newest failed request for each customer, and only where the
-- customer has no other open request. This preserves the one-open-request unique index.
WITH ranked_failed AS (
  SELECT d.id,
         row_number() OVER (
           PARTITION BY d.user_id
           ORDER BY d.created_at DESC, d.id DESC
         ) AS request_rank
  FROM public.paymentpoint_dynamic_accounts AS d
  WHERE d.status = 'failed'
    AND d.account_number IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.paymentpoint_dynamic_accounts AS active
      WHERE active.user_id = d.user_id
        AND active.status IN ('creating', 'issued', 'review_required')
    )
)
UPDATE public.paymentpoint_dynamic_accounts AS d
SET status = 'review_required',
    updated_at = now()
FROM ranked_failed AS ranked
WHERE d.id = ranked.id
  AND ranked.request_rank = 1;
