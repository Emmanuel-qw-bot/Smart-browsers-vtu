-- Preserve previous and new customer identity details whenever editable profile
-- fields change. This is append-only for authenticated users; admins can read it.
CREATE TABLE IF NOT EXISTS public.profile_change_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_user_id uuid NOT NULL,
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_fields text[] NOT NULL,
  old_values jsonb NOT NULL,
  new_values jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS profile_change_history_user_changed_idx
  ON public.profile_change_history (profile_user_id, changed_at DESC);

ALTER TABLE public.profile_change_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_change_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.profile_change_history TO authenticated;
GRANT ALL ON public.profile_change_history TO service_role;

DROP POLICY IF EXISTS "Admins read customer profile history" ON public.profile_change_history;
CREATE POLICY "Admins read customer profile history"
  ON public.profile_change_history
  FOR SELECT TO authenticated
  USING (public.has_role((select auth.uid()), 'admin'));

CREATE OR REPLACE FUNCTION public.capture_profile_change_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := '{}'::jsonb;
  v_fields text[] := ARRAY[]::text[];
BEGIN
  IF OLD.full_name IS DISTINCT FROM NEW.full_name THEN
    v_fields := array_append(v_fields, 'full_name');
    v_old := v_old || jsonb_build_object('full_name', OLD.full_name);
    v_new := v_new || jsonb_build_object('full_name', NEW.full_name);
  END IF;
  IF OLD.username IS DISTINCT FROM NEW.username THEN
    v_fields := array_append(v_fields, 'username');
    v_old := v_old || jsonb_build_object('username', OLD.username);
    v_new := v_new || jsonb_build_object('username', NEW.username);
  END IF;
  IF OLD.phone IS DISTINCT FROM NEW.phone THEN
    v_fields := array_append(v_fields, 'phone');
    v_old := v_old || jsonb_build_object('phone', OLD.phone);
    v_new := v_new || jsonb_build_object('phone', NEW.phone);
  END IF;

  IF cardinality(v_fields) > 0 THEN
    INSERT INTO public.profile_change_history
      (profile_user_id, changed_by, changed_fields, old_values, new_values)
    VALUES
      (NEW.id, auth.uid(), v_fields, v_old, v_new);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_capture_change_history ON public.profiles;
CREATE TRIGGER profiles_capture_change_history
  AFTER UPDATE OF full_name, username, phone ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.capture_profile_change_history();
