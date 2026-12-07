-- MYSHIFT 209: céges munkaidőnél a projekt minden helyszínen opcionális.
-- Projekt nélkül minden műhely- és külső helyszíni munkanap menthető.
-- Ha a dolgozó projektet választ, továbbra is ellenőrizzük a szervezeti scope-ot,
-- az aktív projektet, az aktív céges tagságot és a projekt-hozzárendelést.

CREATE OR REPLACE FUNCTION public.myshift_guard_work_entry_project()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_project_status text;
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
      USING ERRCODE = '22023';
  END IF;

  -- Nincs automatikus projekt-hozzárendelés és nincs kötelező projekt.
  IF NEW.project_id IS NULL THEN
    RETURN NEW;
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

  IF NOT EXISTS (
    SELECT 1
    FROM public.organization_project_members AS pm
    JOIN public.organization_members AS om
      ON om.organization_id = pm.organization_id
     AND om.user_id = pm.user_id
    WHERE pm.organization_id = NEW.organization_id
      AND pm.project_id = NEW.project_id
      AND pm.user_id = NEW.user_id
      AND om.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Csak aktív céges tagsággal és aktív projekthozzárendeléssel rögzíthető munkaidő.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;
