-- "Remind if not seen" on household notices (ADR-060 amendment). The sender
-- only asks for it (any non-null remind_at); the database sets the time, four
-- hours after sending, and only the server marks a reminder as sent.
-- Columns are not in the UPDATE grant, so users cannot change either.
CREATE OR REPLACE FUNCTION private.stamp_household_notice()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.sender_id := (SELECT auth.uid());
  NEW.created_at := now();
  NEW.read_at := NULL;
  NEW.body := btrim(NEW.body);
  IF NEW.remind_at IS NOT NULL THEN
    NEW.remind_at := now() + interval '4 hours';
  END IF;
  NEW.reminded_at := NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.stamp_household_notice() FROM PUBLIC;
