-- MYSHIFT_164_Ceges_projekt_azonossaganak_vedelme.sql
-- Prevent ordinary project updates from changing immutable identity fields.
-- Preserve the restore-context exception used by platform backup restoration.

CREATE OR REPLACE FUNCTION public.myshift_guard_project_identity()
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
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION
      'A projekt technikai azonosítója és létrehozója nem módosítható.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.myshift_guard_project_identity()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_guard_project_identity
  ON public.organization_projects;

CREATE TRIGGER myshift_guard_project_identity
BEFORE UPDATE OF id, created_by
ON public.organization_projects
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_project_identity();
