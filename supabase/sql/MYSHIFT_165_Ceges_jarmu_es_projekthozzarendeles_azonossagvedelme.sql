-- MYSHIFT_165_Ceges_jarmu_es_projekthozzarendeles_azonossagvedelme.sql
-- Immutable identity/audit fields cannot be reassigned through ordinary UPDATE.
-- Preserve the platform restore-context exception.

CREATE OR REPLACE FUNCTION public.myshift_guard_company_vehicle_identity()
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
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION
      'A jármű azonosítója, céges hozzárendelése és létrehozási adatai nem módosíthatók.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.myshift_guard_company_vehicle_identity()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_guard_company_vehicle_identity
  ON public.organization_vehicles;

CREATE TRIGGER myshift_guard_company_vehicle_identity
BEFORE UPDATE OF id, organization_id, created_by, created_at
ON public.organization_vehicles
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_company_vehicle_identity();


CREATE OR REPLACE FUNCTION public.myshift_guard_project_member_identity()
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
     OR NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION
      'A projekt-hozzárendelés azonosítója, cége, projektje, munkatársa és létrehozási ideje nem módosítható.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.myshift_guard_project_member_identity()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_guard_project_member_identity
  ON public.organization_project_members;

CREATE TRIGGER myshift_guard_project_member_identity
BEFORE UPDATE OF id, organization_id, project_id, user_id, created_at
ON public.organization_project_members
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_project_member_identity();
