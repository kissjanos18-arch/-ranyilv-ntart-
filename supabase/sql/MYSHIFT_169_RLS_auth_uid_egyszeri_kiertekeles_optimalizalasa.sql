-- MYSHIFT 169 – RLS auth.uid() egyszeri kiértékelésének optimalizálása
-- Supabase SQL Editor mentési név: MYSHIFT_169_RLS_auth_uid_egyszeri_kiertekeles_optimalizalasa
-- A policy-k jogosultsági feltételei változatlanok; az auth.uid() initplan formára vált,
-- hogy ne soronként kerüljön újra kiértékelésre.

DO $migration$
DECLARE
  v_policy record;
  v_using text;
  v_check text;
  v_expected integer := 15;
  v_updated integer := 0;
BEGIN
  FOR v_policy IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND (tablename, policyname) IN (
        ('myshift_user_data', 'MYSHIFT: saját adatok létrehozása'),
        ('myshift_user_data', 'MYSHIFT: saját adatok módosítása'),
        ('myshift_user_data', 'MYSHIFT: saját adatok olvasása'),
        ('myshift_user_data', 'MYSHIFT: saját adatok törlése'),
        ('organization_drive_gps_points', 'organization_drive_gps_points_insert_own'),
        ('organization_drive_sessions', 'organization_drive_sessions_insert_own'),
        ('organization_notifications', 'organization_notifications_insert_managers'),
        ('organization_notifications', 'organization_notifications_select_own'),
        ('organization_notifications', 'organization_notifications_update_own'),
        ('organization_payroll_monthly_adjustments', 'MYSHIFT: dolgozó saját havi béradat olvasás'),
        ('organization_payroll_monthly_adjustments', 'MYSHIFT: vezetői havi béradat olvasás'),
        ('organization_payroll_settings', 'MYSHIFT: dolgozó saját céges bérbeállítás olvasás'),
        ('organization_payroll_settings', 'MYSHIFT: vezetői céges bérbeállítás olvasás'),
        ('organization_vehicles', 'organization_vehicles_insert_managers'),
        ('organization_vehicles', 'organization_vehicles_select_scope')
      )
  LOOP
    v_using := CASE
      WHEN v_policy.qual IS NULL THEN NULL
      ELSE pg_catalog.replace(v_policy.qual, 'auth.uid()', '(select auth.uid())')
    END;
    v_check := CASE
      WHEN v_policy.with_check IS NULL THEN NULL
      ELSE pg_catalog.replace(v_policy.with_check, 'auth.uid()', '(select auth.uid())')
    END;

    IF v_using IS NOT DISTINCT FROM v_policy.qual
       AND v_check IS NOT DISTINCT FROM v_policy.with_check THEN
      RAISE EXCEPTION 'A(z) %.% policy nem tartalmaz optimalizálható auth.uid() hívást.',
        v_policy.tablename, v_policy.policyname;
    END IF;

    IF v_using IS NOT NULL AND v_check IS NOT NULL THEN
      EXECUTE pg_catalog.format(
        'ALTER POLICY %I ON %I.%I USING (%s) WITH CHECK (%s)',
        v_policy.policyname, v_policy.schemaname, v_policy.tablename, v_using, v_check
      );
    ELSIF v_using IS NOT NULL THEN
      EXECUTE pg_catalog.format(
        'ALTER POLICY %I ON %I.%I USING (%s)',
        v_policy.policyname, v_policy.schemaname, v_policy.tablename, v_using
      );
    ELSE
      EXECUTE pg_catalog.format(
        'ALTER POLICY %I ON %I.%I WITH CHECK (%s)',
        v_policy.policyname, v_policy.schemaname, v_policy.tablename, v_check
      );
    END IF;

    v_updated := v_updated + 1;
  END LOOP;

  IF v_updated <> v_expected THEN
    RAISE EXCEPTION 'RLS optimalizálás: % policy frissült a várt % helyett.',
      v_updated, v_expected;
  END IF;
END;
$migration$;
