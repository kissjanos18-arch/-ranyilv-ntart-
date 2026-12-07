-- MYSHIFT_205_SECURITY_DEFINER_search_path_hardening
-- A SECURITY DEFINER függvények keresési útvonalát üresre rögzítjük.
-- Minden objektumhivatkozás a vizsgált függvényekben séma-minősített;
-- a pg_catalog beépített objektumai üres search_path mellett is elérhetők.
-- Ez nem módosít EXECUTE-jogokat és nem változtat az üzleti jogosultsági logikán.

ALTER FUNCTION public.myshift_assign_platform_user_id()
  SET search_path TO '';

ALTER FUNCTION public.myshift_is_platform_admin()
  SET search_path TO '';

ALTER FUNCTION public.myshift_log_platform_admin_change()
  SET search_path TO '';

ALTER FUNCTION public.myshift_platform_dashboard_stats()
  SET search_path TO '';

ALTER FUNCTION public.myshift_platform_organization_members_overview(uuid)
  SET search_path TO '';

ALTER FUNCTION public.myshift_platform_organizations_overview()
  SET search_path TO '';
