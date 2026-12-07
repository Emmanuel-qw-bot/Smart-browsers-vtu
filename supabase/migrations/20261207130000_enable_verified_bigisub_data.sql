-- Enable Bigisub data purchases only when the provider has verified credentials
-- and at least one active, correctly mapped data plan. The update is intentionally
-- conditional: incomplete or unverified configurations remain disabled.
UPDATE public.vtu_providers p
SET enabled = true,
    data_enabled = true
WHERE p.adapter = 'bigisub'
  AND p.connection_status = 'authenticated'
  AND p.api_token_encrypted IS NOT NULL
  AND p.transaction_pin_encrypted IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM public.vtu_products x
    WHERE x.provider_id = p.id
      AND x.service = 'data'
      AND x.active = true
      AND x.archived = false
      AND x.data_plan_id IS NOT NULL
      AND x.data_plan_id > 0
      AND x.selling_price_kobo IS NOT NULL
      AND x.selling_price_kobo > 0
      AND (
        (upper(regexp_replace(trim(x.network_name), '[[:space:]]+', '', 'g')) = 'MTN' AND x.network_id = 1)
        OR (upper(regexp_replace(trim(x.network_name), '[[:space:]]+', '', 'g')) = 'GLO' AND x.network_id = 2)
        OR (upper(regexp_replace(trim(x.network_name), '[[:space:]]+', '', 'g')) = 'AIRTEL' AND x.network_id = 3)
        OR (upper(regexp_replace(trim(x.network_name), '[[:space:]]+', '', 'g')) IN ('9MOBILE', '9MOB', 'ETISALAT') AND x.network_id = 4)
      )
  );
