-- A reservation may create only one provider delivery attempt.
-- This closes the race where two simultaneous claim requests both pass the
-- application-level "prior attempt" lookup before either inserts its row.
CREATE UNIQUE INDEX IF NOT EXISTS vtu_purchase_attempts_one_data_drop_attempt_per_reservation
  ON public.vtu_purchase_attempts(data_drop_reservation_id)
  WHERE data_drop_reservation_id IS NOT NULL;
