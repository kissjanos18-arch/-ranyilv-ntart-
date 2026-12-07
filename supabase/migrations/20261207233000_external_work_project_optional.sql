-- External-site work entries may be recorded without a project.
-- Workshop entries retain the assigned active-project requirement and the
-- automatic Műhely selection when no project is explicitly selected.

CREATE OR REPLACE FUNCTION public.myshift_guard_work_entry_project()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_workshop_id uuid;
  v_project_status text;
  v_is_member boolean;
  v_work_location text;
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id
     AND NEW.category IS NOT DISTINCT FROM OLD.category
     AND NEW.work_location IS NOT DISTINCT FROM OLD.work_location THEN
    RETURN NEW;
  END IF;

  IF NEW.category <> 'work' THEN
    NEW.project_id := NULL;
    RETURN NEW;
  END IF;

  v_work_location := COALESCE(NEW.work_location, 'workshop');

  IF v_work_location NOT IN ('workshop', 'site') THEN
    RAISE EXCEPTION 'Érvénytelen munkavégzési hely.'
      USING ERRCODE = '23514';
  END IF;

  -- Only workshop entries receive an automatic Műhely project.
  IF NEW.project_id IS NULL AND v_work_location = 'workshop' THEN
    SELECT p.id
      INTO v_workshop_id
    FROM public.organization_projects AS p
    WHERE p.organization_id = NEW.organization_id
      AND lower(btrim(p.name)) = lower('Műhely')
      AND p.status = 'active'
    ORDER BY p.created_at, p.id
    LIMIT 1;

    NEW.project_id := v_workshop_id;
  END IF;

  -- External-site work is allowed without any project.
  IF NEW.project_id IS NULL AND v_work_location = 'site' THEN
    RETURN NEW;
  END IF;

  IF NEW.project_id IS NULL THEN
    RAISE EXCEPTION 'Műhelymunka rögzítéséhez aktív, hozzád rendelt projekt szükséges.'
      USING ERRCODE = '23514';
  END IF;

  SELECT p.status
    INTO v_project_status
  FROM public.organization_projects AS p
  WHERE p.id = NEW.project_id
    AND p.organization_id = NEW.organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A kiválasztott projekt nem tartozik ehhez a céghez.'
      USING ERRCODE = '23514';
  END IF;

  IF v_project_status <> 'active' THEN
    RAISE EXCEPTION 'Lezárt projekthez nem lehet új munkaidőt rögzíteni.'
      USING ERRCODE = '23514';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.organization_project_members AS pm
    WHERE pm.organization_id = NEW.organization_id
      AND pm.project_id = NEW.project_id
      AND pm.user_id = NEW.user_id
  )
  INTO v_is_member;

  IF NOT v_is_member THEN
    RAISE EXCEPTION 'Csak a dolgozóhoz rendelt aktív projekthez rögzíthető munkaidő.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS myshift_guard_work_entry_project
  ON public.organization_work_entries;

CREATE TRIGGER myshift_guard_work_entry_project
BEFORE INSERT OR UPDATE OF organization_id, user_id, project_id, category, work_location
ON public.organization_work_entries
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_work_entry_project();
