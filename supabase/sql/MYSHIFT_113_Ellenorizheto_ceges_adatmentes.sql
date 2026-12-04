-- MYSHIFT #113 – Ellenorizhető céges adatmentés
-- Supabase SQL Editor mentési név: MYSHIFT_113_Ellenorizheto_ceges_adatmentes
--
-- A #112 export biztonságos, szigorúbb változata:
-- * nem hagy ki csendben hiányzó táblát vagy szervezeti kapcsolatot;
-- * a GPS-pontokat a hozzájuk tartozó céges vezetési munkameneten keresztül exportálja;
-- * táblánként rekordszámot és MD5 ellenőrző összeget ad a manifesthez;
-- * a klienssel kompatibilis marad: a format és tables mezők változatlanok.
--
-- Nem exportál Auth-hitelesítési adatokat, token_hash mezőt vagy Storage-binárisokat.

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
      pg_catalog.md5(v_rows::text)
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
