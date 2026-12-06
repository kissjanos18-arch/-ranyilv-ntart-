-- MYSHIFT_163_Ceges_rendszergazda_munkaido_jovahagyasi_jogosultsaga.sql
-- A céges rendszergazda és a legacy admin a saját szervezet teljes munkaidő-jóváhagyási
-- körét kezelheti. Az irodai ügyintéző továbbra is kizárólag olvasási jogosultságú.

CREATE OR REPLACE FUNCTION public.myshift_review_pending_work_entry(p_work_entry_id uuid, p_decision text)
RETURNS public.organization_work_entries
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_entry public.organization_work_entries%ROWTYPE;
  v_result public.organization_work_entries%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'A jóváhagyáshoz be kell jelentkezni.' USING ERRCODE = '42501'; END IF;
  IF p_work_entry_id IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Érvénytelen bejegyzés vagy döntés.' USING ERRCODE = '22023'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.organization_members m
    JOIN public.organization_work_entries e ON e.organization_id=m.organization_id
    WHERE e.id=p_work_entry_id AND m.user_id=auth.uid() AND m.status='active' AND m.role='office_admin'
  ) THEN RAISE EXCEPTION 'Az Irodai ügyintéző megtekintheti a munkaidő-bejegyzéseket, de nem hagyhatja jóvá és nem utasíthatja el azokat.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_entry FROM public.organization_work_entries WHERE id=p_work_entry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'A munkaidő-bejegyzés nem található.' USING ERRCODE = 'P0002'; END IF;
  IF v_entry.approval_status<>'pending' THEN RAISE EXCEPTION 'Ez a bejegyzés már nem vár jóváhagyásra.' USING ERRCODE = '22023'; END IF;
  IF v_entry.user_id=auth.uid() THEN RAISE EXCEPTION 'Saját munkaidő-bejegyzésedet nem hagyhatod jóvá.' USING ERRCODE = '42501'; END IF;
  IF NOT public.myshift_is_org_owner(v_entry.organization_id)
     AND NOT public.myshift_is_org_manager(v_entry.organization_id)
     AND NOT public.myshift_is_group_leader_for_work_entry(v_entry.organization_id,v_entry.user_id)
     AND (v_entry.project_id IS NULL OR NOT public.myshift_is_project_manager(v_entry.project_id))
  THEN RAISE EXCEPTION 'Nincs jogosultságod ennek a munkaidő-bejegyzésnek az elbírálására.' USING ERRCODE = '42501'; END IF;
  UPDATE public.organization_work_entries SET approval_status=p_decision,approved_by=auth.uid(),approved_at=pg_catalog.now(),updated_at=pg_catalog.now()
  WHERE id=v_entry.id RETURNING * INTO v_result;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.myshift_approve_organization_work_entry(p_entry_id uuid,p_decision text)
RETURNS public.organization_work_entries
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_entry public.organization_work_entries%ROWTYPE;
BEGIN
  IF p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Érvénytelen döntés.' USING ERRCODE='22023'; END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Bejelentkezés szükséges.' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_entry FROM public.organization_work_entries WHERE id=p_entry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'A munkaidő-bejegyzés nem található.' USING ERRCODE='P0002'; END IF;
  IF EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id=v_entry.organization_id AND m.user_id=auth.uid() AND m.status='active' AND m.role='office_admin')
  THEN RAISE EXCEPTION 'Az Irodai ügyintéző megtekintheti a munkaidő-bejegyzéseket, de nem hagyhatja jóvá és nem utasíthatja el azokat.' USING ERRCODE='42501'; END IF;
  IF v_entry.user_id=auth.uid() THEN RAISE EXCEPTION 'Saját munkaidő-bejegyzés nem hagyható jóvá.' USING ERRCODE='42501'; END IF;
  IF v_entry.approval_status<>'pending' THEN RAISE EXCEPTION 'Ez a bejegyzés már el lett bírálva.' USING ERRCODE='22023'; END IF;
  IF NOT public.myshift_is_org_owner(v_entry.organization_id) AND NOT public.myshift_is_org_manager(v_entry.organization_id)
     AND (v_entry.project_id IS NULL OR NOT public.myshift_is_project_manager(v_entry.project_id))
  THEN RAISE EXCEPTION 'Nincs jogosultságod ehhez a munkaidő-bejegyzéshez.' USING ERRCODE='42501'; END IF;
  UPDATE public.organization_work_entries SET approval_status=p_decision,approved_by=auth.uid(),approved_at=pg_catalog.now(),updated_at=pg_catalog.now()
  WHERE id=p_entry_id RETURNING * INTO v_entry;
  RETURN v_entry;
