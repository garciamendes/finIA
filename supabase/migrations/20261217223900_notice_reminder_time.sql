-- Custom reminder time on household notices (ADR-060 amendment): the sender
-- picks when "remind if not seen" goes out. The database keeps it between 15
-- minutes (the sweep runs every 15 minutes) and 7 days from now; a value
-- outside that range is moved to the nearest end. reminded_at stays server-only.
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
    NEW.remind_at := greatest(now() + interval '15 minutes', least(NEW.remind_at, now() + interval '7 days'));
  END IF;
  NEW.reminded_at := NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.stamp_household_notice() FROM PUBLIC;
