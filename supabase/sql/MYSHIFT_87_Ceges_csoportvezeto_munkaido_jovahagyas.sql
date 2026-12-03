-- MYSHIFT #87 – Csoportvezető saját munkacsoporthoz kötött munkaidő-jóváhagyása
CREATE OR REPLACE FUNCTION public.myshift_is_group_leader_for_work_entry(p_organization_id uuid,p_target_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $function$
 SELECT auth.uid() IS NOT NULL AND p_target_user_id IS NOT NULL AND p_target_user_id <> auth.uid()
 AND EXISTS (SELECT 1 FROM public.organization_members leader
 JOIN public.organization_members target ON target.organization_id=leader.organization_id AND target.work_group_id=leader.work_group_id
 WHERE leader.organization_id=p_organization_id AND leader.user_id=auth.uid() AND leader.status='active'
 AND leader.role='group_leader' AND leader.work_group_id IS NOT NULL
 AND target.user_id=p_target_user_id AND target.status='active');
$function$;
REVOKE ALL ON FUNCTION public.myshift_is_group_leader_for_work_entry(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.myshift_is_group_leader_for_work_entry(uuid,uuid) TO authenticated;

DROP POLICY IF EXISTS "MYSHIFT: csoportvezető saját csoportjának munkaidejét olvashatja" ON public.organization_work_entries;
CREATE POLICY "MYSHIFT: csoportvezető saját csoportjának munkaidejét olvashatja"
ON public.organization_work_entries FOR SELECT TO authenticated
USING (public.myshift_is_group_leader_for_work_entry(organization_id,user_id));

DROP POLICY IF EXISTS "MYSHIFT: csoportvezető saját csoportjának függő munkaidejét bírálhatja el" ON public.organization_work_entries;
CREATE POLICY "MYSHIFT: csoportvezető saját csoportjának függő munkaidejét bírálhatja el"
ON public.organization_work_entries FOR UPDATE TO authenticated
USING (approval_status='pending' AND public.myshift_is_group_leader_for_work_entry(organization_id,user_id))
WITH CHECK (approval_status IN ('approved','rejected') AND public.myshift_is_group_leader_for_work_entry(organization_id,user_id));

CREATE OR REPLACE FUNCTION public.myshift_review_pending_work_entry(p_work_entry_id uuid,p_decision text)
RETURNS public.organization_work_entries LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_entry public.organization_work_entries%ROWTYPE; v_result public.organization_work_entries%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'A jóváhagyáshoz be kell jelentkezni.' USING ERRCODE='42501'; END IF;
 IF p_work_entry_id IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Érvénytelen bejegyzés vagy döntés.' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_entry FROM public.organization_work_entries WHERE id=p_work_entry_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'A munkaidő-bejegyzés nem található.' USING ERRCODE='P0002'; END IF;
 IF v_entry.approval_status<>'pending' THEN RAISE EXCEPTION 'Ez a bejegyzés már nem vár jóváhagyásra.' USING ERRCODE='22023'; END IF;
 IF v_entry.user_id=auth.uid() THEN RAISE EXCEPTION 'Saját munkaidő-bejegyzésedet nem hagyhatod jóvá.' USING ERRCODE='42501'; END IF;
 IF NOT public.myshift_is_org_owner(v_entry.organization_id)
 AND NOT public.myshift_is_group_leader_for_work_entry(v_entry.organization_id,v_entry.user_id)
 AND (v_entry.project_id IS NULL OR NOT public.myshift_is_project_manager(v_entry.project_id)) THEN
 RAISE EXCEPTION 'Nincs jogosultságod ennek a munkaidő-bejegyzésnek az elbírálására.' USING ERRCODE='42501'; END IF;
 UPDATE public.organization_work_entries SET approval_status=p_decision,approved_by=auth.uid(),approved_at=now(),updated_at=now()
 WHERE id=v_entry.id RETURNING * INTO v_result;
 RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.myshift_review_pending_work_entry(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.myshift_review_pending_work_entry(uuid,text) TO authenticated;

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
       OR public.myshift_is_group_leader_for_work_entry(OLD.organization_id, OLD.user_id)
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

COMMENT ON FUNCTION public.myshift_is_group_leader_for_work_entry(uuid,uuid) IS
'MYSHIFT: a bejelentkezett aktív Csoportvezető és a célzott aktív dolgozó ugyanahhoz a munkacsoporthoz tartozik.';
