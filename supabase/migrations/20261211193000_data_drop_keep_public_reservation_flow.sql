-- Keep the existing anonymous-before-sign-in Data Drop reservation path.
-- This is a cleanup/failsafe: it is safe whether the optional audit migration
-- was previously applied or not.
DROP FUNCTION IF EXISTS public.data_drop_admin_reservation_activity(integer);
DROP FUNCTION IF EXISTS public.data_drop_reserve_audited(text, text);
DROP TABLE IF EXISTS public.data_drop_reservation_audit;

-- Public visitors must continue to reserve slots before registration/login.
REVOKE ALL ON FUNCTION public.data_drop_reserve(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.data_drop_reserve(text) TO anon, authenticated;
