-- MYSHIFT_170_Ceges_admin_munkaido_jovahagyasi_trigger_osszehangolasa.sql
-- A 163-as jogosultsági bővítés az RPC-kben már engedélyezte a company_admin
-- és legacy admin jóváhagyását. Ez a trigger ugyanazt a szerepkör-ellenőrzést
-- alkalmazza, miközben továbbra is csak a jóváhagyási mezők módosítását engedi.

CREATE OR REPLACE FUNCTION public.myshift_guard_organization_work_entry_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_approval_required boolean;
BEGIN
  IF public.myshift_is_organization_restore_context(OLD.organization_id) THEN
    RETURN NEW;
  END IF;

  -- A vezető által engedélyezett javítási kérelem kizárólag a jóváhagyási
  -- állapotot állíthatja vissza; a bejegyzés tartalma ekkor még nem változhat.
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

  -- A vezetői jóváhagyás/elutasítás csak a státuszt változtathatja.
  -- A company_admin és a legacy admin is megkapta a szervezeti jóváhagyási
  -- jogosultságot a 163-as migrációban; a triggernek ezt is követnie kell.
  IF OLD.approval_status = 'pending'
     AND NEW.approval_status IN ('approved', 'rejected')
     AND OLD.user_id IS DISTINCT FROM auth.uid()
     AND (
       public.myshift_is_org_owner(OLD.organization_id)
       OR public.myshift_is_org_manager(OLD.organization_id)
       OR public.myshift_is_group_leader_for_work_entry(OLD.organization_id, OLD.user_id)
       OR (OLD.project_id IS NOT NULL AND public.myshift_is_project_manager(OLD.project_id))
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
    RAISE EXCEPTION 'Nincs jogosultságod ennek a munkaidő-bejegyzésnek a módosítására.'
      USING ERRCODE = '42501';
  END IF;

  -- Elutasított saját bejegyzés javítása: újra pending, elbírálói mezők nullázva.
  IF OLD.approval_status = 'rejected' THEN
    IF NEW.approval_status IS DISTINCT FROM 'pending'
       OR NEW.approved_by IS NOT NULL
       OR NEW.approved_at IS NOT NULL
       OR NEW.id IS DISTINCT FROM OLD.id
       OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NOT public.myshift_is_active_org_member(OLD.organization_id, auth.uid()) THEN
      RAISE EXCEPTION 'Az elutasított bejegyzés csak változatlan projekt-hozzárendeléssel, új jóváhagyásra küldhető vissza.'
        USING ERRCODE = '42501';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.approval_status <> 'pending' THEN
    SELECT o.work_approval_required
      INTO v_approval_required
      FROM public.organizations o
     WHERE o.id = OLD.organization_id;

    IF OLD.approval_status <> 'approved'
       OR OLD.approved_by IS NOT NULL
       OR v_approval_required IS DISTINCT FROM false THEN
      RAISE EXCEPTION 'Csak függőben lévő bejegyzés, illetve kikapcsolt jóváhagyás mellett automatikusan jóváhagyott saját bejegyzés módosítható.'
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
     OR NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    RAISE EXCEPTION 'A bejegyzés védett adatai és projekt-hozzárendelése nem módosíthatók.'
      USING ERRCODE = '42501';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;
