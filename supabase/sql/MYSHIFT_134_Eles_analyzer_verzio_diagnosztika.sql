-- MYSHIFT #134 – Az éles adatbázisban telepített visszaállítási elemző ellenőrzése
-- KIZÁRÓLAG OLVASÁSI DIAGNOSZTIKA.
-- Nem módosít adatot, függvényt vagy triggert; nem indít visszaállítást.
-- Supabase SQL Editor mentése: NEM SZÜKSÉGES (ideiglenes diagnosztika).

WITH analyzer AS (
  SELECT
    p.oid,
    n.nspname AS function_schema,
    p.proname AS function_name,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
    l.lanname AS function_language,
    p.provolatile,
    p.prosecdef,
    p.proconfig,
    p.prosrc,
    pg_catalog.pg_get_functiondef(p.oid) AS full_definition
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_catalog.pg_language l ON l.oid = p.prolang
  WHERE p.oid = pg_catalog.to_regprocedure(
    'public.myshift_platform_analyze_organization_backup_restore(uuid,jsonb)'
  )
),
project_guard AS (
  SELECT
    t.tgname AS trigger_name,
    t.tgenabled AS enabled_state,
    t.tgtype AS trigger_type_flags,
    pg_catalog.pg_get_triggerdef(t.oid, true) AS trigger_definition,
    pn.nspname AS function_schema,
    pp.proname AS function_name,
    pp.prosrc AS function_source,
    pg_catalog.regexp_replace(
      pg_catalog.lower(pp.prosrc),
      '[[:space:]]+', '', 'g'
    ) AS normalized_function_source
  FROM pg_catalog.pg_trigger t
  JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
  JOIN pg_catalog.pg_namespace cn ON cn.oid = c.relnamespace
  JOIN pg_catalog.pg_proc pp ON pp.oid = t.tgfoid
  JOIN pg_catalog.pg_namespace pn ON pn.oid = pp.pronamespace
  WHERE cn.nspname = 'public'
    AND c.relname = 'organization_projects'
    AND t.tgname = 'myshift_guard_project_organization_update'
    AND NOT t.tgisinternal
)
SELECT
  'ANALYZER_FUNCTION'::text AS section,
  a.function_schema,
  a.function_name,
  a.identity_arguments,
  a.function_language,
  a.provolatile,
  a.prosecdef,
  a.proconfig,
  pg_catalog.length(a.prosrc) AS source_length,
  (
    pg_catalog.position(
      'v_trigger.table_name = ''organization_projects''' IN a.prosrc
    ) > 0
    AND pg_catalog.position(
      'v_trigger.trigger_name = ''myshift_guard_project_organization_update''' IN a.prosrc
    ) > 0
    AND pg_catalog.position(
      'v_trigger.trigger_function = ''public.myshift_guard_project_organization''' IN a.prosrc
    ) > 0
    AND pg_catalog.position(
      'v_trigger.trigger_function_source' IN a.prosrc
    ) > 0
  ) AS contains_project_trigger_allowlist,
  pg_catalog.position(
    'beginifnew.organization_idisdistinctfromold.organization_idthenraiseexception''aprojektnemhelyezhetőátmásikszervezethez.'';endif;returnnew;end;'
    IN pg_catalog.regexp_replace(pg_catalog.lower(a.prosrc), '[[:space:]]+', '', 'g')
  ) > 0 AS contains_expected_normalized_guard_signature,
  a.full_definition AS actual_analyzer_definition,
  NULL::text AS trigger_name,
  NULL::text AS enabled_state,
  NULL::integer AS trigger_type_flags,
  NULL::text AS trigger_definition,
  NULL::text AS trigger_function_source
FROM analyzer a

UNION ALL

SELECT
  'PROJECT_GUARD_TRIGGER'::text,
  g.function_schema,
  g.function_name,
  NULL::text,
  NULL::text,
  NULL::text,
  NULL::boolean,
  NULL::text[],
  pg_catalog.length(g.function_source),
  NULL::boolean,
  NULL::boolean,
  NULL::text,
  g.trigger_name,
  g.enabled_state::text,
  g.trigger_type_flags::integer,
  g.trigger_definition,
  g.function_source
FROM project_guard g

UNION ALL

SELECT
  'ANALYZER_FUNCTION_NOT_FOUND'::text,
  NULL::text, NULL::text, NULL::text, NULL::text,
  NULL::text, NULL::boolean, NULL::text[], NULL::integer,
  NULL::boolean, NULL::boolean, NULL::text,
  NULL::text, NULL::text, NULL::integer, NULL::text, NULL::text
WHERE NOT EXISTS (SELECT 1 FROM analyzer)

UNION ALL

SELECT
  'PROJECT_GUARD_TRIGGER_NOT_FOUND'::text,
  NULL::text, NULL::text, NULL::text, NULL::text,
  NULL::text, NULL::boolean, NULL::text[], NULL::integer,
  NULL::boolean, NULL::boolean, NULL::text,
  NULL::text, NULL::text, NULL::integer, NULL::text, NULL::text
WHERE NOT EXISTS (SELECT 1 FROM project_guard);
