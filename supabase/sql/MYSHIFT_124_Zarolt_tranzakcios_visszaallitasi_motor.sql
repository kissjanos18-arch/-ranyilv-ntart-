-- MYSHIFT #124 – Zárolt, tranzakciós céges visszaállító motor
-- Supabase SQL Editor mentési név: MYSHIFT_124_Zarolt_tranzakcios_visszaallitasi_motor
--
-- FONTOS: ez a migráció csak előkészíti a belső végrehajtó motort.
-- A függvény szándékosan NEM kap EXECUTE jogosultságot az authenticated szerepkörnek,
-- nincs publikus wrapper és a felület sem kínál visszaállítási gombot.
-- Éles használat előtt külön integrációs teszt és engedélyező migráció szükséges.
--
-- Elvek:
-- - platformfőadmin + pontos, szervezethez kötött megerősítő szöveg;
-- - legfeljebb 24 órás, teljesen validált mentés;
-- - minden érintett tábla írási zárolása és szervezeti advisory lock;
-- - a tényleges FK-függőségekből dinamikusan számított szülő-gyermek sorrend;
-- - körkörös/önhivatkozó FK esetén biztonságos megszakítás;
-- - egyetlen PostgreSQL tranzakció, hiba esetén teljes rollback;
-- - csak azonos PK-val egyező sorok frissülnek, hiányzók beszúródnak;
-- - semmilyen rekord nem törlődik;
-- - meghívók (token_hash hiányzik) és audit log importja kimarad;
-- - a meglévő trigger-kontekstus kezeli a kilométeróra/értesítés mellékhatásokat.

-- Migrációs sémaőr: ne települjön a belső motor olyan adatbázisra,
-- amelynek a 13 visszaállítandó táblája nem felel meg az elvárt PK/scope modellnek.
DO $schema_guard$
DECLARE
  v_table text;
  v_pk_count integer;
  v_pk_name text;
  v_has_org_scope boolean;
  v_expected text[] := ARRAY[
    'organization_members',
    'organization_work_entries',
    'organization_work_entry_edit_requests',
    'organization_projects',
    'organization_project_members',
    'organization_work_groups',
    'organization_drives',
    'organization_drive_sessions',
    'organization_drive_gps_points',
    'organization_vehicles',
    'organization_payroll_settings',
    'organization_payroll_monthly_adjustments',
    'organization_notifications'
  ];
BEGIN
  IF pg_catalog.to_regprocedure('myshift_private.begin_organization_restore_context(uuid)') IS NULL
     OR pg_catalog.to_regprocedure('public.myshift_platform_validate_organization_backup(jsonb)') IS NULL
     OR pg_catalog.to_regprocedure('public.myshift_platform_check_organization_restore_readiness(uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'A visszaállítás előfeltétel-függvényei hiányoznak. Előbb a #114, #120–#123 SQL-migrációkat kell telepíteni.'
      USING ERRCODE = '55000';
  END IF;

  FOREACH v_table IN ARRAY v_expected LOOP
    IF pg_catalog.to_regclass('public.' || v_table) IS NULL THEN
      RAISE EXCEPTION 'A visszaállításhoz szükséges tábla hiányzik: %.', v_table
        USING ERRCODE = '55000';
    END IF;

    SELECT
      pg_catalog.count(*)::integer,
      pg_catalog.max(attribute_row.attname)
    INTO v_pk_count, v_pk_name
    FROM pg_catalog.pg_constraint AS constraint_row
    JOIN pg_catalog.pg_attribute AS attribute_row
      ON attribute_row.attrelid = constraint_row.conrelid
     AND attribute_row.attnum = constraint_row.conkey[1]
    WHERE constraint_row.contype = 'p'
      AND constraint_row.conrelid = pg_catalog.to_regclass('public.' || v_table);

    IF v_pk_count <> 1 OR v_pk_name <> 'id' THEN
      RAISE EXCEPTION 'A(z) % tábla elsődleges kulcsa nem egyetlen id oszlop.', v_table
        USING ERRCODE = '55000';
    END IF;

    IF v_table = 'organization_drive_gps_points' THEN
      SELECT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_constraint AS fk
        JOIN pg_catalog.pg_class AS source_table ON source_table.oid = fk.conrelid
        JOIN pg_catalog.pg_namespace AS source_ns ON source_ns.oid = source_table.relnamespace
        JOIN pg_catalog.pg_class AS target_table ON target_table.oid = fk.confrelid
        JOIN pg_catalog.pg_namespace AS target_ns ON target_ns.oid = target_table.relnamespace
        JOIN pg_catalog.pg_attribute AS target_column
          ON target_column.attrelid = fk.confrelid
         AND target_column.attnum = fk.confkey[1]
        WHERE fk.contype = 'f'
          AND source_ns.nspname = 'public'
          AND source_table.relname = v_table
          AND target_ns.nspname = 'public'
          AND target_table.relname = 'organization_drive_sessions'
          AND pg_catalog.array_length(fk.conkey, 1) = 1
          AND pg_catalog.array_length(fk.confkey, 1) = 1
          AND target_column.attname = 'id'
      )
      INTO v_has_org_scope;
    ELSE
      SELECT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_attribute
        WHERE attrelid = pg_catalog.to_regclass('public.' || v_table)
          AND attname = 'organization_id'
          AND attnum > 0
          AND NOT attisdropped
      )
      INTO v_has_org_scope;
    END IF;

    IF NOT v_has_org_scope THEN
      RAISE EXCEPTION 'A(z) % tábla szervezeti hatóköre nem igazolható.', v_table
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF NOT (
    SELECT pg_catalog.bool_and(required_column.column_name IS NOT NULL)
    FROM (VALUES
      ('organization_id'),
      ('actor_user_id'),
      ('table_name'),
      ('record_id'),
      ('operation'),
      ('old_data'),
      ('new_data')
    ) AS required(required_name)
    LEFT JOIN LATERAL (
      SELECT attribute_row.attname AS column_name
      FROM pg_catalog.pg_attribute AS attribute_row
      WHERE attribute_row.attrelid = 'public.organization_audit_log'::regclass
        AND attribute_row.attname = required.required_name
        AND attribute_row.attnum > 0
        AND NOT attribute_row.attisdropped
    ) AS required_column ON true
  ) THEN
    RAISE EXCEPTION 'A műveleti napló sémája nem tartalmazza a RESTORE eseményhez szükséges oszlopokat.'
      USING ERRCODE = '55000';
  END IF;
END;
$schema_guard$;

