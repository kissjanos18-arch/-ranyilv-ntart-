-- MYSHIFT_180_Biztonsagos_munkaido_jovahagyasi_RPC.sql
-- A kliens csak a döntés sikerét kapja vissza; teljes munkaidő-rekordot nem.
-- A régi, teljes sort visszaadó RPC-k authenticated hívását lezárjuk.

CREATE OR REPLACE FUNCTION public.myshift_review_pending_work_entry_safe(
  p_work_entry_id uuid,
  p_decision text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_entry public.organization_work_entries%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'A jóváhagyáshoz be kell jelentkezni.' USING ERRCODE = '42501';
  END IF;

  IF p_work_entry_id IS NULL OR p_decision IS NULL
     OR p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Érvénytelen bejegyzés vagy döntés.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.organization_members AS m
    JOIN public.organization_work_entries AS e
      ON e.organization_id = m.organization_id
    WHERE e.id = p_work_entry_id
      AND m.user_id = auth.uid()
      AND m.status = 'active'
      AND m.role = 'office_admin'
  ) THEN
    RAISE EXCEPTION 'Az Irodai ügyintéző megtekintheti a munkaidő-bejegyzéseket, de nem hagyhatja jóvá és nem utasíthatja el azokat.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_entry
  FROM public.organization_work_entries
  WHERE id = p_work_entry_id
  FOR UPDATE;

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
     AND NOT public.myshift_is_org_manager(v_entry.organization_id)
     AND NOT public.myshift_is_group_leader_for_work_entry(v_entry.organization_id, v_entry.user_id)
     AND (v_entry.project_id IS NULL OR NOT public.myshift_is_project_manager(v_entry.project_id)) THEN
    RAISE EXCEPTION 'Nincs jogosultságod ennek a munkaidő-bejegyzésnek az elbírálására.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.organization_work_entries
  SET approval_status = p_decision,
      approved_by = auth.uid(),
      approved_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE id = v_entry.id;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_review_pending_work_entry_safe(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_review_pending_work_entry_safe(uuid, text)
  TO authenticated, service_role;

-- A régi RPC-k teljes organization_work_entries sort adnak vissza.
REVOKE EXECUTE ON FUNCTION public.myshift_review_pending_work_entry(uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.myshift_approve_organization_work_entry(uuid, text)
  FROM PUBLIC, anon, authenticated;
