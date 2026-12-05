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

  -- A trigger-kontekstus ugyanebben a tranzakcióban él.
  PERFORM myshift_private.begin_organization_restore_context(p_organization_id);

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
      pg_catalog.string_agg(pg_catalog.format('%I', attribute_row.attname), ', ' ORDER BY attribute_row.attnum),
      pg_catalog.string_agg(pg_catalog.format('backup_row.%I', attribute_row.attname), ', ' ORDER BY attribute_row.attnum),
      pg_catalog.string_agg(
        pg_catalog.format('%1$I = EXCLUDED.%1$I', attribute_row.attname),
        ', ' ORDER BY attribute_row.attnum
      ) FILTER (WHERE attribute_row.attname NOT IN ('id', 'organization_id')),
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
