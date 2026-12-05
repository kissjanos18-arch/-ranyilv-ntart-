-- MYSHIFT #142 – Irodai ügyintéző teljes céges béradat-olvasási jogosultsága
-- SQL Editor mentési név: MYSHIFT_142_Irodai_ugyintezo_beradat_olvasasi_jogosultsag
--
-- Az Irodai ügyintéző a jóváhagyott szerepkörmodell szerint teljes céges
-- bérkimutatást MEGTEKINTHET és exportálhat, de béradatot nem módosíthat.
-- A meglévő saját rekord SELECT és vezetői ALL/SELECT szabályok változatlanok.

BEGIN;

DROP POLICY IF EXISTS "MYSHIFT: irodai ügyintéző teljes céges bérbeállítás olvasás"
  ON public.organization_payroll_settings;

CREATE POLICY "MYSHIFT: irodai ügyintéző teljes céges bérbeállítás olvasás"
ON public.organization_payroll_settings
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = organization_payroll_settings.organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
      AND m.role = 'office_admin'
  )
);

DROP POLICY IF EXISTS "MYSHIFT: irodai ügyintéző teljes céges havi béradat olvasás"
  ON public.organization_payroll_monthly_adjustments;

CREATE POLICY "MYSHIFT: irodai ügyintéző teljes céges havi béradat olvasás"
ON public.organization_payroll_monthly_adjustments
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = organization_payroll_monthly_adjustments.organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.status = 'active'
      AND m.role = 'office_admin'
  )
);

DO $validation$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'organization_payroll_settings'
      AND policyname = 'MYSHIFT: irodai ügyintéző teljes céges bérbeállítás olvasás'
      AND cmd = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'Hiányzik az irodai ügyintéző bérbeállítás SELECT policy.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'organization_payroll_monthly_adjustments'
      AND policyname = 'MYSHIFT: irodai ügyintéző teljes céges havi béradat olvasás'
      AND cmd = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'Hiányzik az irodai ügyintéző havi béradat SELECT policy.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.organization_payroll_settings'::regclass
      AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.organization_payroll_monthly_adjustments'::regclass
      AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'A bértáblák RLS-védelme nem aktív.';
  END IF;
END;
$validation$;

COMMIT;
