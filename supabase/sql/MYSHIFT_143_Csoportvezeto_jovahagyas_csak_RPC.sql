-- MYSHIFT #143 – A Csoportvezető jóváhagyása kizárólag ellenőrzött RPC-n keresztül
-- SQL Editor mentési név: MYSHIFT_143_Csoportvezeto_jovahagyas_csak_RPC
--
-- A korábbi RLS UPDATE policy lehetővé tette, hogy a Csoportvezető
-- a saját munkacsoportja függő bejegyzéseinek jóváhagyásakor más mezőket
-- (pl. dátumot, időpontot, kategóriát, megjegyzést) is átírjon.
--
-- A felület már a myshift_review_pending_work_entry RPC-t használja.
-- Ez a SECURITY DEFINER függvény ellenőrzi a csoportvezetői scope-ot,
-- és kizárólag a jóváhagyási állapot mezőit módosítja.
-- A dolgozó saját bejegyzéseinek meglévő UPDATE szabálya változatlan marad.

BEGIN;

DO $validation$
DECLARE
  v_function_oid regprocedure;
  v_function_definition text;
  v_function_owner text;
  v_owner_bypasses_rls boolean;
  v_is_security_definer boolean;
  v_search_path_is_locked boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    WHERE c.oid = 'public.organization_work_entries'::regclass
      AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'A munkaidő-bejegyzések RLS-védelme nem aktív.';
  END IF;

  v_function_oid := to_regprocedure('public.myshift_review_pending_work_entry(uuid,text)');
  IF v_function_oid IS NULL THEN
    RAISE EXCEPTION 'Hiányzik a jóváhagyást végző myshift_review_pending_work_entry(uuid,text) RPC.';
  END IF;

  SELECT
    p.prosecdef,
    pg_get_userbyid(p.proowner),
    r.rolbypassrls,
    COALESCE(array_to_string(p.proconfig, ','), '') LIKE '%search_path=""%'
  INTO
    v_is_security_definer,
    v_function_owner,
    v_owner_bypasses_rls,
    v_search_path_is_locked
  FROM pg_proc p
  JOIN pg_roles r ON r.rolname = pg_get_userbyid(p.proowner)
  WHERE p.oid = v_function_oid;

  v_function_definition := pg_get_functiondef(v_function_oid);

  IF NOT v_is_security_definer OR NOT v_owner_bypasses_rls OR NOT v_search_path_is_locked THEN
    RAISE EXCEPTION 'A jóváhagyó RPC biztonságos SECURITY DEFINER / search_path beállítása nem igazolható.';
  END IF;

  IF position('myshift_is_group_leader_for_work_entry' IN v_function_definition) = 0
     OR position('SET approval_status = p_decision' IN v_function_definition) = 0
     OR position('approved_by = auth.uid()' IN v_function_definition) = 0 THEN
    RAISE EXCEPTION 'A jóváhagyó RPC elvárt csoportkör- vagy döntésellenőrzése nem található.';
  END IF;
END;
$validation$;

-- Csak a kockázatos, csoportvezetői közvetlen UPDATE policy-t távolítjuk el.
-- A dolgozó saját bejegyzéseinek módosítási policy-je és az adminisztrátori
-- szabályok érintetlenek maradnak.
DROP POLICY IF EXISTS "MYSHIFT: csoportvezető saját csoportjának függő munkaidej"
  ON public.organization_work_entries;

DO $validation$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'organization_work_entries'
      AND policyname = 'MYSHIFT: csoportvezető saját csoportjának függő munkaidej'
  ) THEN
    RAISE EXCEPTION 'A közvetlen csoportvezetői UPDATE policy továbbra is létezik.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'organization_work_entries'
      AND cmd = 'UPDATE'
      AND policyname = 'MYSHIFT: dolgozó saját függő munkaidejét módosíthatja'
  ) THEN
    RAISE EXCEPTION 'A dolgozó saját munkaidejének UPDATE policy-je hiányzik; a migrációt visszagörgetjük.';
  END IF;
END;
$validation$;

COMMIT;
