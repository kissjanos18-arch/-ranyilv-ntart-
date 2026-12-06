-- MYSHIFT 168 – Anonim és nem futásidejű táblajogosultságok szűkítése
-- Supabase SQL Editor mentési név: MYSHIFT_168_Anon_es_felesleges_tabla_jogosultsagok_szűkítése
-- A RLS szabályok megmaradnak; az anon szerepkör nem kap közvetlen céges táblajogot.
-- Az authenticated szerepkörtől csak a kliensműködéshez nem szükséges TRUNCATE,
-- REFERENCES és TRIGGER jogosultságokat vonjuk vissza.

DO $migration$
DECLARE
  v_policy record;
BEGIN
  REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;
  REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon;
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;

  -- A korábban PUBLIC-re tett, de bejelentkezett cégvezetői ellenőrzést használó
  -- policy-k kizárólag hitelesített felhasználókra vonatkozzanak.
  FOR v_policy IN
    SELECT schemaname, tablename, policyname
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND 'public' = ANY(roles)
  LOOP
    EXECUTE pg_catalog.format(
      'ALTER POLICY %I ON %I.%I TO authenticated',
      v_policy.policyname,
      v_policy.schemaname,
      v_policy.tablename
    );
  END LOOP;
END;
$migration$;

DO $verify$
DECLARE
  v_anon_table_grants integer;
  v_anon_sequence_grants integer;
  v_authenticated_dangerous_grants integer;
  v_public_policies integer;
BEGIN
  SELECT count(*) INTO v_anon_table_grants
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'anon';

  SELECT count(*) INTO v_anon_sequence_grants
  FROM information_schema.role_usage_grants
  WHERE object_schema = 'public' AND grantee = 'anon';

  SELECT count(*) INTO v_authenticated_dangerous_grants
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public'
    AND grantee = 'authenticated'
    AND privilege_type IN ('TRUNCATE','REFERENCES','TRIGGER');

  SELECT count(*) INTO v_public_policies
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public' AND 'public' = ANY(roles);

  IF v_anon_table_grants > 0
     OR v_authenticated_dangerous_grants > 0
     OR v_public_policies > 0 THEN
    RAISE EXCEPTION
      'Jogosultság-ellenőrzés sikertelen: anon_table=%, anon_sequence=%, authenticated_dangerous=%, public_policies=%',
      v_anon_table_grants, v_anon_sequence_grants,
      v_authenticated_dangerous_grants, v_public_policies;
  END IF;
END;
$verify$;
