-- MYSHIFT #128 – Céges mentések stabil, számformátum-független MD5 ellenőrzése
-- Supabase SQL Editor mentési név: MYSHIFT_128_Stabil_ceges_mentes_MD5_ellenorzes
-- A böngésző JSON.stringify művelete a 8.00 számot 8 alakra írhatja át.
-- A rekurzív normalizálás mindkét oldalon egységesíti a numerikus skálát,
-- miközben az értékeket, rekordokat és tömbsorrendet változatlanul hagyja.
-- A mentés tartalmát és a visszaállítási biztonsági szabályokat nem lazítja.

-- Recursive canonical JSONB: normalize numeric scale so browser JSON serialization
-- (e.g. 8.00 -> 8) does not invalidate a legitimate backup checksum.
CREATE OR REPLACE FUNCTION public.myshift_backup_canonical_jsonb(p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $canonical$
DECLARE
  v_type text := pg_catalog.jsonb_typeof(p_value);
  v_result jsonb;
BEGIN
  IF p_value IS NULL THEN RETURN NULL; END IF;
  IF v_type = 'object' THEN
    SELECT COALESCE(pg_catalog.jsonb_object_agg(entry.key, public.myshift_backup_canonical_jsonb(entry.value) ORDER BY entry.key), '{}'::jsonb)
      INTO v_result
    FROM pg_catalog.jsonb_each(p_value) AS entry;
    RETURN v_result;
  ELSIF v_type = 'array' THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(public.myshift_backup_canonical_jsonb(entry.value) ORDER BY entry.ordinality), '[]'::jsonb)
      INTO v_result
    FROM pg_catalog.jsonb_array_elements(p_value) WITH ORDINALITY AS entry(value, ordinality);
    RETURN v_result;
  ELSIF v_type = 'number' THEN
    RETURN pg_catalog.jsonb_build_object('value', pg_catalog.trim_scale((p_value #>> '{}')::numeric)) -> 'value';
  ELSE
    RETURN p_value;
  END IF;
END;
$canonical$;

REVOKE ALL ON FUNCTION public.myshift_backup_canonical_jsonb(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_backup_canonical_jsonb(jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.myshift_backup_canonical_jsonb(jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_backup_canonical_jsonb(jsonb) TO authenticated;


CREATE OR REPLACE FUNCTION public.myshift_platform_export_organization_backup(
  p_organization_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_org jsonb;
  v_tables jsonb := '{}'::jsonb;
  v_counts jsonb := '{}'::jsonb;
  v_checksums jsonb := '{}'::jsonb;
  v_table text;
  v_rows jsonb;
  v_count bigint;
  v_total bigint := 0;
  v_fk_column text;
  v_allowed_tables text[] := ARRAY[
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
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'A céges adatmentés kizárólag a MYSHIFT platformfőadmin számára engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'A vállalkozás azonosítója kötelező.'
      USING ERRCODE = '22023';
  END IF;

  SELECT pg_catalog.to_jsonb(o)
    INTO v_org
  FROM public.organizations o
  WHERE o.id = p_organization_id;

  IF v_org IS NULL THEN
    RAISE EXCEPTION 'A kiválasztott vállalkozás nem található.'
      USING ERRCODE = 'P0002';
  END IF;

  FOREACH v_table IN ARRAY v_allowed_tables LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.tables t
      WHERE t.table_schema = 'public'
        AND t.table_name = v_table
        AND t.table_type = 'BASE TABLE'
    ) THEN
      RAISE EXCEPTION 'A mentéshez szükséges tábla hiányzik: %', v_table
        USING ERRCODE = '42P01';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = v_table
        AND c.column_name = 'organization_id'
    ) THEN
      EXECUTE pg_catalog.format(
        'SELECT COALESCE(
           pg_catalog.jsonb_agg(row_data ORDER BY row_data::text),
           ''[]''::jsonb
         )
         FROM (
           SELECT CASE
             WHEN $2 = ''organization_invitations''
               THEN pg_catalog.to_jsonb(t) - ''token_hash''
             ELSE pg_catalog.to_jsonb(t)
           END AS row_data
           FROM public.%I t
           WHERE t.organization_id = $1
         ) exported',
        v_table
      )
      INTO v_rows
      USING p_organization_id, v_table;
    ELSIF v_table = 'organization_drive_gps_points' THEN
      -- A GPS-pontok szervezeti hatókörét a saját céges vezetési
      -- munkamenetükhöz mutató egyoszlopos idegen kulcs határozza meg.
      SELECT a.attname
        INTO v_fk_column
      FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_attribute a
        ON a.attrelid = c.conrelid
       AND a.attnum = c.conkey[1]
      JOIN pg_catalog.pg_class child
        ON child.oid = c.conrelid
      JOIN pg_catalog.pg_namespace child_ns
        ON child_ns.oid = child.relnamespace
      JOIN pg_catalog.pg_class parent
        ON parent.oid = c.confrelid
      JOIN pg_catalog.pg_namespace parent_ns
        ON parent_ns.oid = parent.relnamespace
      WHERE c.contype = 'f'
        AND pg_catalog.array_length(c.conkey, 1) = 1
        AND pg_catalog.array_length(c.confkey, 1) = 1
        AND child_ns.nspname = 'public'
        AND child.relname = v_table
        AND parent_ns.nspname = 'public'
        AND parent.relname = 'organization_drive_sessions'
        AND c.confkey[1] = (
          SELECT pa.attnum
          FROM pg_catalog.pg_attribute pa
          WHERE pa.attrelid = parent.oid
            AND pa.attname = 'id'
            AND NOT pa.attisdropped
        )
      LIMIT 1;

      IF v_fk_column IS NULL THEN
        RAISE EXCEPTION 'A GPS-pontok és a céges vezetési munkamenetek közötti idegen kulcs nem található.'
          USING ERRCODE = '23503';
      END IF;

      EXECUTE pg_catalog.format(
        'SELECT COALESCE(
           pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY pg_catalog.to_jsonb(t)::text),
           ''[]''::jsonb
         )
         FROM public.%I t
         WHERE t.%I IN (
           SELECT s.id
           FROM public.organization_drive_sessions s
           WHERE s.organization_id = $1
         )',
        v_table,
        v_fk_column
      )
      INTO v_rows
      USING p_organization_id;
    ELSE
      RAISE EXCEPTION 'A mentési tábla szervezeti kapcsolata nincs meghatározva: %', v_table
        USING ERRCODE = '0A000';
    END IF;

    v_rows := COALESCE(v_rows, '[]'::jsonb);
    v_count := pg_catalog.jsonb_array_length(v_rows);
    v_total := v_total + v_count;

    v_tables := v_tables || pg_catalog.jsonb_build_object(v_table, v_rows);
    v_counts := v_counts || pg_catalog.jsonb_build_object(v_table, v_count);
    v_checksums := v_checksums || pg_catalog.jsonb_build_object(
      v_table,
      pg_catalog.md5(public.myshift_backup_canonical_jsonb(v_rows)::text)
    );
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'format', 'MYSHIFT_COMPANY_BACKUP',
    'format_version', 2,
    'created_at', pg_catalog.now(),
    'organization_id', p_organization_id,
    'organization', v_org,
    'tables', v_tables,
    'manifest', pg_catalog.jsonb_build_object(
      'complete', true,
      'table_count', pg_catalog.cardinality(v_allowed_tables),
      'total_records', v_total,
      'record_counts', v_counts,
      'table_md5', v_checksums,
      'checksum_algorithm', 'MD5'
    ),
    'notes', pg_catalog.jsonb_build_array(
      'A manifest complete=true jelzése azt jelenti, hogy minden felsorolt tábla és szervezeti kapcsolat ellenőrzése sikerült.',
      'A táblánkénti rekordszám és MD5 ellenőrző összeg a letöltött JSON későbbi sértetlenségvizsgálatát segíti.',
      'A Supabase Auth-fiókok és hitelesítési adatok nem részei az exportnak.',
      'A meghívók token_hash mezője biztonsági okból kimarad.',
      'A Storage-ban tárolt fájlok bináris tartalma külön mentést igényel.',
      'Ez kézi JSON-export, nem automatikus vagy időzített szerveroldali biztonsági mentés.'
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_export_organization_backup(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_platform_export_organization_backup(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.myshift_platform_export_organization_backup(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_platform_export_organization_backup(uuid) TO authenticated;

COMMENT ON FUNCTION public.myshift_platform_export_organization_backup(uuid) IS
'MYSHIFT: platformfőadmin kézi céges JSON-exportja szigorú táblakapcsolat-ellenőrzéssel és rekordszám/MD5 manifesttel; Auth és hitelesítési adatok nélkül.';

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
     OR pg_catalog.jsonb_object_length(v_record_counts) <> 15
     OR pg_catalog.jsonb_object_length(v_checksums) <> 15 THEN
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

