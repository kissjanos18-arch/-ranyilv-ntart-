-- MYSHIFT 197: A munkaidő-jóváhagyási szabályt adatbázisszinten is
-- kizárólag a Cégvezető módosíthatja.
--
-- A korábbi RPC már ellenőrizte a Cégvezetői jogosultságot, de az
-- organizations tábla manager UPDATE policy-je közvetlen PostgREST UPDATE-et
-- is engedett. Ez a trigger minden módosítási útvonalra kiterjeszti a védelmet.
--
-- A platformfőadmin ellenőrzött, tranzakcióhoz kötött visszaállítása kivétel:
-- kizárólag a belső restore-context guard engedi át.

CREATE OR REPLACE FUNCTION public.myshift_guard_org_work_approval_setting()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.work_approval_required IS DISTINCT FROM OLD.work_approval_required THEN
    IF public.myshift_is_organization_restore_context(OLD.id) THEN
      RETURN NEW;
    END IF;

    IF NOT public.myshift_is_org_owner(OLD.id) THEN
      RAISE EXCEPTION 'A munkaidő-jóváhagyási szabályt kizárólag a Cégvezető módosíthatja.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_guard_org_work_approval_setting()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_guard_org_work_approval_setting
ON public.organizations;

CREATE TRIGGER myshift_guard_org_work_approval_setting
BEFORE UPDATE OF work_approval_required
ON public.organizations
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_org_work_approval_setting();
