-- Give Manager/Employee sessions their own portal scope.
-- This keeps Manager session validation isolated from Admin sessions on Supabase Online.
BEGIN;

ALTER TABLE public.gp_sessions
  DROP CONSTRAINT IF EXISTS gp_sessions_portal_check;

ALTER TABLE public.gp_sessions
  ADD CONSTRAINT gp_sessions_portal_check
  CHECK (portal IN ('admin', 'manager', 'client', 'shipper'));

COMMIT;
