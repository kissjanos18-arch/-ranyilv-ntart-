-- MYSHIFT 201: Csoportvezetői munkaidő-jóváhagyás saját munkacsoporton belül
-- A csoportvezető csak aktív, saját munkacsoportjába tartozó másik tag
-- függőben lévő bejegyzését hagyhatja jóvá vagy utasíthatja el.
-- A meglévő tulajdonosi, cégvezetői és projektvezetői jogosultságok változatlanok.

CREATE OR REPLACE FUNCTION public.myshift_approve_organization_work_entry(p_entry_id uuid, p_decision text)
 RETURNS public.organization_work_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_entry public.organization_work_entries%ROWTYPE;
BEGIN
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Érvénytelen döntés.' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Bejelentkezés szükséges.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_entry
  FROM public.organization_work_entries
  WHERE id = p_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A munkaidő-bejegyzés nem található.' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = v_entry.organization_id
      AND m.user_id = auth.uid()
      AND m.status = 'active'
      AND m.role = 'office_admin'
  ) THEN
    RAISE EXCEPTION 'Az Irodai ügyintéző megtekintheti a munkaidő-bejegyzéseket, de nem hagyhatja jóvá és nem utasíthatja el azokat.'
      USING ERRCODE = '42501';
  END IF;

  IF v_entry.user_id = auth.uid() THEN
    RAISE EXCEPTION 'Saját munkaidő-bejegyzés nem hagyható jóvá.' USING ERRCODE = '42501';
  END IF;
  IF v_entry.approval_status <> 'pending' THEN
    RAISE EXCEPTION 'Ez a bejegyzés már el lett bírálva.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.myshift_is_org_owner(v_entry.organization_id)
     AND NOT public.myshift_is_org_manager(v_entry.organization_id)
     AND (v_entry.project_id IS NULL OR NOT public.myshift_is_project_manager(v_entry.project_id))
     AND NOT public.myshift_is_group_leader_for_work_entry(v_entry.organization_id, v_entry.user_id) THEN
    RAISE EXCEPTION 'Nincs jogosultságod ehhez a munkaidő-bejegyzéshez.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.organization_work_entries
  SET approval_status = p_decision,
      approved_by = auth.uid(),
      approved_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = p_entry_id
  RETURNING * INTO v_entry;
  RETURN v_entry;
END;
$function$;
