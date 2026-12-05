-- MYSHIFT #118 – Összetett idegen kulcsok és triggerhatások auditja
-- Supabase SQL Editor mentési név: MYSHIFT_118_Osszetett_idegen_kulcsok_es_triggerhatasok_auditja
-- Kizárólag olvasási művelet. Nem ír, nem töröl és nem módosít adatot.

CREATE OR REPLACE FUNCTION public.myshift_platform_analyze_organization_backup_restore(
  p_organization_id uuid,
  p_backup jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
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
  v_trigger record;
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

  FOREACH v_table IN ARRAY v_expected_tables LOOP
    v_rows := p_backup -> 'tables' -> v_table;
    v_backup_count := pg_catalog.jsonb_array_length(v_rows);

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

    SELECT pg_catalog.count(*)::integer
      INTO v_unique_index_count
    FROM pg_catalog.pg_index i
    WHERE i.indrelid = pg_catalog.to_regclass('public.' || v_table)
      AND i.indisunique
      AND NOT i.indisprimary
      AND i.indislive;

    v_table_unique_review_count := 0;
    v_table_unique_analyzed_count := 0;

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

  -- Az Auth-felhasználókra mutató, egyoszlopos idegen kulcsok hiányzó céljainak száma.
  -- Azonosítókat és személyes adatokat a válasz nem ad vissza.
  FOR v_fk IN
    SELECT
      src.relname AS source_table,
      src_col.attname AS source_column,
      dst_col.attname AS target_column
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class src ON src.oid = c.conrelid
    JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src.relnamespace
    JOIN pg_catalog.pg_class dst ON dst.oid = c.confrelid
    JOIN pg_catalog.pg_namespace dst_ns ON dst_ns.oid = dst.relnamespace
    JOIN pg_catalog.pg_attribute src_col
      ON src_col.attrelid = c.conrelid AND src_col.attnum = c.conkey[1]
    JOIN pg_catalog.pg_attribute dst_col
      ON dst_col.attrelid = c.confrelid AND dst_col.attnum = c.confkey[1]
    WHERE c.contype = 'f'
      AND src_ns.nspname = 'public'
      AND src.relname = ANY(v_expected_tables)
      AND dst_ns.nspname = 'auth'
      AND dst.relname = 'users'
      AND pg_catalog.array_length(c.conkey, 1) = 1
      AND pg_catalog.array_length(c.confkey, 1) = 1
  LOOP
    EXECUTE pg_catalog.format(
      'SELECT count(*)
       FROM pg_catalog.jsonb_array_elements($1) AS r(row_data)
       WHERE nullif(r.row_data ->> %L, '''') IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM auth.users u
           WHERE u.%I::text = r.row_data ->> %L
         )',
      v_fk.source_column,
      v_fk.target_column,
      v_fk.source_column
    )
    INTO v_missing_count
    USING p_backup -> 'tables' -> v_fk.source_table;

    v_total_auth_missing := v_total_auth_missing + v_missing_count;
    v_auth_refs := v_auth_refs || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'table_name', v_fk.source_table,
        'column_name', v_fk.source_column,
        'missing_auth_users', v_missing_count
      )
    );
  END LOOP;

  -- A céges táblák közötti egyoszlopos idegen kulcsok hiányzó céljainak száma.
  -- Csak azonos szervezethez tartozó célrekord számít érvényesnek.
  FOR v_fk IN
    SELECT
      src.relname AS source_table,
      src_col.attname AS source_column,
      dst.relname AS target_table,
      dst_col.attname AS target_column
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class src ON src.oid = c.conrelid
    JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src.relnamespace
    JOIN pg_catalog.pg_class dst ON dst.oid = c.confrelid
    JOIN pg_catalog.pg_namespace dst_ns ON dst_ns.oid = dst.relnamespace
    JOIN pg_catalog.pg_attribute src_col
      ON src_col.attrelid = c.conrelid AND src_col.attnum = c.conkey[1]
    JOIN pg_catalog.pg_attribute dst_col
      ON dst_col.attrelid = c.confrelid AND dst_col.attnum = c.confkey[1]
    WHERE c.contype = 'f'
      AND src_ns.nspname = 'public'
      AND src.relname = ANY(v_expected_tables)
      AND dst_ns.nspname = 'public'
      AND dst.relname = ANY(v_expected_tables)
      AND pg_catalog.array_length(c.conkey, 1) = 1
      AND pg_catalog.array_length(c.confkey, 1) = 1
  LOOP
    EXECUTE pg_catalog.format(
      'SELECT count(*)
       FROM pg_catalog.jsonb_array_elements($1) AS r(row_data)
       WHERE nullif(r.row_data ->> %L, '''') IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM public.%I target
           WHERE target.organization_id = $2
             AND target.%I::text = r.row_data ->> %L
         )
         AND NOT EXISTS (
           SELECT 1
           FROM pg_catalog.jsonb_array_elements($3) AS target_backup(row_data)
           WHERE target_backup.row_data ->> %L = r.row_data ->> %L
         )',
      v_fk.source_column,
      v_fk.target_table,
      v_fk.target_column,
      v_fk.source_column,
      v_fk.target_column,
      v_fk.source_column
    )
    INTO v_missing_count
    USING p_backup -> 'tables' -> v_fk.source_table,
          p_organization_id,
          p_backup -> 'tables' -> v_fk.target_table;

    v_total_internal_fk_missing := v_total_internal_fk_missing + v_missing_count;
    v_internal_fk_refs := v_internal_fk_refs || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'table_name', v_fk.source_table,
        'column_name', v_fk.source_column,
        'references_table', v_fk.target_table,
        'references_column', v_fk.target_column,
        'missing_references', v_missing_count
      )
    );
  END LOOP;

  -- Az összetett FK-kat nem hagyjuk észrevétlenül: pontos oszloplistával,
  -- de adatértékek nélkül kézi ellenőrzésre jelöljük őket.
  SELECT
    COALESCE(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'constraint_name', c.conname,
        'table_name', src.relname,
        'columns', (
          SELECT pg_catalog.jsonb_agg(a.attname ORDER BY k.ordinality)
          FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY AS k(attnum, ordinality)
          JOIN pg_catalog.pg_attribute a
            ON a.attrelid = c.conrelid AND a.attnum = k.attnum
        ),
        'references_table', dst_ns.nspname || '.' || dst.relname,
        'references_columns', (
          SELECT pg_catalog.jsonb_agg(a.attname ORDER BY k.ordinality)
          FROM pg_catalog.unnest(c.confkey) WITH ORDINALITY AS k(attnum, ordinality)
          JOIN pg_catalog.pg_attribute a
            ON a.attrelid = c.confrelid AND a.attnum = k.attnum
        ),
        'manual_review_required', true,
        'reason', 'composite_foreign_key'
      )
      ORDER BY src.relname, c.conname
    ), '[]'::jsonb),
    count(*)::integer
  INTO v_composite_fk_audit, v_composite_fk_count
  FROM pg_catalog.pg_constraint c
  JOIN pg_catalog.pg_class src ON src.oid = c.conrelid
  JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src.relnamespace
  JOIN pg_catalog.pg_class dst ON dst.oid = c.confrelid
  JOIN pg_catalog.pg_namespace dst_ns ON dst_ns.oid = dst.relnamespace
  WHERE c.contype = 'f'
    AND src_ns.nspname = 'public'
    AND src.relname = ANY(v_expected_tables)
    AND pg_catalog.array_length(c.conkey, 1) > 1;

  -- Minden érintett tábla triggerét felsoroljuk; a vezetési táblák
  -- triggerjei különösen fontosak, mert jármű-kilométert is módosíthatnak.
  FOR v_trigger IN
    SELECT
      src.relname AS table_name,
      tr.tgname AS trigger_name,
      pg_catalog.pg_get_triggerdef(tr.oid, true) AS trigger_definition,
      proc_ns.nspname || '.' || proc.proname AS trigger_function,
      tr.tgenabled
    FROM pg_catalog.pg_trigger tr
    JOIN pg_catalog.pg_class src ON src.oid = tr.tgrelid
    JOIN pg_catalog.pg_namespace src_ns ON src_ns.oid = src.relnamespace
    JOIN pg_catalog.pg_proc proc ON proc.oid = tr.tgfoid
    JOIN pg_catalog.pg_namespace proc_ns ON proc_ns.oid = proc.pronamespace
    WHERE src_ns.nspname = 'public'
      AND src.relname = ANY(v_expected_tables)
      AND NOT tr.tgisinternal
    ORDER BY src.relname, tr.tgname
  LOOP
    v_trigger_count := v_trigger_count + 1;
    v_trigger_audit := v_trigger_audit || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'table_name', v_trigger.table_name,
        'trigger_name', v_trigger.trigger_name,
        'trigger_function', v_trigger.trigger_function,
        'trigger_definition', v_trigger.trigger_definition,
        'enabled_state', v_trigger.tgenabled,
        'side_effect_review_required', true,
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
      'Az egyoszlopos céges idegen kulcsok hiányzó céljai darabszámmal jelennek meg; az összetett idegen kulcsok neve és oszlopai kézi ellenőrzésre listázva vannak.',
      'A meghívók kimaradnak, mert a token_hash nem része a mentésnek.',
      'A műveleti napló csak hozzáfűzési elv szerint kezelhető; a meglévő naplóbejegyzések nem írhatók felül.',
      'Az érintett táblák összes triggerét felsoroljuk; a vezetési táblák triggerhatását külön kezelni kell a járműkilométer kettős növelésének elkerülésére.',
      'Minden jelenlegi, mentésben nem szereplő rekord megmarad.'
    ),
    'restore_performed', false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_analyze_organization_backup_restore(uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_platform_analyze_organization_backup_restore(uuid, jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.myshift_platform_analyze_organization_backup_restore(uuid, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_platform_analyze_organization_backup_restore(uuid, jsonb) TO authenticated;

COMMENT ON FUNCTION public.myshift_platform_analyze_organization_backup_restore(uuid, jsonb) IS
'MYSHIFT: platformfőadmin számára a céges mentés PK-alapú, változtatás nélküli visszaállítási ütközéselemzése; nem végez visszaállítást.';
