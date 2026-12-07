-- MYSHIFT 208: külső helyszíni munka projekt nélkül is rögzíthető.
-- Műhelymunka esetén megmarad az automatikus Műhely alapprojekt,
-- ha a dolgozó hozzá van rendelve; más projekt esetén az aktív hozzárendelés kötelező.
-- Külső helyszínen a projekt opcionális, de ha meg van adva, ugyanúgy ellenőrizzük.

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

  IF NEW.work_location IS NOT NULL
     AND NEW.work_location NOT IN ('workshop', 'site') THEN
    RAISE EXCEPTION 'Érvénytelen munkavégzési hely.'
      USING ERRCODE = '22023';
  END IF;

  -- Külső helyszínen projekt nélkül is rögzíthető munkaidő.
  -- Ha a felhasználó mégis választ projektet, az alábbi közös ellenőrzés védi.
  IF NEW.work_location = 'site' AND NEW.project_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Műhelymunka (és a régi, helyszín nélküli bejegyzési útvonal)
  -- esetén az aktív Műhely alapprojekt automatikus alapértelmezés.
  IF NEW.project_id IS NULL THEN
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

  IF NEW.project_id IS NULL THEN
    RAISE EXCEPTION 'Műhelymunka rögzítéséhez aktív Műhely projekt vagy hozzárendelt projekt szükséges.'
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

REVOKE EXECUTE ON FUNCTION public.myshift_guard_work_entry_project()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_guard_work_entry_project
  ON public.organization_work_entries;

CREATE TRIGGER myshift_guard_work_entry_project
BEFORE INSERT OR UPDATE OF organization_id, user_id, project_id, category, work_location
ON public.organization_work_entries
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_work_entry_project();
