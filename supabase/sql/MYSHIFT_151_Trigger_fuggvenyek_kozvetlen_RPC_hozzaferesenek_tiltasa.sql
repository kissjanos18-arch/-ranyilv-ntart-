-- MYSHIFT 151: trigger-only SECURITY DEFINER functions must not be callable
-- as arbitrary PostgREST RPC endpoints by anon/authenticated users.
-- Trigger execution does not require the invoking API role to have EXECUTE.
REVOKE EXECUTE ON FUNCTION public.myshift_assign_platform_user_id()
  FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.myshift_company_add_drive_km_to_vehicle()
  FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.myshift_guard_org_member_permissions()
  FROM PUBLIC, anon, authenticated;

-- Verified after application:
-- anon/authenticated: EXECUTE=false for all three functions.
-- postgres: EXECUTE=true.
-- Existing table triggers remain enabled.
