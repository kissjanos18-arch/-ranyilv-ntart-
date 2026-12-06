-- MYSHIFT_157_Ceges_beradatok_kozvetlen_tabla_irasanak_tiltasa.sql
-- A céges béradatok módosítása kizárólag az atomikus RPC-n keresztül történhet.
-- A meglévő SELECT szabályok megmaradnak a vezetők, irodai ügyintézők és dolgozók számára.

DROP POLICY IF EXISTS "MYSHIFT: vezetői céges bérbeállítás írás"
  ON public.organization_payroll_settings;

DROP POLICY IF EXISTS "MYSHIFT: vezetői havi béradat írás"
  ON public.organization_payroll_monthly_adjustments;
