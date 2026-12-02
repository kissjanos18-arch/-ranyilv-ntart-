-- MYSHIFT #80 – Céges munkaidő-jóváhagyási beállítás
-- Alapértelmezés: minden új cégnél kötelező a jóváhagyás.
-- A beállítást kizárólag a Cégvezető módosíthatja.
-- A meglévő függőben lévő bejegyzéseket a kapcsoló állítása nem módosítja.

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS work_approval_required boolean NOT NULL DEFAULT true;

UPDATE public.organizations
SET work_approval_required = true
WHERE work_approval_required IS NULL;

ALTER TABLE public.organizations
  ALTER COLUMN work_approval_required SET DEFAULT true,
  ALTER COLUMN work_approval_required SET NOT NULL;

COMMENT ON COLUMN public.organizations.work_approval_required IS
  'Ha true, az új munkaidő-bejegyzések jóváhagyásra várnak; ha false, automatikusan jóváhagyottak.';

-- A kapcsoló módosítása kizárólag a Cégvezető szerveroldali jogosultságával lehetséges.
CREATE OR REPLACE FUNCTION public.myshift_set_org_work_approval_required(
  p_organization_id uuid,
  p_required boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
BEGIN
  v_user_id := auth.uid();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'A beállítás módosításához be kell jelentkezni.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL OR p_required IS NULL THEN
    RAISE EXCEPTION 'A vállalkozás és a jóváhagyási beállítás megadása kötelező.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.myshift_is_org_owner(p_organization_id) THEN
    RAISE EXCEPTION 'A munkaidő-jóváhagyási szabályt kizárólag a Cégvezető módosíthatja.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.organizations
  SET work_approval_required = p_required,
      updated_at = now()
  WHERE id = p_organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A megadott vállalkozás nem található.'
      USING ERRCODE = '22023';
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_set_org_work_approval_required(uuid, boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_set_org_work_approval_required(uuid, boolean)
  TO authenticated;

-- Az INSERT-védelem a szerveroldali céges beállítás alapján állítja be
-- az új rekord jóváhagyási állapotát. A kliens által küldött státusz nem mérvadó.
CREATE OR REPLACE FUNCTION public.myshift_guard_organization_work_entry_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_approval_required boolean;
BEGIN
  -- Bejelentkezett felhasználó csak saját nevében rögzíthet.
  IF auth.uid() IS NOT NULL THEN
    IF NEW.user_id IS DISTINCT FROM auth.uid()
       OR NEW.created_by IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Csak saját munkaidő-bejegyzés rögzíthető.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT o.work_approval_required
  INTO v_approval_required
  FROM public.organizations AS o
  WHERE o.id = NEW.organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A munkaidő-bejegyzéshez tartozó vállalkozás nem található.'
      USING ERRCODE = '23503';
  END IF;

  IF v_approval_required THEN
    NEW.approval_status := 'pending';
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
  ELSE
    NEW.approval_status := 'approved';
    NEW.approved_by := NULL;
    NEW.approved_at := now();
  END IF;

  RETURN NEW;
END;
$function$;

-- Az INSERT RLS-szabály a trigger által beállított állapotot fogadja el:
-- jóváhagyás bekapcsolva = pending, kikapcsolva = approved.
DROP POLICY IF EXISTS "MYSHIFT: dolgozó saját munkaidőt rögzíthet"
  ON public.organization_work_entries;

CREATE POLICY "MYSHIFT: dolgozó saját munkaidőt rögzíthet"
ON public.organization_work_entries
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND created_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.organizations AS o
    WHERE o.id = organization_id
      AND (
        (o.work_approval_required = true AND approval_status = 'pending')
        OR
        (o.work_approval_required = false AND approval_status = 'approved')
      )
  )
  AND public.myshift_is_active_org_member(organization_id, (SELECT auth.uid()))
  AND (
    project_id IS NULL
    OR public.myshift_is_project_member(project_id)
  )
);


-- #80 KIEGÉSZÍTÉS: automatikusan jóváhagyott saját bejegyzések kezelése
-- A dolgozó a saját, jóváhagyott bejegyzését csak akkor módosíthatja,
-- ha a cégvezető kikapcsolta az új bejegyzések jóváhagyását.
-- A pending bejegyzések eddigi szerkesztési lehetősége változatlan.

