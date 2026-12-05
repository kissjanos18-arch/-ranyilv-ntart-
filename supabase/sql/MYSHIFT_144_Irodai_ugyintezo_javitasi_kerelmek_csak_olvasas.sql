-- MYSHIFT #144 – Az Irodai ügyintéző csak olvashatja a javítási kérelmeket
-- SQL Editor mentési név: MYSHIFT_144_Irodai_ugyintezo_javitasi_kerelmek_csak_olvasas
--
-- A munkaidő-jóváhagyó RPC már külön tiltja az Irodai ügyintéző jóváhagyási
-- lehetőségét. Ugyanezt a szerveroldali tiltást a javítási kérelmek elbírálására
-- is érvényesítjük, hogy a UI elrejtése önmagában ne legyen biztonsági határ.
-- A dolgozó saját kérelmének beküldése és az arra jogosult vezetők döntése megmarad.

BEGIN;

CREATE OR REPLACE FUNCTION public.myshift_review_work_entry_edit_request(
  p_request_id uuid,
  p_decision text
)
RETURNS public.organization_work_entry_edit_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_request public.organization_work_entry_edit_requests%ROWTYPE;
  v_entry public.organization_work_entries%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'A döntéshez be kell jelentkezni.'
      USING ERRCODE = '42501';
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Érvénytelen döntés.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_request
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

  SELECT *
  INTO v_entry
  FROM public.organization_work_entries
  WHERE id = v_request.work_entry_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_entry.approval_status <> 'approved'
     OR v_entry.approved_by IS NULL THEN
    RAISE EXCEPTION 'A bejegyzés már nem vár javítási döntésre.'
      USING ERRCODE = '22023';
  END IF;

  IF v_request.organization_id IS DISTINCT FROM v_entry.organization_id
     OR v_request.requested_by IS DISTINCT FROM v_entry.user_id THEN
    RAISE EXCEPTION 'A javítási kérelem és a munkaidő-bejegyzés adatai nem egyeznek.'
      USING ERRCODE = '42501';
  END IF;

  -- Az Irodai ügyintéző bér- és munkaidőadatokat olvashat,
  -- de javítási kérelmet sem hagyhat jóvá vagy utasíthat el.
  IF EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = v_request.organization_id
      AND m.user_id = auth.uid()
      AND m.status = 'active'
      AND m.role = 'office_admin'
  ) THEN
    RAISE EXCEPTION 'Az Irodai ügyintéző megtekintheti a javítási kérelmeket, de nem bírálhatja el azokat.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.myshift_is_org_owner(v_request.organization_id)
     AND NOT public.myshift_is_group_leader_for_work_entry(v_entry.organization_id, v_entry.user_id)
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

DO $validation$
DECLARE
  v_function_oid regprocedure;
  v_definition text;
  v_is_security_definer boolean;
  v_search_path_locked boolean;
  v_authenticated_can_execute boolean;
BEGIN
  v_function_oid := to_regprocedure(
    'public.myshift_review_work_entry_edit_request(uuid,text)'
  );

  IF v_function_oid IS NULL THEN
    RAISE EXCEPTION 'A javítási kérelmek elbíráló RPC-je nem található.';
  END IF;

  SELECT
    p.prosecdef,
    COALESCE(array_to_string(p.proconfig, ','), '') LIKE '%search_path=""%',
    has_function_privilege('authenticated', p.oid, 'EXECUTE')
  INTO
    v_is_security_definer,
    v_search_path_locked,
    v_authenticated_can_execute
  FROM pg_proc p
  WHERE p.oid = v_function_oid;

  v_definition := pg_get_functiondef(v_function_oid);

  IF NOT v_is_security_definer OR NOT v_search_path_locked THEN
    RAISE EXCEPTION 'A javítási RPC SECURITY DEFINER / üres search_path beállítása nem megfelelő.';
  END IF;

  IF NOT v_authenticated_can_execute THEN
    RAISE EXCEPTION 'Az authenticated szerepkör EXECUTE jogosultsága hiányzik.';
  END IF;

  IF position('m.role = ''office_admin''' IN v_definition) = 0
     OR position('p_decision IS NULL' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Az Irodai ügyintéző tiltása vagy a döntésparaméter validációja hiányzik.';
  END IF;
END;
$validation$;


DROP POLICY IF EXISTS "MYSHIFT: irodai ügyintéző olvashatja a javítási kérelmeket"
  ON public.organization_work_entry_edit_requests;
CREATE POLICY "MYSHIFT: irodai ügyintéző olvashatja a javítási kérelmeket"
  ON public.organization_work_entry_edit_requests
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.organization_id = organization_work_entry_edit_requests.organization_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
        AND m.role = 'office_admin'
    )
  );
DO $validation$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'organization_work_entry_edit_requests'
      AND policyname = 'MYSHIFT: irodai ügyintéző olvashatja a javítási kérelmeket'
      AND cmd = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'Az irodai ügyintéző olvasási policy nem jött létre.';
  END IF;
END;
$validation$;
COMMIT;
