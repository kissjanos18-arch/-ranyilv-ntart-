-- MYSHIFT #132 – Céges visszaállítási előellenőrzés felismerési javítása
-- Supabase SQL Editor mentési név: MYSHIFT_132_Ceges_visszaallitas_felismeresi_javitasa
-- Kizárólag a már telepített előellenőrző függvény két hibás felismerési feltételét javítja.
-- Nem módosít üzleti adatot, és nem indít visszaállítást.

DO $patch$
DECLARE
  v_definition text;
  v_patched_definition text;
  v_old_index text := $old_index$
         AND pg_catalog.array_length(v_index_columns, 1) = 2
         AND v_index_columns[1] = 'organization_id'
         AND v_index_columns[2] IS NULL
  $old_index$;
  v_new_index text := $new_index$
         AND v_index.indnkeyatts = 2
         AND v_index_columns[1] = 'organization_id'
  $new_index$;
  v_old_project_expr text := $old_project_expr$
         AND pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.lower(v_index.index_definition), '[[:space:]]+', '', 'g'), 'lower(trim(name))') > 0
  $old_project_expr$;
  v_new_project_expr text := $new_project_expr$
         AND (
           pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.lower(v_index.index_definition), '[[:space:]]+', '', 'g'), 'lower(trim(name))') > 0
           OR pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.lower(v_index.index_definition), '[[:space:]]+', '', 'g'), 'lower(btrim(name))') > 0
           OR pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.lower(v_index.index_definition), '[[:space:]]+', '', 'g'), 'lower(trim(bothfromname))') > 0
         )
  $new_project_expr$;
  v_old_vehicle_expr text := $old_vehicle_expr$
         AND pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.lower(v_index.index_definition), '[[:space:]]+', '', 'g'), 'lower(trim(plate))') > 0
  $old_vehicle_expr$;
  v_new_vehicle_expr text := $new_vehicle_expr$
         AND (
           pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.lower(v_index.index_definition), '[[:space:]]+', '', 'g'), 'lower(trim(plate))') > 0
           OR pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.lower(v_index.index_definition), '[[:space:]]+', '', 'g'), 'lower(btrim(plate))') > 0
           OR pg_catalog.strpos(pg_catalog.regexp_replace(pg_catalog.lower(v_index.index_definition), '[[:space:]]+', '', 'g'), 'lower(trim(bothfromplate))') > 0
         )
  $new_vehicle_expr$;
  v_old_trigger text := $old_trigger$
= 'beginifnew.organization_idisdistinctfromold.organization_idthenraiseexception''a projekt nem helyezhetőátmásikszervezethez.'';endif;returnnew;end;'
  $old_trigger$;
  v_new_trigger text := $new_trigger$
= 'beginifnew.organization_idisdistinctfromold.organization_idthenraiseexception''aprojektnemhelyezhetőátmásikszervezethez.'';endif;returnnew;end;'
  $new_trigger$;
  v_index_hits integer;
  v_trigger_hits integer;\n  v_project_expr_hits integer;\n  v_vehicle_expr_hits integer;
BEGIN
  SELECT pg_catalog.pg_get_functiondef(
    'public.myshift_platform_analyze_organization_backup_restore(uuid,jsonb)'::pg_catalog.regprocedure
  )
  INTO v_definition;

  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'A céges visszaállítás előellenőrző függvénye nem található.'
      USING ERRCODE = '55000';
  END IF;

  v_index_hits :=
    (pg_catalog.length(v_definition) -
     pg_catalog.length(pg_catalog.replace(v_definition, v_old_index, '')))
    / pg_catalog.length(v_old_index);

  v_trigger_hits :=
    (pg_catalog.length(v_definition) -
     pg_catalog.length(pg_catalog.replace(v_definition, v_old_trigger, '')))
    / pg_catalog.length(v_old_trigger);

  v_project_expr_hits :=
    (pg_catalog.length(v_definition) -
     pg_catalog.length(pg_catalog.replace(v_definition, v_old_project_expr, '')))
    / pg_catalog.length(v_old_project_expr);

  v_vehicle_expr_hits :=
    (pg_catalog.length(v_definition) -
     pg_catalog.length(pg_catalog.replace(v_definition, v_old_vehicle_expr, '')))
    / pg_catalog.length(v_old_vehicle_expr);

  IF v_index_hits <> 3 OR v_trigger_hits <> 1 OR v_project_expr_hits <> 1 OR v_vehicle_expr_hits <> 1 THEN
    RAISE EXCEPTION
      'A felismerési javítás nem alkalmazható biztonságosan. Kulcsfeltételek: %, trigger: %, projektkifejezés: %, járműkifejezés: %. Nem történt módosítás.',
      v_index_hits, v_trigger_hits, v_project_expr_hits, v_vehicle_expr_hits
      USING ERRCODE = '55000';
  END IF;

  v_patched_definition := pg_catalog.replace(v_definition, v_old_index, v_new_index);\n  v_patched_definition := pg_catalog.replace(v_patched_definition, v_old_project_expr, v_new_project_expr);\n  v_patched_definition := pg_catalog.replace(v_patched_definition, v_old_vehicle_expr, v_new_vehicle_expr);
  v_patched_definition := pg_catalog.replace(v_patched_definition, v_old_trigger, v_new_trigger);

  IF pg_catalog.strpos(v_patched_definition, v_old_index) > 0
     OR pg_catalog.strpos(v_patched_definition, v_old_project_expr) > 0
     OR pg_catalog.strpos(v_patched_definition, v_old_vehicle_expr) > 0
     OR pg_catalog.strpos(v_patched_definition, v_old_trigger) > 0 THEN
    RAISE EXCEPTION 'A javítás után régi felismerési feltétel maradt. Nem történt módosítás.'
      USING ERRCODE = '55000';
  END IF;

  EXECUTE v_patched_definition;
END;
$patch$;
