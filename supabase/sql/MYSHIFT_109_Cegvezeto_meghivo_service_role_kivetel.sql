-- MYSHIFT #109 – Cégvezetői meghívás elfogadásának engedélyezése
-- Mentési név: MYSHIFT_109_Cegvezeto_meghivo_service_role_kivetel
--
-- A #108 trigger helyesen védi a company_owner szerepkört a közvetlen
-- kliensoldali kiosztástól. A meghívás elfogadásakor azonban a megbízható
-- manage-company-invitation Edge Function service_role klienssel hozza létre
-- a tagságot, ezért auth.uid() nincs jelen. Ezt a szerveroldali, service_role
-- INSERT útvonalat engedjük át; a közvetlen kliensoldali kiosztás továbbra is
-- kizárólag platformfőadminnak engedélyezett.

CREATE OR REPLACE FUNCTION public.myshift_guard_company_owner_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_old_owner boolean := false;
  v_new_owner boolean := false;
  v_trusted_invitation_insert boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old_owner :=
      OLD.role = 'company_owner'
      OR COALESCE(OLD.permissions ->> 'company_owner', 'false') = 'true';
  END IF;

  v_new_owner :=
    NEW.role = 'company_owner'
    OR COALESCE(NEW.permissions ->> 'company_owner', 'false') = 'true';

  v_trusted_invitation_insert :=
    TG_OP = 'INSERT'
    AND COALESCE(auth.role(), '') = 'service_role';

  IF (v_old_owner OR v_new_owner)
     AND (
       TG_OP = 'INSERT'
       OR OLD.role IS DISTINCT FROM NEW.role
       OR OLD.permissions IS DISTINCT FROM NEW.permissions
     )
     AND NOT public.myshift_is_platform_admin()
     AND NOT v_trusted_invitation_insert
  THEN
    RAISE EXCEPTION
      'A Cégvezető szerepkör és a cégvezetői jogosultság kiosztása kizárólag MYSHIFT platformfőadmin által kezdeményezett, ellenőrzött szerveroldali művelettel végezhető.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.myshift_guard_company_owner_assignment() IS
'MYSHIFT: company_owner szerepkör és jogosultsági flag csak platformfőadmin művelettel vagy az általa engedélyezett, ellenőrzött service_role meghívó-elfogadással hozható létre.';
