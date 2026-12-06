-- MYSHIFT_166_Ceges_alapadatok_es_vezetesi_munkamenetek_vedelme.sql
-- Protect organization identity/creator fields and drive-session ownership.
-- Also ensure an optional project reference belongs to the same organization.

CREATE OR REPLACE FUNCTION public.myshift_guard_organization_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF public.myshift_is_organization_restore_context(OLD.id) THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION
      'A cég technikai azonosítója, létrehozója és létrehozási ideje nem módosítható.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.myshift_guard_organization_identity()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_guard_organization_identity
  ON public.organizations;

CREATE TRIGGER myshift_guard_organization_identity
BEFORE UPDATE OF id, created_by, created_at
ON public.organizations
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_organization_identity();


CREATE OR REPLACE FUNCTION public.myshift_guard_drive_session_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF public.myshift_is_organization_restore_context(OLD.organization_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION
      'A vezetési munkamenet azonosítója, cége, felhasználója és létrehozási adatai nem módosíthatók.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.organization_projects p
    WHERE p.id = NEW.project_id
      AND p.organization_id = NEW.organization_id
  ) THEN
    RAISE EXCEPTION
      'A vezetési munkamenethez csak ugyanahhoz a céghez tartozó projekt rendelhető.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.myshift_guard_drive_session_identity()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_guard_drive_session_identity
  ON public.organization_drive_sessions;

CREATE TRIGGER myshift_guard_drive_session_identity
BEFORE UPDATE OF id, organization_id, user_id, created_by, created_at, project_id
ON public.organization_drive_sessions
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_drive_session_identity();
