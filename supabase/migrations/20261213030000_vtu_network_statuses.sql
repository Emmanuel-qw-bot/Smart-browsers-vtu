CREATE TABLE IF NOT EXISTS public.vtu_network_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  network_name text UNIQUE NOT NULL,
  status_level text NOT NULL CHECK (status_level IN ('strong', 'moderate', 'congested')),
  percentage int NOT NULL CHECK (percentage >= 0 AND percentage <= 100),
  title text NOT NULL,
  message text NOT NULL,
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE public.vtu_network_statuses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view network status" ON public.vtu_network_statuses;
CREATE POLICY "Public can view network status" ON public.vtu_network_statuses
  FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Admins can update network status" ON public.vtu_network_statuses;
CREATE POLICY "Admins can update network status" ON public.vtu_network_statuses
  FOR ALL TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')))
  WITH CHECK ((SELECT public.has_role(auth.uid(), 'admin')));

GRANT SELECT ON public.vtu_network_statuses TO anon, authenticated;
GRANT ALL ON public.vtu_network_statuses TO service_role;

INSERT INTO public.vtu_network_statuses (network_name, status_level, percentage, title, message)
VALUES
  ('MTN', 'strong', 100, 'Strong Network', 'Network is stable. You can proceed with your purchase.'),
  ('Airtel', 'strong', 99, 'Strong Network', 'Network is stable. You can proceed with your purchase.'),
  ('Glo', 'strong', 98, 'Strong Network', 'Network is stable. You can proceed with your purchase.'),
  ('9mobile', 'strong', 95, 'Good Network', 'Network is stable. You can proceed with your purchase.')
ON CONFLICT (network_name) DO UPDATE
SET percentage = EXCLUDED.percentage,
    title = EXCLUDED.title,
    message = EXCLUDED.message;
