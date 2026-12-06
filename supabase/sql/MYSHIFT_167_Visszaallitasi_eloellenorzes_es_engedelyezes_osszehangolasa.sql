-- MYSHIFT 167 – Céges visszaállítási előellenőrzés és végrehajtási kapu összehangolása
-- Supabase SQL Editor mentési név: MYSHIFT_167_Visszaallitasi_eloellenorzes_es_engedelyezes_osszehangolasa
-- A tranzakciós visszaállítás már engedélyezett (#126); a régi, kizárólag előellenőrzést jelző metaadatok elavultak.
-- A visszaállítás továbbra is csak platformfőadminnak, sikeres preflight után, tranzakciósan érhető el.

DO $migration$
DECLARE
  v_readiness_signature regprocedure := 'public.myshift_platform_check_organization_restore_readiness(uuid,jsonb)'::regprocedure;
  v_engine_signature regprocedure := 'myshift_private.execute_organization_restore_locked(uuid,jsonb,text)'::regprocedure;
  v_readiness_definition text;
  v_engine_definition text;
  v_old_notice text := $old$
    pg_catalog.jsonb_build_object(
      'code','restore_not_enabled',
      'message','Ez kizárólag előzetes ellenőrzés. A tényleges visszaállító művelet külön, későbbi jóváhagyott fejlesztésben készül el.'
    )
$old$;
  v_new_notice text := $new$
    pg_catalog.jsonb_build_object(
      'code','restore_transactional_enabled',
      'message','A tranzakciós visszaállítás engedélyezett, ha az előellenőrzés minden blokkoló nélkül lezárul.'
    )
$new$;
  v_old_gate text := $oldgate$OR COALESCE((v_readiness ->> 'restore_available')::boolean, false) IS TRUE THEN$oldgate$;
  v_new_gate text := $newgate$OR COALESCE((v_readiness ->> 'restore_available')::boolean, false) IS NOT TRUE
     OR COALESCE((v_readiness ->> 'ready_for_restore')::boolean, false) IS NOT TRUE THEN$newgate$;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(v_readiness_signature) INTO v_readiness_definition;
  SELECT pg_catalog.pg_get_functiondef(v_engine_signature) INTO v_engine_definition;

  IF v_readiness_definition IS NULL OR v_engine_definition IS NULL THEN
    RAISE EXCEPTION 'A visszaállítási előellenőrző vagy a tranzakciós motor nem található.';
  END IF;

  IF pg_catalog.strpos(v_readiness_definition, v_old_notice) > 0 THEN
    v_readiness_definition := pg_catalog.replace(v_readiness_definition, v_old_notice, v_new_notice);
  ELSIF pg_catalog.strpos(v_readiness_definition, v_new_notice) = 0 THEN
    RAISE EXCEPTION 'A visszaállítási tájékoztató várt definíciója nem található; módosítás nem történt.';
  END IF;

  IF pg_catalog.strpos(v_readiness_definition, '''ready_for_restore'', false') > 0 THEN
    v_readiness_definition := pg_catalog.replace(v_readiness_definition, '''ready_for_restore'', false', '''ready_for_restore'', v_preflight_passed');
  ELSIF pg_catalog.strpos(v_readiness_definition, '''ready_for_restore'', v_preflight_passed') = 0 THEN
    RAISE EXCEPTION 'A ready_for_restore mező várt definíciója nem található.';
  END IF;

  IF pg_catalog.strpos(v_readiness_definition, '''restore_available'', false') > 0 THEN
    v_readiness_definition := pg_catalog.replace(v_readiness_definition, '''restore_available'', false', '''restore_available'', true');
  ELSIF pg_catalog.strpos(v_readiness_definition, '''restore_available'', true') = 0 THEN
    RAISE EXCEPTION 'A restore_available mező várt definíciója nem található.';
  END IF;

  IF pg_catalog.strpos(v_engine_definition, v_old_gate) > 0 THEN
    v_engine_definition := pg_catalog.replace(v_engine_definition, v_old_gate, v_new_gate);
  ELSIF pg_catalog.strpos(v_engine_definition, v_new_gate) = 0 THEN
    RAISE EXCEPTION 'A tranzakciós visszaállítás végrehajtási kapujának várt definíciója nem található.';
  END IF;

  EXECUTE v_readiness_definition;
  EXECUTE v_engine_definition;

  COMMENT ON FUNCTION public.myshift_platform_check_organization_restore_readiness(uuid,jsonb) IS
    'MYSHIFT: platformfőadmin számára olvasási előellenőrzés. A visszaállítási képességet restore_available, a konkrét mentés végrehajthatóságát ready_for_restore jelzi; a végrehajtás csak sikeres preflight után engedélyezett.';

  IF pg_catalog.strpos(pg_catalog.pg_get_functiondef(v_readiness_signature), '''ready_for_restore'', v_preflight_passed') = 0
     OR pg_catalog.strpos(pg_catalog.pg_get_functiondef(v_readiness_signature), '''restore_available'', true') = 0
     OR pg_catalog.strpos(pg_catalog.pg_get_functiondef(v_engine_signature), v_new_gate) = 0 THEN
    RAISE EXCEPTION 'A visszaállítási metaadatok és a szerveroldali végrehajtási kapu utóellenőrzése sikertelen.';
  END IF;
END;
$migration$;