CREATE OR REPLACE FUNCTION public.myshift_guard_organization_work_entry_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_approval_required boolean;
BEGIN
  -- Cégvezető vagy saját projektjének projektfelelőse
  -- kizárólag jóváhagyást vagy elutasítást végezhet.
  IF OLD.approval_status = 'pending'
     AND NEW.approval_status IN ('approved', 'rejected')
     AND OLD.user_id IS DISTINCT FROM auth.uid()
     AND (
       public.myshift_is_org_owner(OLD.organization_id)
       OR (
         OLD.project_id IS NOT NULL
         AND public.myshift_is_project_manager(OLD.project_id)
       )
     )
     AND NEW.approved_by = auth.uid()
     AND NEW.approved_at IS NOT NULL
     AND NEW.id IS NOT DISTINCT FROM OLD.id
     AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
     AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id
     AND NEW.work_date IS NOT DISTINCT FROM OLD.work_date
     AND NEW.category IS NOT DISTINCT FROM OLD.category
     AND NEW.start_time IS NOT DISTINCT FROM OLD.start_time
     AND NEW.end_time IS NOT DISTINCT FROM OLD.end_time
     AND NEW.break_minutes IS NOT DISTINCT FROM OLD.break_minutes
     AND NEW.leave_hours IS NOT DISTINCT FROM OLD.leave_hours
     AND NEW.note IS NOT DISTINCT FROM OLD.note
     AND NEW.created_by IS NOT DISTINCT FROM OLD.created_by
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
  THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- Más dolgozó bejegyzését nem módosíthatja.
  IF auth.uid() IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION
      'Nincs jogosultságod ennek a munkaidő-bejegyzésnek a módosítására.'
      USING ERRCODE = '42501';
  END IF;

  -- Pending bejegyzés továbbra is szerkeszthető.
  -- Approved bejegyzés csak akkor, ha a cégvezető kikapcsolta a jóváhagyást.
  IF OLD.approval_status <> 'pending' THEN
    SELECT o.work_approval_required
    INTO v_approval_required
    FROM public.organizations AS o
    WHERE o.id = OLD.organization_id;

    IF OLD.approval_status <> 'approved'
       OR OLD.approved_by IS NOT NULL
       OR v_approval_required IS DISTINCT FROM false THEN
      RAISE EXCEPTION
        'Csak függőben lévő bejegyzés, illetve kikapcsolt jóváhagyás mellett automatikusan jóváhagyott saját bejegyzés módosítható.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- A bejegyzés azonosítója, tulajdonosa és jóváhagyási adatai védettek.
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
     OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
  THEN
    RAISE EXCEPTION
      'A bejegyzés védett adatai nem módosíthatók.'
      USING ERRCODE = '42501';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

-- UPDATE: saját pending bejegyzés mindig, saját approved bejegyzés
-- csak akkor módosítható, ha a céges jóváhagyási kapcsoló OFF.
DROP POLICY IF EXISTS "MYSHIFT: dolgozó saját függő munkaidejét módosíthatja"
  ON public.organization_work_entries;

CREATE POLICY "MYSHIFT: dolgozó saját függő munkaidejét módosíthatja"
ON public.organization_work_entries
FOR UPDATE
TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND (
    approval_status = 'pending'
    OR (
      approval_status = 'approved'
      AND approved_by IS NULL
      AND EXISTS (
        SELECT 1
        FROM public.organizations AS o
        WHERE o.id = organization_id
          AND o.work_approval_required = false
      )
    )
  )
)
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND (
    approval_status = 'pending'
    OR (
      approval_status = 'approved'
      AND approved_by IS NULL
      AND EXISTS (
        SELECT 1
        FROM public.organizations AS o
        WHERE o.id = organization_id
          AND o.work_approval_required = false
      )
    )
  )
  AND public.myshift_is_active_org_member(organization_id, (SELECT auth.uid()))
  AND (
    project_id IS NULL
    OR public.myshift_is_project_member(project_id)
  )
);

-- DELETE: saját pending bejegyzés mindig, saját approved bejegyzés
-- csak akkor törölhető, ha a céges jóváhagyási kapcsoló OFF.
DROP POLICY IF EXISTS "MYSHIFT: dolgozó törölheti saját függő munkaidejét"
  ON public.organization_work_entries;

CREATE POLICY "MYSHIFT: dolgozó törölheti saját függő munkaidejét"
ON public.organization_work_entries
FOR DELETE
TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND public.myshift_is_active_org_member(organization_id, (SELECT auth.uid()))
  AND (
    approval_status = 'pending'
    OR (
      approval_status = 'approved'
      AND approved_by IS NULL
      AND EXISTS (
        SELECT 1
        FROM public.organizations AS o
        WHERE o.id = organization_id
          AND o.work_approval_required = false
      )
    )
  )
);
