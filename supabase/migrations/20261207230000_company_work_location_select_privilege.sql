-- Allow authorized company work-entry readers to retrieve the work location.
-- The table intentionally uses column-level SELECT privileges: the private
-- employee note remains excluded and is available only through its owner RPC.
-- This grant does not change any RLS policy or expose rows outside existing scopes.

GRANT SELECT (work_location)
ON TABLE public.organization_work_entries
TO authenticated;
