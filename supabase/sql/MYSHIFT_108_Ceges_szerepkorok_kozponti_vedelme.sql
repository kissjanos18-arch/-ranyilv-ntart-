-- MYSHIFT #108 – Céges szerepkörök központi védelme és jogosultsági felület összehangolása
-- Mentési név: MYSHIFT_108_Ceges_szerepkorok_kozponti_vedelme
--
-- A company_owner szerepkör és a company_owner jogosultsági flag kiosztása
-- kizárólag a MYSHIFT platformfőadmin feladata. A céges adminisztrátor
-- a többi céges szerepkört kezelheti, de nem emelhet senkit cégvezetővé.
-- A meglévő platform-admin RPC-k továbbra is használhatók, mert a trigger
-- a hitelesített platformfőadmin műveletét engedi át.

CREATE OR REPLACE FUNCTION public.myshift_guard_company_owner_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_old_owner boolean := false;
  v_new_owner boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old_owner :=
      OLD.role = 'company_owner'
      OR COALESCE(OLD.permissions ->> 'company_owner', 'false') = 'true';
  END IF;

  v_new_owner :=
    NEW.role = 'company_owner'
    OR COALESCE(NEW.permissions ->> 'company_owner', 'false') = 'true';

  IF (v_old_owner OR v_new_owner)
     AND (
       TG_OP = 'INSERT'
       OR OLD.role IS DISTINCT FROM NEW.role
       OR OLD.permissions IS DISTINCT FROM NEW.permissions
     )
     AND NOT public.myshift_is_platform_admin()
  THEN
    RAISE EXCEPTION
      'A Cégvezető szerepkör és a cégvezetői jogosultság kiosztása kizárólag MYSHIFT platformfőadmin által végezhető.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS myshift_guard_company_owner_assignment
  ON public.organization_members;

CREATE TRIGGER myshift_guard_company_owner_assignment
BEFORE INSERT OR UPDATE OF role, permissions
ON public.organization_members
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_company_owner_assignment();

REVOKE ALL ON FUNCTION public.myshift_guard_company_owner_assignment() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_guard_company_owner_assignment() FROM anon;
GRANT EXECUTE ON FUNCTION public.myshift_guard_company_owner_assignment() TO authenticated;

COMMENT ON FUNCTION public.myshift_guard_company_owner_assignment() IS
'MYSHIFT: company_owner szerepkört és company_owner jogosultsági flaget csak a platformfőadmin oszthat ki.';
