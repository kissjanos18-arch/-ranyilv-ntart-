-- MYSHIFT #115 – Céges visszaállítás sémaszerkezeti audit
-- Supabase SQL Editor mentési név: MYSHIFT_115_Ceges_visszaallitas_schemaszerkezeti_audit
--
-- KIZÁRÓLAG OLVASÁSI LEKÉRDEZÉS.
-- Nem hoz létre/módosít/töröl adatbázis-objektumot vagy adatot.
-- A visszaállítás biztonságos megtervezéséhez kiolvassa a mentésben szereplő
-- 15 tábla oszlopait, elsődleges/egyedi kulcsait, idegen kulcsait és triggerjeit.
-- A kimenet nem tartalmaz rekordadatokat, személyes adatot vagy mentésfájlt.

WITH expected(table_name, sort_order) AS (
  VALUES
    ('organization_members', 1),
    ('organization_invitations', 2),
    ('organization_work_entries', 3),
    ('organization_work_entry_edit_requests', 4),
    ('organization_projects', 5),
    ('organization_project_members', 6),
    ('organization_work_groups', 7),
    ('organization_drives', 8),
    ('organization_drive_sessions', 9),
    ('organization_drive_gps_points', 10),
    ('organization_vehicles', 11),
    ('organization_payroll_settings', 12),
    ('organization_payroll_monthly_adjustments', 13),
    ('organization_notifications', 14),
    ('organization_audit_log', 15)
),
tables AS (
  SELECT
    e.sort_order,
    e.table_name,
    c.oid AS table_oid
  FROM expected e
  LEFT JOIN pg_catalog.pg_class c
    ON c.relname = e.table_name
   AND c.relnamespace = 'public'::regnamespace
   AND c.relkind IN ('r', 'p')
),
details AS (
  SELECT
    t.sort_order,
    t.table_name,
    CASE WHEN t.table_oid IS NULL THEN false ELSE true END AS exists,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'name', a.attname,
          'type', pg_catalog.format_type(a.atttypid, a.atttypmod),
          'nullable', NOT a.attnotnull,
          'default', pg_catalog.pg_get_expr(ad.adbin, ad.adrelid)
        )
        ORDER BY a.attnum
      )
      FROM pg_catalog.pg_attribute a
      LEFT JOIN pg_catalog.pg_attrdef ad
        ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
      WHERE a.attrelid = t.table_oid
        AND a.attnum > 0
        AND NOT a.attisdropped
    ), '[]'::jsonb) AS columns,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'name', con.conname,
          'columns', (
            SELECT jsonb_agg(a.attname ORDER BY k.ordinality)
            FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ordinality)
            JOIN pg_catalog.pg_attribute a
              ON a.attrelid = con.conrelid AND a.attnum = k.attnum
          )
        )
        ORDER BY con.conname
      )
      FROM pg_catalog.pg_constraint con
      WHERE con.conrelid = t.table_oid
        AND con.contype = 'p'
    ), '[]'::jsonb) AS primary_keys,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'name', con.conname,
          'type', CASE con.contype WHEN 'u' THEN 'unique' WHEN 'x' THEN 'exclusion' END,
          'columns', (
            SELECT jsonb_agg(a.attname ORDER BY k.ordinality)
            FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ordinality)
            JOIN pg_catalog.pg_attribute a
              ON a.attrelid = con.conrelid AND a.attnum = k.attnum
          ),
          'definition', pg_catalog.pg_get_constraintdef(con.oid)
        )
        ORDER BY con.conname
      )
      FROM pg_catalog.pg_constraint con
      WHERE con.conrelid = t.table_oid
        AND con.contype IN ('u', 'x')
    ), '[]'::jsonb) AS unique_constraints,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'name', con.conname,
          'columns', (
            SELECT jsonb_agg(a.attname ORDER BY k.ordinality)
            FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ordinality)
            JOIN pg_catalog.pg_attribute a
              ON a.attrelid = con.conrelid AND a.attnum = k.attnum
          ),
          'references_table', rn.nspname || '.' || rc.relname,
          'references_columns', (
            SELECT jsonb_agg(ra.attname ORDER BY k.ordinality)
            FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ordinality)
            JOIN pg_catalog.pg_attribute ra
              ON ra.attrelid = con.confrelid AND ra.attnum = k.attnum
          ),
          'on_delete', con.confdeltype
        )
        ORDER BY con.conname
      )
      FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_class rc ON rc.oid = con.confrelid
      JOIN pg_catalog.pg_namespace rn ON rn.oid = rc.relnamespace
      WHERE con.conrelid = t.table_oid
        AND con.contype = 'f'
    ), '[]'::jsonb) AS foreign_keys,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'name', i.relname,
          'definition', pg_catalog.pg_get_indexdef(i.oid)
        )
        ORDER BY i.relname
      )
      FROM pg_catalog.pg_index ix
      JOIN pg_catalog.pg_class i ON i.oid = ix.indexrelid
      WHERE ix.indrelid = t.table_oid
        AND ix.indisunique
        AND NOT ix.indisprimary
        AND ix.indislive
    ), '[]'::jsonb) AS unique_indexes,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'name', tr.tgname,
          'timing_and_events', pg_catalog.pg_get_triggerdef(tr.oid),
          'function', pn.nspname || '.' || p.proname
        )
        ORDER BY tr.tgname
      )
      FROM pg_catalog.pg_trigger tr
      JOIN pg_catalog.pg_proc p ON p.oid = tr.tgfoid
      JOIN pg_catalog.pg_namespace pn ON pn.oid = p.pronamespace
      WHERE tr.tgrelid = t.table_oid
        AND NOT tr.tgisinternal
    ), '[]'::jsonb) AS triggers
  FROM tables t
)
SELECT jsonb_build_object(
  'audit', 'MYSHIFT_COMPANY_RESTORE_SCHEMA_AUDIT',
  'read_only', true,
  'generated_at', now(),
  'tables', COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'table', table_name,
        'exists', exists,
        'columns', columns,
        'primary_keys', primary_keys,
        'unique_constraints', unique_constraints,
        'unique_indexes', unique_indexes,
        'foreign_keys', foreign_keys,
        'triggers', triggers
      )
      ORDER BY sort_order
    ),
    '[]'::jsonb
  )
) AS myshift_restore_schema_audit
FROM details;
