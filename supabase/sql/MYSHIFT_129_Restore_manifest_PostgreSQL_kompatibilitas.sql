-- MYSHIFT_129_Restore_manifest_PostgreSQL_kompatibilitas
-- A #128-as ellenorzo fuggveny teljes, PostgreSQL-kompatibilis definicioja.
-- A jsonb_object_length() helyett jsonb_object_keys() darabszamlalast hasznal.
-- Nem vegez adatmodositast; kizarolag a mentest ellenorzi.

CREATE OR REPLACE FUNCTION public.myshift_platform_validate_organization_backup(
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
  v_tables jsonb;
  v_manifest jsonb;
  v_record_counts jsonb;
  v_checksums jsonb;
  v_actual_tables text[];
  v_table text;
  v_rows jsonb;
  v_count bigint;
  v_total bigint := 0;
  v_declared_total bigint;
  v_organization_id uuid;
  v_organization_name text;
  v_current_organization_name text;
  v_created_at text;
  v_verified_counts jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'A mentés ellenőrzése kizárólag a MYSHIFT platformfőadmin számára engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF p_backup IS NULL OR pg_catalog.jsonb_typeof(p_backup) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'A feltöltött fájl nem érvényes MYSHIFT mentés.'
      USING ERRCODE = '22023';
  END IF;

  IF p_backup ->> 'format' IS DISTINCT FROM 'MYSHIFT_COMPANY_BACKUP'
     OR p_backup ->> 'format_version' IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'Nem támogatott MYSHIFT mentésformátum vagy verzió.'
      USING ERRCODE = '22023';
  END IF;

  v_tables := p_backup -> 'tables';
  v_manifest := p_backup -> 'manifest';
  IF pg_catalog.jsonb_typeof(v_tables) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(v_manifest) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'A mentésből hiányzik a táblatartalom vagy a manifest.'
      USING ERRCODE = '22023';
  END IF;

  IF v_manifest ->> 'complete' IS DISTINCT FROM 'true'
     OR v_manifest ->> 'table_count' IS DISTINCT FROM '15' THEN
    RAISE EXCEPTION 'A mentés nem teljes, vagy nem tartalmazza mind a 15 elvárt táblát.'
      USING ERRCODE = '22023';
  END IF;

  SELECT pg_catalog.array_agg(k ORDER BY k)
    INTO v_actual_tables
  FROM pg_catalog.jsonb_object_keys(v_tables) AS t(k);

  IF v_actual_tables IS DISTINCT FROM (
    SELECT pg_catalog.array_agg(x ORDER BY x)
    FROM pg_catalog.unnest(v_expected_tables) AS u(x)
  ) THEN
    RAISE EXCEPTION 'A mentés táblalistája nem egyezik a MYSHIFT által elvárt 15 táblával.'
      USING ERRCODE = '22023';
  END IF;

  v_record_counts := v_manifest -> 'record_counts';
  v_checksums := v_manifest -> 'table_md5';
  IF pg_catalog.jsonb_typeof(v_record_counts) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(v_checksums) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'A mentés rekordszám- vagy ellenőrzőösszeg-manifestje hiányos.'
      USING ERRCODE = '22023';
  END IF;

  IF v_manifest ->> 'checksum_algorithm' IS DISTINCT FROM 'MD5'
     OR (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(v_record_counts)) <> 15
     OR (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(v_checksums)) <> 15 THEN
    RAISE EXCEPTION 'A manifest nem tartalmazza mind a 15 tábla ellenőrzési adatait.'
      USING ERRCODE = '22023';
  END IF;

  FOREACH v_table IN ARRAY v_expected_tables LOOP
    v_rows := v_tables -> v_table;
    IF pg_catalog.jsonb_typeof(v_rows) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'A mentés egyik táblája nem tömb: %', v_table
        USING ERRCODE = '22023';
    END IF;

    v_count := pg_catalog.jsonb_array_length(v_rows);
    IF pg_catalog.jsonb_typeof(v_record_counts -> v_table) IS DISTINCT FROM 'number'
       OR (v_record_counts ->> v_table)::bigint <> v_count THEN
      RAISE EXCEPTION 'A rekordszám nem egyezik ennél a táblánál: %', v_table
        USING ERRCODE = '22023';
    END IF;

    IF pg_catalog.jsonb_typeof(v_checksums -> v_table) IS DISTINCT FROM 'string'
       OR v_checksums ->> v_table <> pg_catalog.md5(public.myshift_backup_canonical_jsonb(v_rows)::text) THEN
      RAISE EXCEPTION 'Az MD5 ellenőrző összeg hibás ennél a táblánál: %', v_table
        USING ERRCODE = '22023';
    END IF;

    v_total := v_total + v_count;
    v_verified_counts := v_verified_counts || pg_catalog.jsonb_build_object(v_table, v_count);
  END LOOP;

  IF pg_catalog.jsonb_typeof(v_manifest -> 'total_records') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'A mentés összesített rekordszáma hiányzik.'
      USING ERRCODE = '22023';
  END IF;
  v_declared_total := (v_manifest ->> 'total_records')::bigint;
  IF v_declared_total <> v_total THEN
    RAISE EXCEPTION 'Az összesített rekordszám nem egyezik a táblák tartalmával.'
      USING ERRCODE = '22023';
  END IF;

  BEGIN
    v_organization_id := (p_backup ->> 'organization_id')::uuid;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'A mentés vállalkozás-azonosítója érvénytelen.'
      USING ERRCODE = '22023';
  END;

  IF v_organization_id IS NULL
     OR p_backup #>> '{organization,id}' IS DISTINCT FROM v_organization_id::text THEN
    RAISE EXCEPTION 'A mentés vállalkozás-azonosítói nem egyeznek.'
      USING ERRCODE = '22023';
  END IF;

  SELECT o.name
    INTO v_current_organization_name
  FROM public.organizations o
  WHERE o.id = v_organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A mentéshez tartozó vállalkozás jelenleg nem található a rendszerben.'
      USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_tables -> 'organization_invitations') AS invitation(row_data)
    WHERE invitation.row_data ? 'token_hash'
  ) THEN
    RAISE EXCEPTION 'A mentés meghívólistája tiltott token_hash mezőt tartalmaz.'
      USING ERRCODE = '22023';
  END IF;

  v_organization_name := COALESCE(p_backup #>> '{organization,name}', 'Névtelen vállalkozás');
  v_created_at := p_backup ->> 'created_at';

  RETURN pg_catalog.jsonb_build_object(
    'valid', true,
    'organization_id', v_organization_id,
    'organization_name', v_organization_name,
    'current_organization_name', v_current_organization_name,
    'created_at', v_created_at,
    'table_count', 15,
    'total_records', v_total,
    'record_counts', v_verified_counts,
    'restore_performed', false
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_validate_organization_backup(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_platform_validate_organization_backup(jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.myshift_platform_validate_organization_backup(jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_platform_validate_organization_backup(jsonb) TO authenticated;

COMMENT ON FUNCTION public.myshift_platform_validate_organization_backup(jsonb) IS
'MYSHIFT: platformfőadmin számára a feltöltött céges mentés szerveroldali, változtatás nélküli ellenőrzése és visszaállítási előnézete.';
