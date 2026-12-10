-- Notify customers when a data or airtime purchase reaches provider-confirmed success.
-- The unique source key makes repeated updates idempotent.
CREATE OR REPLACE FUNCTION public.notify_vtu_purchase_success()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  service_label text;
  amount_label text;
BEGIN
  IF NEW.status = 'successful' AND OLD.status IS DISTINCT FROM 'successful' THEN
    service_label := CASE WHEN NEW.service = 'data' THEN 'Data' ELSE 'Airtime' END;
    amount_label := '₦' || to_char(NEW.amount_kobo / 100.0, 'FM999G999G990D00');
    INSERT INTO public.user_notifications
      (user_id, notification_type, title, message, source_key, action_path)
    VALUES
      (NEW.user_id, 'system', service_label || ' purchase successful',
       service_label || ' purchase confirmed for ' || COALESCE(NEW.phone, 'your recipient') ||
       ' on ' || COALESCE(NEW.network_name, 'your network') || '. Amount: ' || amount_label ||
       '. Reference: ' || NEW.reference || '.',
       'vtu-purchase:' || NEW.reference, '/app/transactions')
    ON CONFLICT (user_id, notification_type, source_key) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS vtu_purchase_success_notify ON public.vtu_purchase_attempts;
CREATE TRIGGER vtu_purchase_success_notify
AFTER UPDATE OF status ON public.vtu_purchase_attempts
FOR EACH ROW
EXECUTE FUNCTION public.notify_vtu_purchase_success();
