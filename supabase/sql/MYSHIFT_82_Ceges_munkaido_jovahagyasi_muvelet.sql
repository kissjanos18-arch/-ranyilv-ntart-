-- MYSHIFT #82 – Céges munkaidő-jóváhagyási művelet
-- Szerveroldali jogosultság-ellenőrzés; saját bejegyzés nem hagyható jóvá.

CREATE OR REPLACE FUNCTION public.myshift_review_pending_work_entry(
  p_work_entry_id uuid,
  p_decision text
)
RETURNS public.organization_work_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_entry public.organization_work_entries%ROWTYPE;
  v_result public.organization_work_entries%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'A jóváhagyáshoz be kell jelentkezni.' USING ERRCODE = '42501';
  END IF;
  IF p_work_entry_id IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Érvénytelen bejegyzés vagy döntés.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_entry FROM public.organization_work_entries
  WHERE id = p_work_entry_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A munkaidő-bejegyzés nem található.' USING ERRCODE = 'P0002';
  END IF;
  IF v_entry.approval_status <> 'pending' THEN
    RAISE EXCEPTION 'Ez a bejegyzés már nem vár jóváhagyásra.' USING ERRCODE = '22023';
  END IF;
  IF v_entry.user_id = auth.uid() THEN
    RAISE EXCEPTION 'Saját munkaidő-bejegyzésedet nem hagyhatod jóvá.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.myshift_is_org_owner(v_entry.organization_id)
     AND (v_entry.project_id IS NULL OR NOT public.myshift_is_project_manager(v_entry.project_id)) THEN
    RAISE EXCEPTION 'Nincs jogosultságod ennek a munkaidő-bejegyzésnek az elbírálására.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.organization_work_entries
  SET approval_status = p_decision, approved_by = auth.uid(), approved_at = now(), updated_at = now()
  WHERE id = v_entry.id
  RETURNING * INTO v_result;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_review_pending_work_entry(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_review_pending_work_entry(uuid, text) TO authenticated;

COMMENT ON FUNCTION public.myshift_review_pending_work_entry(uuid, text) IS
  'MYSHIFT: függő céges munkaidő-bejegyzés jóváhagyása vagy elutasítása; cégvezető vagy az érintett projekt projektfelelőse, saját bejegyzés nem.';
