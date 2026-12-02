-- MYSHIFT #83 – Elutasított céges munkaidő-bejegyzés biztonságos javítása
-- A dolgozó a saját elutasított bejegyzését javíthatja.
-- A módosítás automatikusan pending állapotba teszi vissza, új vezetői döntéssel.

CREATE OR REPLACE FUNCTION public.myshift_guard_organization_work_entry_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_approval_required boolean;
BEGIN
  -- Elutasított saját bejegyzés javítása: csak az adatmezők változhatnak,
  -- a rekord tulajdonosa és céges/projekt kapcsolata nem.
  -- A javítás után kötelezően újra jóváhagyásra vár.
  IF OLD.approval_status = 'rejected'
     AND auth.uid() = OLD.user_id
  THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'A bejegyzés védett adatai nem módosíthatók.'
        USING ERRCODE = '42501';
    END IF;

    NEW.approval_status := 'pending';
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- Jóváhagyott bejegyzés javítási kérelmének engedélyezése:
  -- az adatmezők változatlanok, csak approved -> pending átmenet.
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

-- A régi policy pending/automatikusan approved állapotot engedett.
-- A rejected rekordot csak a tulajdonosa érheti el UPDATE-re;
-- a trigger a mentés előtt pending állapotba állítja.
DROP POLICY IF EXISTS "MYSHIFT: dolgozó saját függő munkaidejét módosíthatja"
  ON public.organization_work_entries;

CREATE POLICY "MYSHIFT: dolgozó saját függő munkaidejét módosíthatja"
ON public.organization_work_entries
FOR UPDATE
TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND (
    approval_status IN ('pending', 'rejected')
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
