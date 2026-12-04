-- MYSHIFT #112 – Ingyenes, központi céges adatmentés (kézi export)
-- Supabase SQL Editor mentési név: MYSHIFT_112_Ingyenes_kozponti_ceges_adatexport
--
-- Csak platformfőadmin hívhatja. Egyetlen szervezet adatait exportálja,
-- kizárólag a jóváhagyott céges táblákból. Nem exportál auth.users rekordokat,
-- hitelesítési adatokat, token hash-eket vagy Storage-fájlok bináris tartalmát.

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
  v_table text;
  v_rows jsonb;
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
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = v_table
        AND c.column_name = 'organization_id'
    ) THEN
      EXECUTE pg_catalog.format(
        'SELECT COALESCE(pg_catalog.jsonb_agg(row_data), ''[]''::jsonb)
           FROM (
             SELECT CASE WHEN $2 = ''organization_invitations''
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

      v_tables := v_tables || pg_catalog.jsonb_build_object(v_table, COALESCE(v_rows, '[]'::jsonb));
    END IF;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'format', 'MYSHIFT_COMPANY_BACKUP',
    'format_version', 1,
    'created_at', pg_catalog.now(),
    'organization_id', p_organization_id,
    'organization', v_org,
    'tables', v_tables,
    'notes', pg_catalog.jsonb_build_array(
      'A mentés a kiválasztott vállalkozás jóváhagyott adatköreit tartalmazza.',
      'A Supabase Auth-fiókok és hitelesítési adatok nem részei az exportnak.',
      'A meghívók token_hash mezője biztonsági okból kimarad.',
      'A Storage-ban tárolt fájlok bináris tartalma külön mentést igényel.'
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_export_organization_backup(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_platform_export_organization_backup(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.myshift_platform_export_organization_backup(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_platform_export_organization_backup(uuid) TO authenticated;

COMMENT ON FUNCTION public.myshift_platform_export_organization_backup(uuid) IS
'MYSHIFT: platformfőadmin által indítható, szervezetenkénti JSON adatmentés; Auth és hitelesítési adatok nélkül.';
