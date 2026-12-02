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
     OR NEW.project_id IS DISTINCT FROM OLD.project_id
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


-- #80 KIEGÉSZÍTÉS: már vezető által jóváhagyott bejegyzés javításának kérése
-- A dolgozó nem írhatja át közvetlenül a már jóváhagyott adatot.
-- A jogosult vezető engedélye után a bejegyzés visszakerül pending állapotba,
-- így a dolgozó kijavíthatja, majd ismét jóváhagyásra kerül.

CREATE TABLE IF NOT EXISTS public.organization_work_entry_edit_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  work_entry_id uuid NOT NULL REFERENCES public.organization_work_entries(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES auth.users(id),
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organization_work_entry_edit_requests_review_consistency
    CHECK (
      (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL)
      OR
      (status IN ('approved', 'rejected') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_org_work_entry_edit_requests_entry_status
  ON public.organization_work_entry_edit_requests(work_entry_id, status);

-- Egy bejegyzéshez egyszerre legfeljebb egy nyitott javítási kérelem tartozhat.
-- Az egyedi index az egyidejű, párhuzamos beküldéseket is megakadályozza.
CREATE UNIQUE INDEX IF NOT EXISTS uq_org_work_entry_edit_requests_one_pending
  ON public.organization_work_entry_edit_requests(work_entry_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_org_work_entry_edit_requests_org_created
  ON public.organization_work_entry_edit_requests(organization_id, created_at DESC);

ALTER TABLE public.organization_work_entry_edit_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "MYSHIFT: javítási kérelmek olvasása" 
  ON public.organization_work_entry_edit_requests;

CREATE POLICY "MYSHIFT: javítási kérelmek olvasása"
ON public.organization_work_entry_edit_requests
FOR SELECT
TO authenticated
USING (
  requested_by = (SELECT auth.uid())
  OR public.myshift_is_org_owner(organization_id)
  OR (
    work_entry_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.organization_work_entries AS e
      WHERE e.id = work_entry_id
        AND e.project_id IS NOT NULL
        AND public.myshift_is_project_manager(e.project_id)
    )
  )
);

REVOKE ALL ON TABLE public.organization_work_entry_edit_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.organization_work_entry_edit_requests TO authenticated;

-- A kérés kizárólag saját, már vezető által jóváhagyott bejegyzésre nyújtható be.
CREATE OR REPLACE FUNCTION public.myshift_request_work_entry_edit(
  p_work_entry_id uuid,
  p_reason text DEFAULT ''
)
RETURNS public.organization_work_entry_edit_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_entry public.organization_work_entries%ROWTYPE;
  v_request public.organization_work_entry_edit_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'A javítás kéréséhez be kell jelentkezni.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_entry
  FROM public.organization_work_entries
  WHERE id = p_work_entry_id
  FOR UPDATE;

  IF NOT FOUND OR v_entry.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Csak saját munkaidő-bejegyzéshez kérhetsz javítást.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.myshift_is_active_org_member(v_entry.organization_id, auth.uid()) THEN
    RAISE EXCEPTION 'Csak aktív cégtag kérhet javítást.'
      USING ERRCODE = '42501';
  END IF;

  IF v_entry.approval_status <> 'approved' OR v_entry.approved_by IS NULL THEN
    RAISE EXCEPTION 'Javítási kérelem csak vezető által már jóváhagyott bejegyzéshez küldhető.'
      USING ERRCODE = '22023';
  END IF;

  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'A javítás okát legalább 3 karakterben meg kell adni.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.organization_work_entry_edit_requests r
    WHERE r.work_entry_id = p_work_entry_id
      AND r.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Ehhez a bejegyzéshez már van függőben lévő javítási kérelem.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.organization_work_entry_edit_requests (
    organization_id, work_entry_id, requested_by, reason
  )
  VALUES (
    v_entry.organization_id, v_entry.id, auth.uid(), left(coalesce(p_reason, ''), 1000)
  )
  RETURNING * INTO v_request;

  RETURN v_request;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_request_work_entry_edit(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_request_work_entry_edit(uuid, text)
  TO authenticated;

-- A vezető dönt a kérelemről. Engedélyezéskor a rekord visszakerül pending
-- állapotba, hogy a dolgozó javítsa, majd újra jóváhagyásra kerüljön.
CREATE OR REPLACE FUNCTION public.myshift_review_work_entry_edit_request(
  p_request_id uuid,
  p_decision text
)
RETURNS public.organization_work_entry_edit_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_request public.organization_work_entry_edit_requests%ROWTYPE;
  v_entry public.organization_work_entries%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'A döntéshez be kell jelentkezni.'
      USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Érvénytelen döntés.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_request
  FROM public.organization_work_entry_edit_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A javítási kérelem nem található.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Ezt a javítási kérelmet már elbírálták.'
      USING ERRCODE = '22023';
  END IF;

  IF v_request.requested_by = auth.uid() THEN
    RAISE EXCEPTION 'Saját javítási kérelmedet nem bírálhatod el.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_entry
  FROM public.organization_work_entries
  WHERE id = v_request.work_entry_id
  FOR UPDATE;

  IF NOT FOUND OR v_entry.approval_status <> 'approved'
     OR v_entry.approved_by IS NULL THEN
    RAISE EXCEPTION 'A bejegyzés már nem vár javítási döntésre.'
      USING ERRCODE = '22023';
  END IF;

  IF v_request.organization_id IS DISTINCT FROM v_entry.organization_id
     OR v_request.requested_by IS DISTINCT FROM v_entry.user_id THEN
    RAISE EXCEPTION 'A javítási kérelem és a munkaidő-bejegyzés adatai nem egyeznek.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.myshift_is_org_owner(v_request.organization_id)
     AND (
       v_entry.project_id IS NULL
       OR NOT public.myshift_is_project_manager(v_entry.project_id)
     ) THEN
    RAISE EXCEPTION 'Nincs jogosultságod ehhez a javítási kérelemhez.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.organization_work_entry_edit_requests
  SET status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      updated_at = now()
  WHERE id = p_request_id
  RETURNING * INTO v_request;

  IF p_decision = 'approved' THEN
    UPDATE public.organization_work_entries
    SET approval_status = 'pending',
        approved_by = NULL,
        approved_at = NULL,
        updated_at = now()
    WHERE id = v_entry.id;
  END IF;

  RETURN v_request;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_review_work_entry_edit_request(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_review_work_entry_edit_request(uuid, text)
  TO authenticated;

-- A jóváhagyott javítási kérelem alapján történő approved -> pending
-- átmenet az egyetlen új kivétel; minden adatmező változatlan marad.
CREATE OR REPLACE FUNCTION public.myshift_guard_organization_work_entry_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_approval_required boolean;
BEGIN
  IF OLD.approval_status = 'approved'
     AND NEW.approval_status = 'pending'
     AND OLD.approved_by IS NOT NULL
     AND NEW.approved_by IS NULL
     AND NEW.approved_at IS NULL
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
     AND EXISTS (
       SELECT 1
       FROM public.organization_work_entry_edit_requests r
       WHERE r.work_entry_id = OLD.id
         AND r.status = 'approved'
         AND r.reviewed_by = auth.uid()
         AND r.reviewed_at IS NOT NULL
         AND r.reviewed_at > OLD.approved_at
         AND r.organization_id = OLD.organization_id
         AND r.requested_by = OLD.user_id
     )
  THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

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

  IF auth.uid() IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION
      'Nincs jogosultságod ennek a munkaidő-bejegyzésnek a módosítására.'
      USING ERRCODE = '42501';
  END IF;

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

-- A javítási kérelmek is bekerülnek a meglévő céges auditnaplóba.
DROP TRIGGER IF EXISTS myshift_work_entry_edit_request_audit
  ON public.organization_work_entry_edit_requests;

CREATE TRIGGER myshift_work_entry_edit_request_audit
AFTER INSERT OR UPDATE OR DELETE
ON public.organization_work_entry_edit_requests
FOR EACH ROW
EXECUTE FUNCTION public.myshift_write_org_audit_log();
