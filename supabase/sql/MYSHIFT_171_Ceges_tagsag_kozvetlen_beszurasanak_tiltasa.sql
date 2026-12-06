-- MYSHIFT #171 – Közvetlen céges tagság-beszúrás tiltása
-- Migration: myshift_171_restrict_direct_company_membership_insert
--
-- Új céges tagság kizárólag ellenőrzött szerveroldali folyamaton keresztül
-- jöhet létre: kezdeti szervezet létrehozása (SECURITY DEFINER RPC),
-- illetve meghívó elfogadása (service_role-only atomikus RPC).
-- Ezzel megszűnik, hogy egy authenticated céges vezető meghívás elfogadása
-- nélkül közvetlenül tagságot hozzon létre más felhasználónak.
--
-- A meglévő kezdeti admin létrehozási és meghívás-elfogadási RPC-k
-- SECURITY DEFINER / service_role jogosultsággal továbbra is működnek.

REVOKE INSERT ON TABLE public.organization_members FROM authenticated;
REVOKE INSERT (
  id,
  organization_id,
  user_id,
  role,
  status,
  permissions,
  work_group_id,
  created_at
) ON TABLE public.organization_members FROM authenticated;

DROP POLICY IF EXISTS "MYSHIFT: biztonságos tagság létrehozás"
  ON public.organization_members;
