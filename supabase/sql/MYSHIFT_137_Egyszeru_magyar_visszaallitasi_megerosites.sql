-- MYSHIFT #137 – Egyszerű magyar visszaállítási megerősítő szó
-- Supabase SQL Editor mentési név: MYSHIFT_137_Egyszeru_magyar_visszaallitasi_megerosites
-- A kliens és a szerver ugyanazt a rövid megerősítő szót használja.
-- A platformfőadmin jogosultság-ellenőrzés, mentésvalidálás, előellenőrzés,
-- tranzakciós zárolás és visszagörgetés változatlanul megmarad.

DO $migration$
DECLARE
  v_function_definition text;
  v_old text := 'v_expected_confirmation := ''VISSZAALLITAS:'' || p_organization_id::text;';
  v_new text := 'v_expected_confirmation := ''VISSZAÁLLÍTÁS'';';
  v_signature regprocedure := 'myshift_private.execute_organization_restore_locked(uuid,jsonb,text)'::regprocedure;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(v_signature)
    INTO v_function_definition;

  IF v_function_definition IS NULL THEN
    RAISE EXCEPTION 'A céges visszaállítási motor nem található.';
  END IF;

  IF pg_catalog.position(v_old IN v_function_definition) = 0 THEN
    IF pg_catalog.position(v_new IN v_function_definition) > 0 THEN
      RAISE NOTICE 'A rövid visszaállítási megerősítés már be van állítva.';
      RETURN;
    END IF;
    RAISE EXCEPTION 'A visszaállítási megerősítés várt régi definíciója nem található; módosítás nem történt.';
  END IF;

  v_function_definition := pg_catalog.replace(v_function_definition, v_old, v_new);
  EXECUTE v_function_definition;

  SELECT pg_catalog.pg_get_functiondef(v_signature)
    INTO v_function_definition;

  IF pg_catalog.position(v_new IN v_function_definition) = 0
     OR pg_catalog.position(v_old IN v_function_definition) > 0 THEN
    RAISE EXCEPTION 'A rövid visszaállítási megerősítés ellenőrzése sikertelen.';
  END IF;
END;
$migration$;
