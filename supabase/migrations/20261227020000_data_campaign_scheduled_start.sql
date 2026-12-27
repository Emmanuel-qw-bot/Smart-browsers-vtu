-- Add scheduled start times to Data Flash Sale campaigns.
ALTER TABLE public.data_campaigns
  ADD COLUMN IF NOT EXISTS starts_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS data_campaigns_schedule_idx
  ON public.data_campaigns(is_active, starts_at, ends_at);

-- The purchase RPC remains the single purchase entry point. This trigger
-- prevents a client from buying before the scheduled start or after expiry.
CREATE OR REPLACE FUNCTION public.guard_data_campaign_purchase_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_campaign public.data_campaigns%ROWTYPE;
BEGIN
  SELECT * INTO v_campaign
  FROM public.data_campaigns
  WHERE id = NEW.campaign_id
  FOR UPDATE;

  IF NOT FOUND OR NOT v_campaign.is_active THEN
    RAISE EXCEPTION 'This data campaign is unavailable.';
  END IF;
  IF v_campaign.starts_at > now() THEN
    RAISE EXCEPTION 'This data campaign has not started yet.';
  END IF;
  IF v_campaign.ends_at <= now() THEN
    RAISE EXCEPTION 'This data campaign has ended.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS data_campaign_purchase_window_guard
  ON public.data_campaign_purchases;
CREATE TRIGGER data_campaign_purchase_window_guard
  BEFORE INSERT ON public.data_campaign_purchases
  FOR EACH ROW EXECUTE FUNCTION public.guard_data_campaign_purchase_window();
