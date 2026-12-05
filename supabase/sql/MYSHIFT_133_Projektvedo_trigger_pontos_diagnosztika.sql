-- MYSHIFT #133 – Projektvédő trigger pontos diagnosztikája
-- Supabase SQL Editor mentési név: MYSHIFT_133_Projektvedo_trigger_pontos_diagnosztika
-- KIZÁRÓLAG OLVASÁSI LEKÉRDEZÉS: nem módosít sémát vagy adatot, nem indít visszaállítást.
-- Cél: a #132 előellenőrzésben blokkoló trigger tényleges katalógusadatait kiolvasni.

SELECT
  trigger_ns.nspname AS table_schema,
  table_class.relname AS table_name,
  trigger_row.tgname AS trigger_name,
  trigger_row.tgenabled AS enabled_state,
  trigger_row.tgtype AS trigger_type_flags,
  (trigger_row.tgtype & 1) = 1 AS is_row_level,
  (trigger_row.tgtype & 2) = 2 AS is_before,
  (trigger_row.tgtype & 16) = 16 AS fires_on_update,
  pg_catalog.pg_get_triggerdef(trigger_row.oid, true) AS actual_trigger_definition,
  function_ns.nspname AS function_schema,
  function_row.proname AS function_name,
  language_row.lanname AS function_language,
  function_row.prosecdef AS is_security_definer,
  function_row.provolatile AS volatility,
  function_row.proconfig AS function_settings,
  pg_catalog.length(function_row.prosrc) AS source_length,
  function_row.prosrc AS actual_function_source,
  pg_catalog.regexp_replace(
    pg_catalog.lower(function_row.prosrc),
    '[[:space:]]+', '', 'g'
  ) AS normalized_function_source,
  pg_catalog.regexp_replace(
    pg_catalog.lower(function_row.prosrc),
    '[[:space:]]+', '', 'g'
  ) =
  'beginifnew.organization_idisdistinctfromold.organization_idthenraiseexception''aprojektnemhelyezhetőátmásikszervezethez.'';endif;returnnew;end;'
    AS matches_expected_source,
  pg_catalog.pg_get_functiondef(function_row.oid) AS actual_full_function_definition
FROM pg_catalog.pg_trigger AS trigger_row
JOIN pg_catalog.pg_class AS table_class
  ON table_class.oid = trigger_row.tgrelid
JOIN pg_catalog.pg_namespace AS trigger_ns
  ON trigger_ns.oid = table_class.relnamespace
JOIN pg_catalog.pg_proc AS function_row
  ON function_row.oid = trigger_row.tgfoid
JOIN pg_catalog.pg_namespace AS function_ns
  ON function_ns.oid = function_row.pronamespace
JOIN pg_catalog.pg_language AS language_row
  ON language_row.oid = function_row.prolang
WHERE trigger_ns.nspname = 'public'
  AND table_class.relname = 'organization_projects'
  AND trigger_row.tgname = 'myshift_guard_project_organization_update'
  AND NOT trigger_row.tgisinternal;
