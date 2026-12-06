-- MYSHIFT 148: céges triggerfüggvények biztonságos végrehajtási kontextusa
-- A triggerfüggvények a restore-context helperhez csak SECURITY DEFINER
-- végrehajtással férhetnek hozzá. Az RLS és az auth.uid()-alapú ellenőrzések
-- változatlanul megmaradnak.

ALTER FUNCTION public.myshift_guard_organization_work_entry_insert()
  SECURITY DEFINER;
ALTER FUNCTION public.myshift_guard_organization_work_entry_insert()
  SET search_path = '';

ALTER FUNCTION public.myshift_guard_organization_work_entry_update()
  SECURITY DEFINER;
ALTER FUNCTION public.myshift_guard_organization_work_entry_update()
  SET search_path = '';

ALTER FUNCTION private.myshift_force_leave_request_approval()
  SECURITY DEFINER;
ALTER FUNCTION private.myshift_force_leave_request_approval()
  SET search_path = '';

ALTER FUNCTION public.myshift_prevent_self_company_role_change()
  SECURITY DEFINER;
ALTER FUNCTION public.myshift_prevent_self_company_role_change()
  SET search_path = '';

-- Ezek kizárólag triggerből futó belső függvények; közvetlen RPC-végrehajtás
-- nem szükséges. A trigger meghívását a PostgreSQL a már létrehozott triggeren
-- keresztül végzi, az alkalmazás szerepkörei nem kapnak közvetlen EXECUTE jogot.
REVOKE ALL ON FUNCTION public.myshift_guard_organization_work_entry_insert()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.myshift_guard_organization_work_entry_update()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.myshift_force_leave_request_approval()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.myshift_prevent_self_company_role_change()
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION public.myshift_guard_organization_work_entry_insert() IS
  'MYSHIFT: belső INSERT trigger; SECURITY DEFINER, üres search_path, auth.uid()-alapú saját bejegyzés és jóváhagyási szabályok.';
COMMENT ON FUNCTION public.myshift_guard_organization_work_entry_update() IS
  'MYSHIFT: belső UPDATE trigger; SECURITY DEFINER, üres search_path, a meglévő munkaidő-jóváhagyási és módosítási korlátozásokkal.';
COMMENT ON FUNCTION private.myshift_force_leave_request_approval() IS
  'MYSHIFT: belső távollét-trigger; SECURITY DEFINER, üres search_path, a szabadság- és betegszabadság-kérelmek kötelező jóváhagyásával.';
COMMENT ON FUNCTION public.myshift_prevent_self_company_role_change() IS
  'MYSHIFT: belső tagsági trigger; SECURITY DEFINER, üres search_path, a saját szerepkör módosításának tiltásával.';

DO $validation$
DECLARE
  v_signature text;
  v_oid regprocedure;
  v_is_definer boolean;
  v_locked_path boolean;
  v_anon_execute boolean;
  v_authenticated_execute boolean;
  v_trigger_count integer;
  v_expected text[] := ARRAY[
    'public.myshift_guard_organization_work_entry_insert()',
    'public.myshift_guard_organization_work_entry_update()',
    'private.myshift_force_leave_request_approval()',
    'public.myshift_prevent_self_company_role_change()'
  ];
BEGIN
  FOREACH v_signature IN ARRAY v_expected LOOP
    v_oid := pg_catalog.to_regprocedure(v_signature);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'Hiányzó MYSHIFT triggerfüggvény: %', v_signature;
    END IF;

    SELECT
      p.prosecdef,
      COALESCE(array_to_string(p.proconfig, ','), '') LIKE '%search_path=""%',
      has_function_privilege('anon', p.oid, 'EXECUTE'),
      has_function_privilege('authenticated', p.oid, 'EXECUTE')
    INTO
      v_is_definer,
      v_locked_path,
      v_anon_execute,
      v_authenticated_execute
    FROM pg_catalog.pg_proc p
    WHERE p.oid = v_oid;

    IF NOT v_is_definer OR NOT v_locked_path THEN
      RAISE EXCEPTION 'Nem biztonságos végrehajtási mód: %', v_signature;
    END IF;

    IF v_anon_execute OR v_authenticated_execute THEN
      RAISE EXCEPTION 'A belső triggerfüggvény közvetlen EXECUTE joga nem lett visszavonva: %', v_signature;
    END IF;

    SELECT count(*)::integer
    INTO v_trigger_count
    FROM pg_catalog.pg_trigger t
    WHERE t.tgfoid = v_oid
      AND NOT t.tgisinternal
      AND t.tgenabled = 'O';

    IF v_trigger_count = 0 THEN
      RAISE EXCEPTION 'A triggerfüggvényhez nem tartozik aktív trigger: %', v_signature;
    END IF;
  END LOOP;
END;
$validation$;