-- A GPS-pontok szervezeti hatókörét a vezetési munkameneten keresztül vizsgáljuk.
CREATE OR REPLACE FUNCTION public.myshift_platform_analyze_organization_backup_restore(
  p_organization_id uuid,
  p_backup jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $restore_preflight$
DECLARE
  v_expected_tables text[] := ARRAY[
    'organization_members',
    'organization_invitations',
    'organization_work_entries',
    'organization_work_entry_edit_requests',
    'organization_projects',
    'organization_project_members',
    'organization_work_groups',
    'organization_drives',
    'organization_drive_sessions',
    'organization_drive_gps_points',
    'organization_vehicles',
    'organization_payroll_settings',
    'organization_payroll_monthly_adjustments',
    'organization_notifications',
    'organization_audit_log'
  ];
  v_validation jsonb;
  v_table text;
  v_invalid_org_rows bigint;
  v_gps_session_fk text;
  v_rows jsonb;
  v_backup_count bigint;
  v_current_count bigint;
  v_matched_count bigint;
  v_unique_index_count integer;
  v_tables_result jsonb := '[]'::jsonb;
  v_auth_refs jsonb := '[]'::jsonb;
  v_internal_fk_refs jsonb := '[]'::jsonb;
  v_total_internal_fk_missing bigint := 0;
  v_fk record;
  v_missing_count bigint;
  v_total_insert bigint := 0;
  v_total_update bigint := 0;
  v_total_extra bigint := 0;
  v_total_auth_missing bigint := 0;
  v_index record;
  v_col text;
  v_index_columns text[];
  v_index_condition text;
  v_backup_condition text;
  v_index_group_columns text;
  v_current_conflicts bigint;
  v_backup_duplicates bigint;
  v_unique_results jsonb := '[]'::jsonb;
  v_table_unique_review_count integer;
  v_table_unique_analyzed_count integer;
  v_composite_fk_audit jsonb := '[]'::jsonb;
  v_trigger_audit jsonb := '[]'::jsonb;
  v_composite_fk_count integer := 0;
  v_trigger_count integer := 0;
  v_trigger_total integer := 0;
  v_trigger_safe_count integer := 0;
  v_trigger_safe boolean := false;
  v_trigger record;
  v_col_index integer;
  v_pair_condition text;
  v_backup_pair_condition text;
  v_all_nonnull_condition text;
  v_any_nonnull_condition text;
  v_any_null_condition text;
  v_target_scope text;
  v_source_scope text;
  v_backup_target_check text;
  v_source_required_condition text;
  v_invalid_partial_null_condition text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'Az ütközéselemzés kizárólag a MYSHIFT platformfőadmin számára engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'A vállalkozás azonosítója kötelező.'
      USING ERRCODE = '22023';
  END IF;

  v_validation := public.myshift_platform_validate_organization_backup(p_backup);
  IF v_validation ->> 'valid' IS DISTINCT FROM 'true'
     OR (v_validation ->> 'organization_id')::uuid IS DISTINCT FROM p_organization_id THEN
    RAISE EXCEPTION 'A mentés nem érvényes, vagy nem ehhez a vállalkozáshoz tartozik.'
      USING ERRCODE = '22023';
  END IF;

  SELECT source_column.attname
    INTO v_gps_session_fk
  FROM pg_catalog.pg_constraint AS fk
  JOIN pg_catalog.pg_class AS source_table ON source_table.oid = fk.conrelid
  JOIN pg_catalog.pg_namespace AS source_ns ON source_ns.oid = source_table.relnamespace
  JOIN pg_catalog.pg_class AS target_table ON target_table.oid = fk.confrelid
  JOIN pg_catalog.pg_namespace AS target_ns ON target_ns.oid = target_table.relnamespace
  JOIN pg_catalog.pg_attribute AS source_column
    ON source_column.attrelid = fk.conrelid AND source_column.attnum = fk.conkey[1]
  JOIN pg_catalog.pg_attribute AS target_column
    ON target_column.attrelid = fk.confrelid AND target_column.attnum = fk.confkey[1]
  WHERE fk.contype = 'f'
    AND source_ns.nspname = 'public'
    AND source_table.relname = 'organization_drive_gps_points'
    AND target_ns.nspname = 'public'
    AND target_table.relname = 'organization_drive_sessions'
    AND pg_catalog.array_length(fk.conkey, 1) = 1
    AND pg_catalog.array_length(fk.confkey, 1) = 1
    AND target_column.attname = 'id';

  IF v_gps_session_fk IS NULL THEN
    RAISE EXCEPTION 'A GPS-pontok szervezeti hatóköre nem igazolható.'
      USING ERRCODE = '55000';
  END IF;

  FOREACH v_table IN ARRAY v_expected_tables LOOP
    v_rows := p_backup -> 'tables' -> v_table;
    v_backup_count := pg_catalog.jsonb_array_length(v_rows);

    -- A mentés oszlopkészletének pontosan illeszkednie kell a jelenlegi sémához.
    -- A token_hash az egyetlen szándékosan kihagyott oszlop a meghívóknál.
    EXECUTE pg_catalog.format(
      'SELECT count(*)
       FROM pg_catalog.jsonb_array_elements($1) AS r(row_data)
       WHERE EXISTS (
         SELECT 1
         FROM pg_catalog.jsonb_object_keys(r.row_data) AS supplied(key_name)
         WHERE NOT EXISTS (
           SELECT 1
           FROM pg_catalog.pg_attribute AS a
           WHERE a.attrelid = pg_catalog.to_regclass(''public.%I'')
             AND a.attnum > 0
             AND NOT a.attisdropped
             AND a.attname = supplied.key_name
             AND NOT ($2 = ''organization_invitations'' AND a.attname = ''token_hash'')
         )
       )
       OR EXISTS (
         SELECT 1
         FROM pg_catalog.pg_attribute AS a
         WHERE a.attrelid = pg_catalog.to_regclass(''public.%I'')
           AND a.attnum > 0
           AND NOT a.attisdropped
           AND NOT ($2 = ''organization_invitations'' AND a.attname = ''token_hash'')
           AND NOT (r.row_data ? a.attname)
       )',
      v_table, v_table
    )
    INTO v_invalid_org_rows
    USING v_rows, v_table;

    IF v_invalid_org_rows > 0 THEN
      RAISE EXCEPTION 'A(z) % mentés mezőkészlete nem egyezik a jelenlegi adatbázis-sémával.', v_table
        USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_array_elements(v_rows) AS r(row_data)
      GROUP BY r.row_data ->> 'id'
      HAVING r.row_data ->> 'id' IS NULL OR pg_catalog.count(*) > 1
    ) THEN
      RAISE EXCEPTION 'A(z) % mentés hiányzó vagy duplikált rekordazonosítót tartalmaz.', v_table
        USING ERRCODE = '22023';
    END IF;

    IF v_table = 'organization_drive_gps_points' THEN
      EXECUTE pg_catalog.format(
        'SELECT count(*)
         FROM pg_catalog.jsonb_array_elements($1) AS r(row_data)
         CROSS JOIN LATERAL pg_catalog.jsonb_populate_record(NULL::public.organization_drive_gps_points, r.row_data) AS b
         LEFT JOIN public.organization_drive_sessions AS session_row
           ON session_row.id = b.%I
          AND session_row.organization_id = $2
         WHERE pg_catalog.jsonb_typeof(r.row_data) IS DISTINCT FROM ''object''
            OR b.id IS NULL
            OR session_row.id IS NULL',
        v_gps_session_fk
      )
      INTO v_missing_count
      USING v_rows, p_organization_id;

      IF v_missing_count > 0 THEN
        RAISE EXCEPTION 'A GPS-pont mentése hibás rekordot vagy másik vállalkozáshoz tartozó munkamenetet tartalmaz.'
          USING ERRCODE = '22023';
      END IF;

      EXECUTE pg_catalog.format(
        'SELECT count(*)
         FROM public.organization_drive_gps_points AS t
         JOIN public.organization_drive_sessions AS session_row
           ON session_row.id = t.%I
          AND session_row.organization_id = $1',
        v_gps_session_fk
      )
      INTO v_current_count
      USING p_organization_id;

      EXECUTE pg_catalog.format(
        'SELECT count(*)
         FROM public.organization_drive_gps_points AS t
         JOIN public.organization_drive_sessions AS session_row
           ON session_row.id = t.%I
          AND session_row.organization_id = $1
         WHERE EXISTS (
           SELECT 1 FROM pg_catalog.jsonb_array_elements($2) AS r(row_data)
           WHERE r.row_data ->> ''id'' = t.id::text
         )',
        v_gps_session_fk
      )
      INTO v_matched_count
      USING p_organization_id, v_rows;
    ELSE
      IF EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_array_elements(v_rows) AS r(row_data)
        WHERE pg_catalog.jsonb_typeof(r.row_data) IS DISTINCT FROM 'object'
           OR r.row_data ->> 'id' IS NULL
           OR r.row_data ->> 'organization_id' IS DISTINCT FROM p_organization_id::text
      ) THEN
        RAISE EXCEPTION 'A mentés % táblája hibás rekordot vagy eltérő vállalkozás-azonosítót tartalmaz.', v_table
          USING ERRCODE = '22023';
      END IF;

      EXECUTE pg_catalog.format(
        'SELECT count(*) FROM public.%I t WHERE t.organization_id = $1',
        v_table
      )
      INTO v_current_count
      USING p_organization_id;

      EXECUTE pg_catalog.format(
        'SELECT count(*) FROM public.%I t
         WHERE t.organization_id = $1
           AND EXISTS (
             SELECT 1
             FROM pg_catalog.jsonb_array_elements($2) AS r(row_data)
             WHERE r.row_data ->> ''id'' = t.id::text
           )',
        v_table
      )
      INTO v_matched_count
      USING p_organization_id, v_rows;
    END IF;

    SELECT pg_catalog.count(*)::integer
      INTO v_unique_index_count
    FROM pg_catalog.pg_index i
    WHERE i.indrelid = pg_catalog.to_regclass('public.' || v_table)
      AND i.indisunique
      AND NOT i.indisprimary
      AND i.indislive;

    v_table_unique_review_count := 0;
    v_table_unique_analyzed_count := 0;

    IF v_table = 'organization_drive_gps_points' AND v_unique_index_count > 0 THEN
      v_table_unique_review_count := v_unique_index_count;
      v_unique_results := v_unique_results || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'table_name', v_table,
          'analyzable', false,
          'manual_review_required', true,
          'manual_review_reason', 'gps_session_scoped_unique_indexes_require_review'
        )
      );
    END IF;

    FOR v_index IN
      SELECT
        index_class.relname AS index_name,
        pg_catalog.pg_get_expr(index_data.indpred, index_data.indrelid) AS predicate,
        index_data.indnkeyatts,
        pg_catalog.array_agg(attribute.attname ORDER BY key_column.ordinality)
          FILTER (WHERE key_column.ordinality <= index_data.indnkeyatts) AS key_columns,
        pg_catalog.bool_and(
          COALESCE(attribute.attnum > 0 AND attribute.attnotnull, false)
        ) FILTER (WHERE key_column.ordinality <= index_data.indnkeyatts) AS simple_not_null_columns
      FROM pg_catalog.pg_index index_data
      JOIN pg_catalog.pg_class index_class ON index_class.oid = index_data.indexrelid
      CROSS JOIN LATERAL pg_catalog.unnest(index_data.indkey::smallint[])
        WITH ORDINALITY AS key_column(attnum, ordinality)
      LEFT JOIN pg_catalog.pg_attribute attribute
        ON attribute.attrelid = index_data.indrelid
       AND attribute.attnum = key_column.attnum
      WHERE index_data.indrelid = pg_catalog.to_regclass('public.' || v_table)
        AND index_data.indisunique
        AND NOT index_data.indisprimary
        AND index_data.indislive
        AND v_table <> 'organization_drive_gps_points'
      GROUP BY index_class.relname, index_data.indpred, index_data.indrelid,
               index_data.indnkeyatts
    LOOP
      v_index_columns := v_index.key_columns;
      v_index_condition := '';
      v_backup_condition := '';
      v_index_group_columns := '';
      v_current_conflicts := 0;
      v_backup_duplicates := 0;

      IF v_index.predicate IS NULL
         AND COALESCE(v_index.simple_not_null_columns, false)
         AND COALESCE(pg_catalog.array_length(v_index_columns, 1), 0) > 0 THEN
        FOREACH v_col IN ARRAY v_index_columns LOOP
          IF v_index_condition <> '' THEN
            v_index_condition := v_index_condition || ' AND ';
            v_index_group_columns := v_index_group_columns || ', ';
          END IF;
          v_index_condition := v_index_condition ||
            pg_catalog.format('target.%I IS NOT DISTINCT FROM b.%I', v_col, v_col);
          v_backup_condition := v_backup_condition ||
            pg_catalog.format('b.%I IS NOT NULL', v_col);
          v_index_group_columns := v_index_group_columns || pg_catalog.format('b.%I', v_col);
        END LOOP;

        EXECUTE pg_catalog.format(
          'SELECT count(*)
           FROM pg_catalog.jsonb_array_elements($1) AS r(row_data)
           CROSS JOIN LATERAL pg_catalog.jsonb_populate_record(NULL::public.%I, r.row_data) AS b
           WHERE b.organization_id = $2
             AND NOT EXISTS (
               SELECT 1 FROM public.%I existing_id
               WHERE existing_id.organization_id = $2
                 AND existing_id.id::text = r.row_data ->> ''id''
             )
             AND EXISTS (
               SELECT 1
               FROM public.%I target
               WHERE target.organization_id = $2
                 AND target.id::text IS DISTINCT FROM r.row_data ->> ''id''
                 AND %s
             )',
          v_table, v_table, v_table, v_index_condition
        )
        INTO v_current_conflicts
        USING v_rows, p_organization_id;

        EXECUTE pg_catalog.format(
          'SELECT COALESCE(sum(duplicate_group.record_count - 1), 0)
           FROM (
             SELECT count(*) AS record_count
             FROM pg_catalog.jsonb_array_elements($1) AS r(row_data)
             CROSS JOIN LATERAL pg_catalog.jsonb_populate_record(NULL::public.%I, r.row_data) AS b
             WHERE b.organization_id = $2
               AND NOT EXISTS (
                 SELECT 1 FROM public.%I existing_id
                 WHERE existing_id.organization_id = $2
                   AND existing_id.id::text = r.row_data ->> ''id''
               )
               AND %s
             GROUP BY %s
             HAVING count(DISTINCT b.id) > 1
           ) AS duplicate_group',
          v_table, v_table, v_backup_condition,
          v_index_group_columns
        )
        INTO v_backup_duplicates
        USING v_rows, p_organization_id;

        v_table_unique_analyzed_count := v_table_unique_analyzed_count + 1;
        IF v_current_conflicts > 0 OR v_backup_duplicates > 0 THEN
          v_table_unique_review_count := v_table_unique_review_count + 1;
        END IF;

        v_unique_results := v_unique_results || pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'table_name', v_table,
            'index_name', v_index.index_name,
            'columns', v_index_columns,
            'analyzable', true,
            'current_conflicts', v_current_conflicts,
            'backup_duplicate_records', v_backup_duplicates,
            'manual_review_required', (v_current_conflicts > 0 OR v_backup_duplicates > 0)
          )
        );
      ELSE
        v_table_unique_review_count := v_table_unique_review_count + 1;
        v_unique_results := v_unique_results || pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'table_name', v_table,
            'index_name', v_index.index_name,
            'columns', COALESCE(pg_catalog.to_jsonb(v_index_columns), '[]'::jsonb),
            'analyzable', false,
            'current_conflicts', null,
            'backup_duplicate_records', null,
            'manual_review_required', true,
            'manual_review_reason',
              CASE
                WHEN v_index.predicate IS NOT NULL THEN 'partial_unique_index'
                WHEN NOT COALESCE(v_index.simple_not_null_columns, false) THEN 'expression_or_nullable_key'
                ELSE 'unsupported_unique_index_definition'
              END
          )
        );
      END IF;
    END LOOP;

    v_total_insert := v_total_insert + CASE
      WHEN v_table = 'organization_invitations' THEN 0
      ELSE v_backup_count - v_matched_count
    END;
    v_total_update := v_total_update + CASE
      WHEN v_table IN ('organization_invitations', 'organization_audit_log') THEN 0
      ELSE v_matched_count
    END;
    v_total_extra := v_total_extra + (v_current_count - v_matched_count);

    v_tables_result := v_tables_result || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'table_name', v_table,
        'backup_records', v_backup_count,
        'current_records', v_current_count,
        'matched_primary_keys', v_matched_count,
        'would_insert', CASE
          WHEN v_table = 'organization_invitations' THEN 0
          ELSE v_backup_count - v_matched_count
        END,
        'would_update', CASE
          WHEN v_table IN ('organization_invitations', 'organization_audit_log') THEN 0
          ELSE v_matched_count
        END,
        'current_extra_records', v_current_count - v_matched_count,
        'unique_index_count', v_unique_index_count,
        'unique_indexes_analyzed', v_table_unique_analyzed_count,
        'unique_indexes_requiring_review', v_table_unique_review_count,
        'unique_key_review_required', (v_table_unique_review_count > 0),
        'restore_policy',
          CASE
            WHEN v_table = 'organization_invitations' THEN 'skip_token_hash_not_exported'
            WHEN v_table = 'organization_audit_log' THEN 'append_only_review_required'
            ELSE 'merge_by_primary_key'
          END
      )
    );
  END LOOP;

  -- Minden érintett idegen kulcsot oszloponként, a sorrend megtartásával ellenőrzünk.
  -- Ez kezeli az egy- és többoszlopos (összetett) FK-kat is.
  FOR v_fk IN
    SELECT
      c.conname AS constraint_name,
      c.confmatchtype AS match_type,
      src.relname AS source_table,
      dst_ns.nspname AS target_schema,
      dst.relname AS target_table,
      pg_catalog.array_agg(src_col.attname ORDER BY key_pair.ordinality) AS source_columns,
      pg_catalog.array_agg(dst_col.attname ORDER BY key_pair.ordinality) AS target_columns,
      pg_catalog.count(*)::integer AS column_count
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class src ON src.oid = c.conrelid
    JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src.relnamespace
    JOIN pg_catalog.pg_class dst ON dst.oid = c.confrelid
    JOIN pg_catalog.pg_namespace dst_ns ON dst_ns.oid = dst.relnamespace
    CROSS JOIN LATERAL pg_catalog.unnest(c.conkey)
      WITH ORDINALITY AS key_pair(source_attnum, ordinality)
    JOIN LATERAL pg_catalog.unnest(c.confkey)
      WITH ORDINALITY AS target_pair(target_attnum, ordinality)
      ON target_pair.ordinality = key_pair.ordinality
    JOIN pg_catalog.pg_attribute src_col
      ON src_col.attrelid = c.conrelid AND src_col.attnum = key_pair.source_attnum
    JOIN pg_catalog.pg_attribute dst_col
      ON dst_col.attrelid = c.confrelid AND dst_col.attnum = target_pair.target_attnum
    WHERE c.contype = 'f'
      AND src_ns.nspname = 'public'
      AND src.relname = ANY(v_expected_tables)
      AND (
        dst_ns.nspname = 'auth' AND dst.relname = 'users'
        OR dst_ns.nspname = 'public'
      )
    GROUP BY c.conname, c.confmatchtype, src.relname, dst_ns.nspname, dst.relname
    ORDER BY src.relname, c.conname
  LOOP
    v_pair_condition := '';
    v_backup_pair_condition := '';
    v_all_nonnull_condition := '';
    v_any_nonnull_condition := '';
    v_any_null_condition := '';
    v_current_conflicts := 0;
    v_backup_duplicates := 0;

    FOR v_col_index IN 1..v_fk.column_count LOOP
      IF v_col_index > 1 THEN
        v_pair_condition := v_pair_condition || ' AND ';
        v_backup_pair_condition := v_backup_pair_condition || ' AND ';
        v_all_nonnull_condition := v_all_nonnull_condition || ' AND ';
        v_any_nonnull_condition := v_any_nonnull_condition || ' OR ';
        v_any_null_condition := v_any_null_condition || ' OR ';
      END IF;

      v_pair_condition := v_pair_condition || pg_catalog.format(
        'target.%I IS NOT DISTINCT FROM source_row.%I',
        v_fk.target_columns[v_col_index], v_fk.source_columns[v_col_index]
      );
      v_backup_pair_condition := v_backup_pair_condition || pg_catalog.format(
        'target_backup.%I IS NOT DISTINCT FROM source_row.%I',
        v_fk.target_columns[v_col_index], v_fk.source_columns[v_col_index]
      );
      v_all_nonnull_condition := v_all_nonnull_condition || pg_catalog.format(
        'source_row.%I IS NOT NULL', v_fk.source_columns[v_col_index]
      );
      v_any_nonnull_condition := v_any_nonnull_condition || pg_catalog.format(
        'source_row.%I IS NOT NULL', v_fk.source_columns[v_col_index]
      );
      v_any_null_condition := v_any_null_condition || pg_catalog.format(
        'source_row.%I IS NULL', v_fk.source_columns[v_col_index]
      );
    END LOOP;

    v_target_scope := '';
    IF v_fk.target_schema = 'public'
       AND v_fk.target_table = ANY(v_expected_tables) THEN
      IF v_fk.target_table = 'organization_drive_gps_points' THEN
        v_target_scope := pg_catalog.format(
          ' AND EXISTS (
              SELECT 1 FROM public.organization_drive_sessions AS target_scope_session
              WHERE target_scope_session.id = target.%I
                AND target_scope_session.organization_id = $2
            )',
          v_gps_session_fk
        );
      ELSE
        v_target_scope := ' AND target.organization_id = $2';
      END IF;
    END IF;

    v_backup_target_check := '';
    IF v_fk.target_schema = 'public'
       AND v_fk.target_table = ANY(v_expected_tables) THEN
      IF v_fk.target_table = 'organization_drive_gps_points' THEN
        v_backup_target_check := pg_catalog.format(
          ' AND NOT EXISTS (
              SELECT 1
              FROM pg_catalog.jsonb_array_elements($3) AS target_rows(row_data)
              CROSS JOIN LATERAL pg_catalog.jsonb_populate_record(NULL::public.%I, target_rows.row_data) AS target_backup
              JOIN public.organization_drive_sessions AS target_backup_session
                ON target_backup_session.id = target_backup.%I
               AND target_backup_session.organization_id = $2
              WHERE %s
            )',
          v_fk.target_table, v_gps_session_fk, v_backup_pair_condition
        );
      ELSE
        v_backup_target_check := pg_catalog.format(
          ' AND NOT EXISTS (
              SELECT 1
              FROM pg_catalog.jsonb_array_elements($3) AS target_rows(row_data)
              CROSS JOIN LATERAL pg_catalog.jsonb_populate_record(NULL::public.%I, target_rows.row_data) AS target_backup
              WHERE target_backup.organization_id = $2
                AND %s
            )',
          v_fk.target_table, v_backup_pair_condition
        );
      END IF;
    END IF;

    IF v_fk.source_table = 'organization_drive_gps_points' THEN
      v_source_scope := pg_catalog.format(
        'EXISTS (
           SELECT 1 FROM public.organization_drive_sessions AS source_scope_session
           WHERE source_scope_session.id = source_row.%I
             AND source_scope_session.organization_id = $2
         )',
        v_gps_session_fk
      );
    ELSE
      v_source_scope := 'source_row.organization_id = $2';
    END IF;

    v_source_required_condition := CASE
      WHEN v_fk.match_type = 'f' THEN
        '(' || v_any_nonnull_condition || ')'
      ELSE
        v_all_nonnull_condition
    END;

    v_invalid_partial_null_condition := CASE
      WHEN v_fk.match_type = 'f' AND v_fk.column_count > 1 THEN
        '((' || v_any_nonnull_condition || ') AND (' || v_any_null_condition || '))'
      ELSE
        'false'
    END;

    EXECUTE pg_catalog.format(
      'SELECT count(*)
       FROM pg_catalog.jsonb_array_elements($1) AS source_rows(row_data)
       CROSS JOIN LATERAL pg_catalog.jsonb_populate_record(NULL::public.%I, source_rows.row_data) AS source_row
       WHERE %s
         AND %s
         AND (
           %s
           OR (
             %s
             AND NOT EXISTS (
               SELECT 1
               FROM %I.%I AS target
               WHERE %s%s
             )%s
           )
         )',
      v_fk.source_table,
      v_source_scope,
      v_source_required_condition,
      v_invalid_partial_null_condition,
      v_all_nonnull_condition,
      v_fk.target_schema,
      v_fk.target_table,
      v_pair_condition,
      v_target_scope,
      v_backup_target_check
    )
    INTO v_missing_count
    USING p_backup -> 'tables' -> v_fk.source_table,
          p_organization_id,
          CASE
            WHEN v_fk.target_schema = 'public'
             AND v_fk.target_table = ANY(v_expected_tables)
            THEN p_backup -> 'tables' -> v_fk.target_table
            ELSE '[]'::jsonb
          END;

    IF v_fk.target_schema = 'auth' AND v_fk.target_table = 'users' THEN
      v_total_auth_missing := v_total_auth_missing + v_missing_count;
      v_auth_refs := v_auth_refs || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'constraint_name', v_fk.constraint_name,
          'table_name', v_fk.source_table,
          'column_name', v_fk.source_columns[1],
          'columns', pg_catalog.to_jsonb(v_fk.source_columns),
          'references_table', v_fk.target_table,
          'references_columns', pg_catalog.to_jsonb(v_fk.target_columns),
          'missing_auth_users', v_missing_count,
          'is_composite', (v_fk.column_count > 1)
        )
      );
    ELSE
      v_total_internal_fk_missing := v_total_internal_fk_missing + v_missing_count;
      v_internal_fk_refs := v_internal_fk_refs || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'constraint_name', v_fk.constraint_name,
          'table_name', v_fk.source_table,
          'column_name', v_fk.source_columns[1],
          'columns', pg_catalog.to_jsonb(v_fk.source_columns),
          'references_table', v_fk.target_table,
          'references_column', v_fk.target_columns[1],
          'references_columns', pg_catalog.to_jsonb(v_fk.target_columns),
          'missing_references', v_missing_count,
          'is_composite', (v_fk.column_count > 1)
        )
      );
    END IF;

    IF v_fk.column_count > 1 THEN
      v_composite_fk_audit := v_composite_fk_audit || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'constraint_name', v_fk.constraint_name,
          'table_name', v_fk.source_table,
          'columns', pg_catalog.to_jsonb(v_fk.source_columns),
          'references_schema', v_fk.target_schema,
          'references_table', v_fk.target_table,
          'references_columns', pg_catalog.to_jsonb(v_fk.target_columns),
          'missing_references', v_missing_count,
          'analyzable', true,
          'manual_review_required', (v_missing_count > 0)
        )
      );
      IF v_missing_count > 0 THEN
        v_composite_fk_count := v_composite_fk_count + 1;
      END IF;
    END IF;
  END LOOP;

  -- Minden érintett tábla triggerét felsoroljuk; a vezetési táblák
  -- triggerjei különösen fontosak, mert jármű-kilométert is módosíthatnak.
  FOR v_trigger IN
    SELECT
      src.relname AS table_name,
      tr.tgname AS trigger_name,
      pg_catalog.pg_get_triggerdef(tr.oid, true) AS trigger_definition,
      proc_ns.nspname || '.' || proc.proname AS trigger_function,
      pg_catalog.pg_get_functiondef(proc.oid) AS trigger_function_definition,
      tr.tgenabled
    FROM pg_catalog.pg_trigger tr
    JOIN pg_catalog.pg_class src ON src.oid = tr.tgrelid
    JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src.relnamespace
    JOIN pg_catalog.pg_proc proc ON proc.oid = tr.tgfoid
    JOIN pg_catalog.pg_namespace proc_ns ON proc_ns.oid = proc.pronamespace
    WHERE src_ns.nspname = 'public'
      AND (src.relname = ANY(v_expected_tables) OR src.relname = 'organizations')
      AND NOT tr.tgisinternal
    ORDER BY src.relname, tr.tgname
  LOOP
    v_trigger_total := v_trigger_total + 1;
    v_trigger_safe :=
      (
        v_trigger.trigger_function = ANY(ARRAY[
          'public.myshift_write_org_audit_log',
          'public.myshift_company_add_drive_km_to_vehicle',
          'public.myshift_notify_company_work_entry_approval',
          'public.myshift_guard_organization_work_entry_insert',
          'public.myshift_guard_organization_work_entry_update',
          'public.myshift_block_office_admin_work_approval',
          'public.myshift_guard_company_owner_assignment',
          'public.myshift_guard_org_member_permissions',
          'public.myshift_prevent_self_company_role_change'
        ])
        AND pg_catalog.strpos(
          v_trigger.trigger_function_definition,
          'myshift_is_organization_restore_context'
        ) > 0
      )
      OR (
        -- A Supabase-ban ellenőrzött trigger kizárólag az organization_id
        -- megváltoztatását tiltja. A visszaállító UPDATE ezt az oszlopot
        -- nem írja, a trigger normál védelme bekapcsolva marad.
        v_trigger.table_name = 'organization_projects'
        AND v_trigger.trigger_name = 'myshift_guard_project_organization_update'
        AND v_trigger.trigger_function = 'public.myshift_guard_project_organization'
        AND v_trigger.tgenabled = 'O'
        AND pg_catalog.regexp_replace(
          pg_catalog.lower(v_trigger.trigger_definition),
          '[[:space:]]+', '', 'g'
        ) = 'createtriggermyshift_guard_project_organization_updatebeforeupdateonorganization_projectsforeachrowexecutefunctionmyshift_guard_project_organization()'
        AND pg_catalog.regexp_replace(
          pg_catalog.lower(v_trigger.trigger_function_definition),
          '[[:space:]]+', '', 'g'
        ) = pg_catalog.regexp_replace(
          $expected$
          createorreplacefunctionpublic.myshift_guard_project_organization()
          returnstriggerlanguageplpgsqlsetsearch_pathto''
          as$function$begin
            ifnew.organization_idisdistinctfromold.organization_idthen
              raiseexception'a projekt nem helyezhető át másik szervezethez.';
            endif;
            returnnew;
          end;
          $function$
        $expected$,
          '[[:space:]]+', '', 'g'
        )
      );

    IF v_trigger_safe THEN
      v_trigger_safe_count := v_trigger_safe_count + 1;
    ELSE
      v_trigger_count := v_trigger_count + 1;
    END IF;

    v_trigger_audit := v_trigger_audit || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'table_name', v_trigger.table_name,
        'trigger_name', v_trigger.trigger_name,
        'trigger_function', v_trigger.trigger_function,
        'trigger_definition', v_trigger.trigger_definition,
        'enabled_state', v_trigger.tgenabled,
        'safe_for_restore', v_trigger_safe,
        'side_effect_review_required', NOT v_trigger_safe,
        'manual_review_required', NOT v_trigger_safe,
        'review_reason', CASE
          WHEN v_trigger_safe THEN 'A trigger ellenőrzött visszaállítási kontextust kezel, vagy változatlan szervezeti azonosítót véd.'
          ELSE 'Ismeretlen vagy visszaállítási kontextust nem kezelő trigger; kézi felülvizsgálat szükséges.'
        END,
        'known_vehicle_mileage_side_effect',
          (v_trigger.table_name = 'organization_drives')
      )
    );
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'valid', true,
    'organization_id', p_organization_id,
    'organization_name', v_validation ->> 'organization_name',
    'backup_created_at', v_validation ->> 'created_at',
    'table_count', 15,
    'tables', v_tables_result,
    'totals', pg_catalog.jsonb_build_object(
      'would_insert', v_total_insert,
      'would_update', v_total_update,
      'current_extra_records_preserved', v_total_extra,
      'missing_auth_user_references', v_total_auth_missing,
      'missing_internal_references', v_total_internal_fk_missing,
      'composite_foreign_keys_requiring_review', v_composite_fk_count,
      'triggers_total', v_trigger_total,
      'triggers_safe_for_restore', v_trigger_safe_count,
      'triggers_requiring_review', v_trigger_count
    ),
    'auth_user_references', v_auth_refs,
    'internal_foreign_key_references', v_internal_fk_refs,
    'unique_key_conflicts', v_unique_results,
    'composite_foreign_keys', v_composite_fk_audit,
    'trigger_side_effects', v_trigger_audit,
    'restore_policy', 'merge_only_no_deletes',
    'warnings', pg_catalog.jsonb_build_array(
      'Az egyszerű, nem részleges és nem NULL-os egyedi kulcsok ütközéseit az előnézet megszámolja; a részleges, kifejezésalapú vagy nullable kulcsok kézi ellenőrzést igényelnek.',
      'Az egy- és összetett Auth-, illetve céges idegen kulcsok célrekordjait a rendszer a jelenlegi adatbázisban és a mentésben is ellenőrzi; hiányzó hivatkozás esetén a visszaállítás blokkolt.',
      'A meghívók kimaradnak, mert a token_hash nem része a mentésnek.',
      'A műveleti napló csak hozzáfűzési elv szerint kezelhető; a meglévő naplóbejegyzések nem írhatók felül.',
      'Az érintett táblák összes triggerét felsoroljuk; a vezetési táblák triggerhatását külön kezelni kell a járműkilométer kettős növelésének elkerülésére.',
      'Minden jelenlegi, mentésben nem szereplő rekord megmarad.'
    ),
    'restore_performed', false
  );
