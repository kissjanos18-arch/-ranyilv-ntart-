-- MYSHIFT #87 – Központi vezérlőpult statisztikák
-- A központi dashboard kizárólag platformfőadmin számára elérhető összesítő RPC-je.
-- Nem ad vissza személyes rekordokat, csak darabszámokat és frissítési időpontot.
-- A központi platformnapló külön táblája jelenleg nincs létrehozva, ezért annak száma 0.

CREATE OR REPLACE FUNCTION public.myshift_platform_dashboard_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_registered_users bigint;
  v_registered_organizations bigint;
  v_active_memberships bigint;
  v_pending_invitations bigint;
  v_platform_admins bigint;
  v_organization_audit_entries bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'A központi vezérlőpult statisztikái kizárólag MYSHIFT platformfőadmin számára érhetők el.'
      USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.count(*)
    INTO v_registered_users
    FROM auth.users;

  SELECT pg_catalog.count(*)
    INTO v_registered_organizations
    FROM public.organizations;

  SELECT pg_catalog.count(*)
    INTO v_active_memberships
    FROM public.organization_members
   WHERE status = 'active';

  SELECT pg_catalog.count(*)
    INTO v_pending_invitations
    FROM public.organization_invitations
   WHERE accepted_at IS NULL
     AND revoked_at IS NULL
     AND expires_at > pg_catalog.now();

  SELECT pg_catalog.count(*)
    INTO v_platform_admins
    FROM public.myshift_platform_admins;

  SELECT pg_catalog.count(*)
    INTO v_organization_audit_entries
    FROM public.organization_audit_log;

  RETURN pg_catalog.jsonb_build_object(
    'registered_users', v_registered_users,
    'registered_organizations', v_registered_organizations,
    'active_memberships', v_active_memberships,
    'pending_invitations', v_pending_invitations,
    'platform_admins', v_platform_admins,
    'platform_audit_entries', 0,
    'organization_audit_entries', v_organization_audit_entries,
    'generated_at', pg_catalog.now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_dashboard_stats() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_platform_dashboard_stats() FROM anon;
GRANT EXECUTE ON FUNCTION public.myshift_platform_dashboard_stats() TO authenticated;

COMMENT ON FUNCTION public.myshift_platform_dashboard_stats() IS
  'Központi MYSHIFT dashboard összesítő. Csak platformfőadmin hívhatja; személyes rekordokat nem ad vissza.';
