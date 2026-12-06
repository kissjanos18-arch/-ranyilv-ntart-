-- MYSHIFT 182: védett céges vezetői tagság törlése kizárólag platformfőadminnak
-- A meglévő INSERT/UPDATE védelem DELETE esetén nem fut le, ezért külön
-- BEFORE DELETE trigger akadályozza meg a vezetői szerepkör törléssel történő megkerülését.

CREATE OR REPLACE FUNCTION public.myshift_guard_protected_org_member_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  -- A tranzakciós visszaállítás a meglévő, platformfőadmin által védett
  -- restore contextben a korábbi tagsági állapotot állítja vissza.
  IF public.myshift_is_organization_restore_context(OLD.organization_id) THEN
    RETURN OLD;
  END IF;

  IF (
    OLD.role IN ('admin', 'company_admin', 'company_owner')
    OR COALESCE(OLD.permissions, '{}'::jsonb) ->> 'company_owner' = 'true'
  ) AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'Védett céges vezetői tagságot kizárólag a MYSHIFT platformfőadmin törölhet.'
      USING ERRCODE = '42501';
  END IF;

  RETURN OLD;
END;
$function$;

DROP TRIGGER IF EXISTS myshift_guard_protected_org_member_delete
  ON public.organization_members;

CREATE TRIGGER myshift_guard_protected_org_member_delete
BEFORE DELETE ON public.organization_members
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_protected_org_member_delete();

REVOKE ALL ON FUNCTION public.myshift_guard_protected_org_member_delete() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_guard_protected_org_member_delete() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_guard_protected_org_member_delete() TO service_role;