END;
$restore_preflight$;

CREATE OR REPLACE FUNCTION myshift_private.execute_organization_restore_locked(
  p_organization_id uuid,
  p_backup jsonb,
  p_confirmation text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_validation jsonb;
  v_readiness jsonb;
  v_table text;
  v_restore_candidates text[] := ARRAY[
    'organization_members',
    'organization_work_entries',
    'organization_work_entry_edit_requests',
    'organization_projects',
    'organization_project_members',
    'organization_work_groups',
    'organization_drives',
    'organization_drive_sessions',
    'organization_drive_gps_points',
    'organization_vehicles',
    'organization_payroll_settings',
    'organization_payroll_monthly_adjustments',
    'organization_notifications'
  ];
  v_remaining text[];
  v_order text[] := ARRAY[]::text[];
  v_next_table text;
  v_columns text;
  v_select_columns text;
  v_update_set text;
  v_generated_columns text[];
  v_pk_columns text[];
  v_pk_count integer;
  v_invalid_org_rows bigint;
  v_gps_session_fk text;
  v_cross_org_id_collisions bigint;
  v_missing_after_restore bigint;
  v_affected bigint;
  v_total bigint := 0;
  v_results jsonb := '[]'::jsonb;
  v_created_at timestamptz;
  v_expected_confirmation text;
  v_org_columns text;
  v_org_values text;
  v_org_updates text;
  v_org_generated_columns text[];
  v_org_mismatch bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'A céges visszaállítás kizárólag a MYSHIFT platformfőadmin számára engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL OR p_backup IS NULL THEN
    RAISE EXCEPTION 'A vállalkozás és a mentés megadása kötelező.'
      USING ERRCODE = '22023';
  END IF;

  -- A GPS-pontok szervezeti hatókörét a tényleges FK-oszlopon keresztül
  -- állapítjuk meg, ugyanúgy, ahogy a #113 export is teszi.
  SELECT source_column.attname
    INTO v_gps_session_fk
  FROM pg_catalog.pg_constraint AS fk
  JOIN pg_catalog.pg_class AS source_table
    ON source_table.oid = fk.conrelid
  JOIN pg_catalog.pg_namespace AS source_ns
    ON source_ns.oid = source_table.relnamespace
  JOIN pg_catalog.pg_class AS target_table
    ON target_table.oid = fk.confrelid
  JOIN pg_catalog.pg_namespace AS target_ns
    ON target_ns.oid = target_table.relnamespace
  JOIN pg_catalog.pg_attribute AS source_column
    ON source_column.attrelid = fk.conrelid
   AND source_column.attnum = fk.conkey[1]
  JOIN pg_catalog.pg_attribute AS target_column
    ON target_column.attrelid = fk.confrelid
   AND target_column.attnum = fk.confkey[1]
  WHERE fk.contype = 'f'
    AND source_ns.nspname = 'public'
    AND source_table.relname = 'organization_drive_gps_points'
    AND target_ns.nspname = 'public'
    AND target_table.relname = 'organization_drive_sessions'
    AND pg_catalog.array_length(fk.conkey, 1) = 1
    AND pg_catalog.array_length(fk.confkey, 1) = 1
    AND target_column.attname = 'id';

  IF v_gps_session_fk IS NULL THEN
    RAISE EXCEPTION 'A GPS-pontok szervezeti hatóköre nem igazolható a vezetési munkameneten keresztül.'
      USING ERRCODE = '55000';
  END IF;

  v_expected_confirmation := 'VISSZAALLITAS:' || p_organization_id::text;
  IF p_confirmation IS DISTINCT FROM v_expected_confirmation THEN
    RAISE EXCEPTION 'A visszaállítási megerősítő szöveg nem egyezik. Elvárt érték: %', v_expected_confirmation
      USING ERRCODE = '42501';
  END IF;

  BEGIN
    v_created_at := (p_backup ->> 'created_at')::timestamptz;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'A mentés létrehozási időpontja hiányzik vagy érvénytelen.'
      USING ERRCODE = '22023';
  END;

  IF v_created_at IS NULL
     OR v_created_at > pg_catalog.now() + interval '5 minutes'
     OR v_created_at < pg_catalog.now() - interval '24 hours' THEN
    RAISE EXCEPTION 'A visszaállításhoz legfeljebb 24 órás, friss céges mentés szükséges.'
      USING ERRCODE = '22023';
  END IF;

  -- A visszaállítások egymással nem futhatnak párhuzamosan.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_organization_id::text, 0)
  );

  -- Írási zárolás: a preflight és a visszatöltés közben más kliens nem
  -- módosíthatja az érintett táblák sorait. A zárolás a tranzakció végén oldódik.
  LOCK TABLE
    public.organization_members,
    public.organization_invitations,
    public.organization_work_entries,
    public.organization_work_entry_edit_requests,
    public.organization_projects,
    public.organization_project_members,
    public.organization_work_groups,
    public.organization_drives,
    public.organization_drive_sessions,
    public.organization_drive_gps_points,
    public.organization_vehicles,
    public.organization_payroll_settings,
    public.organization_payroll_monthly_adjustments,
    public.organization_notifications,
    public.organization_audit_log
  IN SHARE ROW EXCLUSIVE MODE;

  PERFORM 1
  FROM public.organizations AS organization_row
  WHERE organization_row.id = p_organization_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A mentéshez tartozó vállalkozás nem található.'
      USING ERRCODE = '23503';
  END IF;

  -- A teljes mentés integritásának és a konfliktusoknak az ellenőrzése
  -- a zárolások megszerzése UTÁN, közvetlenül az írás előtt történik.
  v_validation := public.myshift_platform_validate_organization_backup(p_backup);
  IF COALESCE((v_validation ->> 'valid')::boolean, false) IS NOT TRUE
     OR (v_validation ->> 'organization_id')::uuid IS DISTINCT FROM p_organization_id THEN
    RAISE EXCEPTION 'A mentés érvénytelen vagy másik vállalkozáshoz tartozik.'
      USING ERRCODE = '22023';
  END IF;

  v_readiness := public.myshift_platform_check_organization_restore_readiness(
    p_organization_id,
    p_backup
  );

  IF COALESCE((v_readiness ->> 'valid')::boolean, false) IS NOT TRUE
     OR COALESCE((v_readiness ->> 'preflight_passed')::boolean, false) IS NOT TRUE
     OR COALESCE((v_readiness ->> 'restore_available')::boolean, false) IS TRUE THEN
    RAISE EXCEPTION 'A visszaállítás előellenőrzése nem engedélyezi a végrehajtást. Blokkolók: %',
      COALESCE(v_readiness -> 'blockers', '[]'::jsonb)::text
      USING ERRCODE = '23514';
  END IF;

  -- A táblasorrendet az adatbázis tényleges FK-gráfjából számítjuk:
  -- minden hivatkozott szülőt a hivatkozó gyermek előtt töltünk vissza.
  -- Nem feltételezünk kézzel megadott, esetleg elavult sorrendet.
  v_remaining := v_restore_candidates;
  WHILE pg_catalog.cardinality(v_remaining) > 0 LOOP
    SELECT candidate.table_name
      INTO v_next_table
    FROM pg_catalog.unnest(v_remaining) AS candidate(table_name)
    WHERE NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint AS fk
      JOIN pg_catalog.pg_class AS source_table
        ON source_table.oid = fk.conrelid
      JOIN pg_catalog.pg_namespace AS source_ns
        ON source_ns.oid = source_table.relnamespace
      JOIN pg_catalog.pg_class AS target_table
        ON target_table.oid = fk.confrelid
      JOIN pg_catalog.pg_namespace AS target_ns
        ON target_ns.oid = target_table.relnamespace
      WHERE fk.contype = 'f'
        AND source_ns.nspname = 'public'
        AND target_ns.nspname = 'public'
        AND source_table.relname = candidate.table_name
        AND target_table.relname = ANY(v_remaining)
    )
    ORDER BY pg_catalog.array_position(v_restore_candidates, candidate.table_name)
    LIMIT 1;

    IF v_next_table IS NULL THEN
      RAISE EXCEPTION 'A visszaállítandó táblák között körkörös vagy önmagára hivatkozó idegenkulcs-függőség van. Kézi sémafelülvizsgálat szükséges.'
        USING ERRCODE = '0A000';
    END IF;

    v_order := pg_catalog.array_append(v_order, v_next_table);
    v_remaining := pg_catalog.array_remove(v_remaining, v_next_table);
    v_next_table := NULL;
  END LOOP;

  -- A mentés szervezeti gyökérrekordját is visszaállítjuk,
  -- de csak a már létező, azonos UUID-jű vállalkozásra.
  SELECT
    pg_catalog.string_agg(pg_catalog.format('%I', a.attname), ', ' ORDER BY a.attnum)
      FILTER (WHERE a.attgenerated = ''),
    pg_catalog.string_agg(pg_catalog.format('backup_org.%I', a.attname), ', ' ORDER BY a.attnum)
      FILTER (WHERE a.attgenerated = ''),
    pg_catalog.string_agg(
      pg_catalog.format('%1$I = backup_org.%1$I', a.attname),
      ', ' ORDER BY a.attnum
    ) FILTER (WHERE a.attgenerated = '' AND a.attname <> 'id'),
    pg_catalog.array_agg(a.attname ORDER BY a.attnum)
      FILTER (WHERE a.attgenerated <> '')
  INTO v_org_columns, v_org_values, v_org_updates, v_org_generated_columns
  FROM pg_catalog.pg_attribute AS a
  WHERE a.attrelid = 'public.organizations'::regclass
    AND a.attnum > 0
    AND NOT a.attisdropped;

  IF v_org_columns IS NULL OR v_org_values IS NULL OR v_org_updates IS NULL THEN
    RAISE EXCEPTION 'A vállalkozási alapadatok visszaállításához szükséges oszlopok nem igazolhatók.'
      USING ERRCODE = '55000';
  END IF;

  -- A trigger-kontekstus ugyanebben a tranzakcióban él.
  PERFORM myshift_private.begin_organization_restore_context(p_organization_id);

  EXECUTE pg_catalog.format(
    'UPDATE public.organizations AS current_org
        SET %s
       FROM pg_catalog.jsonb_populate_record(NULL::public.organizations, $1) AS backup_org
      WHERE current_org.id = $2
        AND backup_org.id = $2',
    v_org_updates
  )
  USING p_backup -> 'organization', p_organization_id;

  EXECUTE pg_catalog.format(
    'SELECT count(*)
       FROM public.organizations AS current_org
       CROSS JOIN pg_catalog.jsonb_populate_record(NULL::public.organizations, $1) AS backup_org
      WHERE current_org.id = $2
        AND (pg_catalog.to_jsonb(current_org) - %L::text[])
            <> (pg_catalog.to_jsonb(backup_org) - %L::text[])',
    COALESCE(v_org_generated_columns, ARRAY[]::text[]),
    COALESCE(v_org_generated_columns, ARRAY[]::text[])
  )
  INTO v_org_mismatch
  USING p_backup -> 'organization', p_organization_id;

  IF v_org_mismatch > 0 THEN
    RAISE EXCEPTION 'A vállalkozási alapadatok visszaállításának utóellenőrzése nem egyező mezőket talált.'
      USING ERRCODE = '23514';
  END IF;

  FOREACH v_table IN ARRAY v_order LOOP
    -- A mentés csak a célvállalkozás rekordjait tartalmazhatja.
    IF v_table = 'organization_drive_gps_points' THEN
      EXECUTE pg_catalog.format(
        'SELECT count(*)
         FROM pg_catalog.jsonb_populate_recordset(NULL::public.organization_drive_gps_points, $1) AS backup_row
         LEFT JOIN public.organization_drive_sessions AS session_row
           ON session_row.id = backup_row.%I
          AND session_row.organization_id = $2
         WHERE session_row.id IS NULL',
        v_gps_session_fk
      )
      INTO v_invalid_org_rows
      USING p_backup -> 'tables' -> v_table, p_organization_id;
    ELSE
      EXECUTE pg_catalog.format(
        'SELECT count(*)
         FROM pg_catalog.jsonb_populate_recordset(NULL::public.%I, $1) AS backup_row
         WHERE backup_row.organization_id IS DISTINCT FROM $2',
        v_table
      )
      INTO v_invalid_org_rows
      USING p_backup -> 'tables' -> v_table, p_organization_id;
    END IF;

    IF v_invalid_org_rows > 0 THEN
      RAISE EXCEPTION 'A mentés másik vállalkozáshoz tartozó rekordot tartalmaz: % (% sor).',
        v_table, v_invalid_org_rows
        USING ERRCODE = '22023';
    END IF;

    -- Csak egyetlen, id nevű elsődleges kulcs engedélyezett.
    SELECT
      pg_catalog.array_agg(attribute_row.attname ORDER BY key_column.ordinality),
      pg_catalog.count(*)::integer
    INTO v_pk_columns, v_pk_count
    FROM pg_catalog.pg_constraint AS constraint_row
    CROSS JOIN LATERAL pg_catalog.unnest(constraint_row.conkey)
      WITH ORDINALITY AS key_column(attnum, ordinality)
    JOIN pg_catalog.pg_attribute AS attribute_row
      ON attribute_row.attrelid = constraint_row.conrelid
     AND attribute_row.attnum = key_column.attnum
    WHERE constraint_row.contype = 'p'
      AND constraint_row.conrelid = pg_catalog.to_regclass('public.' || v_table);

    IF v_pk_count <> 1 OR v_pk_columns[1] <> 'id' THEN
      RAISE EXCEPTION 'A visszaállítás nem támogatott elsődleges kulcsot talált: %.', v_table
        USING ERRCODE = '0A000';
    END IF;

    SELECT
      pg_catalog.string_agg(pg_catalog.format('%I', attribute_row.attname), ', ' ORDER BY attribute_row.attnum)
        FILTER (WHERE attribute_row.attgenerated = ''),
      pg_catalog.string_agg(pg_catalog.format('backup_row.%I', attribute_row.attname), ', ' ORDER BY attribute_row.attnum)
        FILTER (WHERE attribute_row.attgenerated = ''),
      pg_catalog.string_agg(
        pg_catalog.format('%1$I = EXCLUDED.%1$I', attribute_row.attname),
        ', ' ORDER BY attribute_row.attnum
      ) FILTER (
        WHERE attribute_row.attgenerated = ''
          AND attribute_row.attname NOT IN ('id', 'organization_id')
      ),
      pg_catalog.array_agg(attribute_row.attname ORDER BY attribute_row.attnum)
        FILTER (WHERE attribute_row.attgenerated <> '')
    INTO v_columns, v_select_columns, v_update_set, v_generated_columns
    FROM pg_catalog.pg_attribute AS attribute_row
    WHERE attribute_row.attrelid = pg_catalog.to_regclass('public.' || v_table)
      AND attribute_row.attnum > 0
      AND NOT attribute_row.attisdropped;

    IF v_columns IS NULL OR v_select_columns IS NULL THEN
      RAISE EXCEPTION 'A visszaállításhoz nem található írható oszlop: %.', v_table
        USING ERRCODE = '0A000';
    END IF;

    -- Egy másik vállalkozás azonos UUID-jű sora soha nem frissíthető.
    IF v_table = 'organization_drive_gps_points' THEN
      EXECUTE pg_catalog.format(
        'SELECT count(*)
         FROM pg_catalog.jsonb_populate_recordset(NULL::public.organization_drive_gps_points, $1) AS backup_row
         JOIN public.organization_drive_gps_points AS current_row
           ON current_row.id = backup_row.id
         WHERE EXISTS (
           SELECT 1 FROM public.organization_drive_sessions AS backup_session
           WHERE backup_session.id = backup_row.%1$I
             AND backup_session.organization_id = $2
         )
         AND NOT EXISTS (
           SELECT 1 FROM public.organization_drive_sessions AS current_session
           WHERE current_session.id = current_row.%1$I
             AND current_session.organization_id = $2
         )',
        v_gps_session_fk
      )
      INTO v_cross_org_id_collisions
      USING p_backup -> 'tables' -> v_table, p_organization_id;
    ELSE
      EXECUTE pg_catalog.format(
        'SELECT count(*)
         FROM pg_catalog.jsonb_populate_recordset(NULL::public.%I, $1) AS backup_row
         JOIN public.%I AS current_row ON current_row.id = backup_row.id
         WHERE backup_row.organization_id = $2
           AND current_row.organization_id IS DISTINCT FROM $2',
        v_table, v_table
      )
      INTO v_cross_org_id_collisions
      USING p_backup -> 'tables' -> v_table, p_organization_id;
    END IF;

    IF v_cross_org_id_collisions > 0 THEN
      RAISE EXCEPTION 'Másik vállalkozás rekordjával ütköző elsődleges kulcs található: % (% sor).',
        v_table, v_cross_org_id_collisions
        USING ERRCODE = '23505';
    END IF;

    IF v_table = 'organization_drive_gps_points' THEN
      IF v_update_set IS NULL THEN
        EXECUTE pg_catalog.format(
          'INSERT INTO public.%I AS current_row (%s)
           OVERRIDING SYSTEM VALUE
           SELECT %s
           FROM pg_catalog.jsonb_populate_recordset(NULL::public.%I, $1) AS backup_row
           JOIN public.organization_drive_sessions AS session_row
             ON session_row.id = backup_row.%I
            AND session_row.organization_id = $2
           ON CONFLICT (id) DO NOTHING',
          v_table, v_columns, v_select_columns, v_table, v_gps_session_fk
        )
        USING p_backup -> 'tables' -> v_table, p_organization_id;
      ELSE
        EXECUTE pg_catalog.format(
          'INSERT INTO public.%I AS current_row (%s)
           OVERRIDING SYSTEM VALUE
           SELECT %s
           FROM pg_catalog.jsonb_populate_recordset(NULL::public.%I, $1) AS backup_row
           JOIN public.organization_drive_sessions AS session_row
             ON session_row.id = backup_row.%I
            AND session_row.organization_id = $2
           ON CONFLICT (id) DO UPDATE
             SET %s
           WHERE current_row IS DISTINCT FROM EXCLUDED',
          v_table, v_columns, v_select_columns, v_table, v_gps_session_fk, v_update_set
        )
        USING p_backup -> 'tables' -> v_table, p_organization_id;
      END IF;
    ELSIF v_update_set IS NULL THEN
      EXECUTE pg_catalog.format(
        'INSERT INTO public.%I AS current_row (%s)
         OVERRIDING SYSTEM VALUE
         SELECT %s
         FROM pg_catalog.jsonb_populate_recordset(NULL::public.%I, $1) AS backup_row
         WHERE backup_row.organization_id = $2
         ON CONFLICT (id) DO NOTHING',
        v_table, v_columns, v_select_columns, v_table
      )
      USING p_backup -> 'tables' -> v_table, p_organization_id;
    ELSE
      EXECUTE pg_catalog.format(
        'INSERT INTO public.%I AS current_row (%s)
         OVERRIDING SYSTEM VALUE
         SELECT %s
         FROM pg_catalog.jsonb_populate_recordset(NULL::public.%I, $1) AS backup_row
         WHERE backup_row.organization_id = $2
         ON CONFLICT (id) DO UPDATE
           SET %s
         WHERE current_row IS DISTINCT FROM EXCLUDED',
        v_table, v_columns, v_select_columns, v_table, v_update_set
      )
      USING p_backup -> 'tables' -> v_table, p_organization_id;
    END IF;

    GET DIAGNOSTICS v_affected = ROW_COUNT;

    -- Utóellenőrzés: minden mentett PK-nak a célvállalkozásban kell léteznie.
    IF v_table = 'organization_drive_gps_points' THEN
      EXECUTE pg_catalog.format(
        'SELECT count(*)
         FROM pg_catalog.jsonb_populate_recordset(NULL::public.organization_drive_gps_points, $1) AS backup_row
         JOIN public.organization_drive_sessions AS session_row
           ON session_row.id = backup_row.%I
          AND session_row.organization_id = $2
         WHERE NOT EXISTS (
           SELECT 1
           FROM public.organization_drive_gps_points AS restored_row
           WHERE restored_row.id = backup_row.id
             AND (pg_catalog.to_jsonb(restored_row) - %L::text[])
                 = (pg_catalog.to_jsonb(backup_row) - %L::text[])
         )',
        v_gps_session_fk,
        COALESCE(v_generated_columns, ARRAY[]::text[]),
        COALESCE(v_generated_columns, ARRAY[]::text[])
      )
      INTO v_missing_after_restore
      USING p_backup -> 'tables' -> v_table, p_organization_id;
    ELSE
      EXECUTE pg_catalog.format(
        'SELECT count(*)
         FROM pg_catalog.jsonb_populate_recordset(NULL::public.%I, $1) AS backup_row
         WHERE backup_row.organization_id = $2
           AND NOT EXISTS (
             SELECT 1 FROM public.%I AS restored_row
             WHERE restored_row.id = backup_row.id
               AND restored_row.organization_id = $2
               AND (pg_catalog.to_jsonb(restored_row) - %L::text[])
                   = (pg_catalog.to_jsonb(backup_row) - %L::text[])
           )',
        v_table, v_table,
        COALESCE(v_generated_columns, ARRAY[]::text[]),
        COALESCE(v_generated_columns, ARRAY[]::text[])
      )
      INTO v_missing_after_restore
      USING p_backup -> 'tables' -> v_table, p_organization_id;
    END IF;

    IF v_missing_after_restore > 0 THEN
      RAISE EXCEPTION 'A visszaállítás utóellenőrzése hibát talált a(z) % táblában (% hiányzó rekord).',
        v_table, v_missing_after_restore
        USING ERRCODE = '23514';
    END IF;

    v_total := v_total + v_affected;
    v_results := v_results || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'table_name', v_table,
        'rows_inserted_or_updated', v_affected
      )
    );
  END LOOP;

  -- Szándékosan kihagyott adatkörök: meghívók (token_hash hiányzik),
  -- valamint a történeti audit log (append-only). Egyetlen összesített,
  -- új RESTORE eseményt rögzítünk; meglévő naplóbejegyzéshez nem nyúlunk.
  INSERT INTO public.organization_audit_log (
    organization_id,
    actor_user_id,
    table_name,
    record_id,
    operation,
    old_data,
    new_data
  )
  VALUES (
    p_organization_id,
    auth.uid(),
    'organization_backup_restore',
    p_organization_id::text,
    'INSERT',
    NULL,
    pg_catalog.jsonb_build_object(
      'organization_record_restored', true,
      'restored_tables', pg_catalog.cardinality(v_order),
      'affected_rows', v_total,
      'invitations_skipped', true,
      'historical_audit_log_skipped', true,
      'deletions_performed', 0
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'organization_id', p_organization_id,
    'organization_record_restored', true,
    'restored_tables', pg_catalog.array_length(v_order, 1),
    'affected_rows', v_total,
    'table_results', v_results,
    'invitations_skipped', true,
    'historical_audit_log_skipped', true,
    'current_extra_records_preserved', true,
    'deletions_performed', 0,
    'transactional', true
  );
END;
$function$;

REVOKE ALL ON FUNCTION myshift_private.execute_organization_restore_locked(uuid, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION myshift_private.execute_organization_restore_locked(uuid, jsonb, text) FROM anon;
REVOKE ALL ON FUNCTION myshift_private.execute_organization_restore_locked(uuid, jsonb, text) FROM authenticated;

COMMENT ON FUNCTION myshift_private.execute_organization_restore_locked(uuid, jsonb, text) IS
'MYSHIFT: előkészített, egy tranzakciós, törlés nélküli céges visszaállító motor. Szándékosan nincs kliens EXECUTE-jogosultsága; integrációs teszt és külön engedélyező migráció előtt nem hívható.';