END;
$function$;

CREATE OR REPLACE FUNCTION public.myshift_review_work_entry_edit_request(p_request_id uuid,p_decision text)
RETURNS public.organization_work_entry_edit_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_request public.organization_work_entry_edit_requests%ROWTYPE;
  v_entry public.organization_work_entries%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'A döntéshez be kell jelentkezni.' USING ERRCODE='42501'; END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Érvénytelen döntés.' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_request FROM public.organization_work_entry_edit_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'A javítási kérelem nem található.' USING ERRCODE='P0002'; END IF;
  IF v_request.status<>'pending' THEN RAISE EXCEPTION 'Ezt a javítási kérelmet már elbírálták.' USING ERRCODE='22023'; END IF;
  IF v_request.requested_by=auth.uid() THEN RAISE EXCEPTION 'Saját javítási kérelmedet nem bírálhatod el.' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_entry FROM public.organization_work_entries WHERE id=v_request.work_entry_id FOR UPDATE;
  IF NOT FOUND OR v_entry.approval_status<>'approved' OR v_entry.approved_by IS NULL THEN RAISE EXCEPTION 'A bejegyzés már nem vár javítási döntésre.' USING ERRCODE='22023'; END IF;
  IF v_request.organization_id IS DISTINCT FROM v_entry.organization_id OR v_request.requested_by IS DISTINCT FROM v_entry.user_id THEN RAISE EXCEPTION 'A javítási kérelem és a munkaidő-bejegyzés adatai nem egyeznek.' USING ERRCODE='42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id=v_request.organization_id AND m.user_id=auth.uid() AND m.status='active' AND m.role='office_admin')
  THEN RAISE EXCEPTION 'Az Irodai ügyintéző megtekintheti a javítási kérelmeket, de nem bírálhatja el azokat.' USING ERRCODE='42501'; END IF;
  IF NOT public.myshift_is_org_owner(v_request.organization_id)
     AND NOT public.myshift_is_org_manager(v_request.organization_id)
     AND NOT public.myshift_is_group_leader_for_work_entry(v_entry.organization_id,v_entry.user_id)
     AND (v_entry.project_id IS NULL OR NOT public.myshift_is_project_manager(v_entry.project_id))
  THEN RAISE EXCEPTION 'Nincs jogosultságod ehhez a javítási kérelemhez.' USING ERRCODE='42501'; END IF;
  UPDATE public.organization_work_entry_edit_requests SET status=p_decision,reviewed_by=auth.uid(),reviewed_at=pg_catalog.now(),updated_at=pg_catalog.now()
  WHERE id=p_request_id RETURNING * INTO v_request;
  IF p_decision='approved' THEN
    UPDATE public.organization_work_entries SET approval_status='pending',approved_by=NULL,approved_at=NULL,updated_at=pg_catalog.now() WHERE id=v_entry.id;
  END IF;
  RETURN v_request;
END;
$function$;

DROP POLICY IF EXISTS "MYSHIFT: javítási kérelmek olvasása" ON public.organization_work_entry_edit_requests;
CREATE POLICY "MYSHIFT: javítási kérelmek olvasása"
ON public.organization_work_entry_edit_requests FOR SELECT TO authenticated
USING (
  requested_by=(SELECT auth.uid())
  OR public.myshift_is_org_owner(organization_id)
  OR public.myshift_is_org_manager(organization_id)
  OR (work_entry_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.organization_work_entries e
    WHERE e.id=organization_work_entry_edit_requests.work_entry_id
      AND e.organization_id=organization_work_entry_edit_requests.organization_id
      AND ((e.project_id IS NOT NULL AND public.myshift_is_project_manager(e.project_id))
        OR public.myshift_is_group_leader_for_work_entry(e.organization_id,e.user_id))
  ))
);
