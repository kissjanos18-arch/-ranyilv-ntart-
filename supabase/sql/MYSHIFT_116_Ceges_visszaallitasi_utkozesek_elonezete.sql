-- MYSHIFT #116 – Céges visszaállítási ütközések előnézete
-- Supabase SQL Editor mentési név: MYSHIFT_116_Ceges_visszaallitasi_utkozesek_elonezete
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
      AND NOT i.indisprimary;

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
        'unique_key_review_required',
          (v_backup_count > v_matched_count AND v_unique_index_count > 0),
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
      'missing_internal_references', v_total_internal_fk_missing
    ),
    'auth_user_references', v_auth_refs,
    'internal_foreign_key_references', v_internal_fk_refs,
    'restore_policy', 'merge_only_no_deletes',
    'warnings', pg_catalog.jsonb_build_array(
      'Az egyedi kulcsok további ütközéseit a visszaállítás előtt külön ellenőrizni kell; az előnézet ezeket nem minősíti automatikusan biztonságosnak.',
      'Az Auth- és a céges táblák közötti egyoszlopos idegen kulcsok hiányzó hivatkozásai darabszámmal jelennek meg; az összetett idegen kulcsok külön ellenőrzést igényelnek.',
      'A meghívók kimaradnak, mert a token_hash nem része a mentésnek.',
      'A műveleti napló csak hozzáfűzési elv szerint kezelhető; a meglévő naplóbejegyzések nem írhatók felül.',
      'A vezetési rekordok beszúrása járműkilométert módosító triggert érinthet; ezt a tényleges visszaállítás előtt külön kell kezelni.',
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
