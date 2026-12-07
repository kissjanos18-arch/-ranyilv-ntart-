-- MYSHIFT 208: a projektválasztás a jóváhagyott helyszínszabályt követi.
-- Műhely: ha van aktív, dolgozóhoz rendelt projekt, azt ki kell választani;
-- a Műhely alapprojekt automatikusan beállítható, ha hozzá van rendelve.
-- Ha nincs aktív projekthozzárendelés, műhelymunka is rögzíthető projekt nélkül.
-- Külső helyszín: projekt nélkül is rögzíthető; megadott projektet ellenőrzünk.

CREATE OR REPLACE FUNCTION public.myshift_guard_work_entry_project()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_workshop_id uuid;
  v_project_status text;
  v_has_active_assignment boolean;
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

  -- Külső helyszínen projekt nélkül is szabad rögzíteni.
  IF v_work_location = 'site' AND NEW.project_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Műhelymunka esetén előbb megállapítjuk, van-e aktív projekthozzárendelés.
  IF v_work_location = 'workshop' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.organization_project_members AS pm
      JOIN public.organization_projects AS p
        ON p.id = pm.project_id
       AND p.organization_id = pm.organization_id
      JOIN public.organization_members AS om
        ON om.organization_id = pm.organization_id
       AND om.user_id = pm.user_id
      WHERE pm.organization_id = NEW.organization_id
        AND pm.user_id = NEW.user_id
        AND om.status = 'active'
        AND p.status = 'active'
    )
    INTO v_has_active_assignment;

    -- Csak akkor választunk automatikusan Műhelyt, ha a dolgozó hozzá van rendelve.
    IF NEW.project_id IS NULL AND v_has_active_assignment THEN
      SELECT p.id
        INTO v_workshop_id
      FROM public.organization_projects AS p
      JOIN public.organization_project_members AS pm
        ON pm.project_id = p.id
       AND pm.organization_id = p.organization_id
       AND pm.user_id = NEW.user_id
      JOIN public.organization_members AS om
        ON om.organization_id = pm.organization_id
       AND om.user_id = pm.user_id
      WHERE p.organization_id = NEW.organization_id
        AND lower(btrim(p.name)) = lower('Műhely')
        AND p.status = 'active'
        AND om.status = 'active'
      ORDER BY p.created_at, p.id
      LIMIT 1;

      IF v_workshop_id IS NOT NULL THEN
        NEW.project_id := v_workshop_id;
      ELSE
        RAISE EXCEPTION 'Műhelymunka esetén válassz a hozzád rendelt aktív projektek közül.'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    -- Ha nincs aktív projekthozzárendelés, a műhelynap projekt nélkül is menthető.
    IF NEW.project_id IS NULL AND NOT v_has_active_assignment THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Külső helyszínen megadott projekt, illetve műhelyen kiválasztott projekt:
  -- céges scope, aktív projekt és aktív dolgozói hozzárendelés kötelező.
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

REVOKE EXECUTE ON FUNCTION public.myshift_guard_work_entry_project()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_guard_work_entry_project
  ON public.organization_work_entries;

CREATE TRIGGER myshift_guard_work_entry_project
BEFORE INSERT OR UPDATE OF organization_id, user_id, project_id, category, work_location
ON public.organization_work_entries
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_work_entry_project();
