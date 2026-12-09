-- MYSHIFT 210: JOB FILE táblák legkisebb szükséges SQL-jogosultságai
-- Az RLS nem helyettesíti a tábla-szintű TRUNCATE/REFERENCES/TRIGGER jogok korlátozását.
-- Az anon szerepkörnek nincs szüksége közvetlen hozzáférésre ezekhez a metaadatokhoz.

REVOKE ALL PRIVILEGES ON TABLE
  public.organization_job_folders,
  public.organization_job_files
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.organization_job_folders,
  public.organization_job_files
TO authenticated;

-- A service_role és a táblatulajdonos meglévő adminisztratív jogosultságai változatlanok.
