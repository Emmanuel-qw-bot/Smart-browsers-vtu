-- Backfill exact plan sizes from recognizable customer-facing labels.
-- This preserves Data Drop matching without asking admins to convert GB to MB.
UPDATE public.vtu_products
SET data_size_mb = CASE
  WHEN upper((regexp_match(plan_name, '([0-9]+([.][0-9]+)?)\s*(GB|MB)', 'i'))[3]) = 'GB'
    THEN round(((regexp_match(plan_name, '([0-9]+([.][0-9]+)?)\s*(GB|MB)', 'i'))[1])::numeric * 1024)::integer
  ELSE round(((regexp_match(plan_name, '([0-9]+([.][0-9]+)?)\s*(GB|MB)', 'i'))[1])::numeric)::integer
END
WHERE service = 'data'
  AND data_size_mb IS NULL
  AND regexp_match(plan_name, '([0-9]+([.][0-9]+)?)\s*(GB|MB)', 'i') IS NOT NULL
  AND round(((regexp_match(plan_name, '([0-9]+([.][0-9]+)?)\s*(GB|MB)', 'i'))[1])::numeric
    * CASE WHEN upper((regexp_match(plan_name, '([0-9]+([.][0-9]+)?)\s*(GB|MB)', 'i'))[3]) = 'GB' THEN 1024 ELSE 1 END)
    BETWEEN 1 AND 1000000;
