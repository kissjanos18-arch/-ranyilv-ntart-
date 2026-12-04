-- MYSHIFT #105 – Projektfelelős és műveleti napló jogosultságainak szűkítése
-- A projektfelelős kizárólag a saját projektcsapatát kezelheti;
-- a projekt törzsadatait nem módosíthatja.
-- A teljes céges műveleti napló kizárólag Cégvezetőnek és céges adminnak látható.

-- A projekt törzsadatainak módosítása kizárólag céges adminisztrátori jog.
DROP POLICY IF EXISTS "MYSHIFT: admin vagy projektfelelős módosíthat"
  ON public.organization_projects;

DROP POLICY IF EXISTS "MYSHIFT: csak céges admin módosíthat projektet"
  ON public.organization_projects;

CREATE POLICY "MYSHIFT: csak céges admin módosíthat projektet"
ON public.organization_projects
FOR UPDATE
TO authenticated
USING (public.myshift_is_org_manager(organization_id))
WITH CHECK (public.myshift_is_org_manager(organization_id));

-- A projektfelelős nem láthatja a teljes vállalati auditnaplót.
-- A Cégvezető külön, meglévő owner policy-je változatlanul érvényesül.
DROP POLICY IF EXISTS "MYSHIFT: Admin és projektfelelős megtekintheti a naplót"
  ON public.organization_audit_log;

DROP POLICY IF EXISTS "MYSHIFT: céges admin olvashatja a műveleti naplót"
  ON public.organization_audit_log;

CREATE POLICY "MYSHIFT: céges admin olvashatja a műveleti naplót"
ON public.organization_audit_log
FOR SELECT
TO authenticated
USING (public.myshift_is_org_manager(organization_id));

-- Megjegyzés: a munkaidő SELECT szabályai szándékosan több, egymást kiegészítő
-- RLS policy-ben vannak: saját bejegyzés, céges admin/könyvelő, saját csoport
-- csoportvezetőnek, aktív tagságú irodai ügyintéző, illetve saját projekt
-- projektfelelősnek. A PostgreSQL permissive SELECT policy-k OR kapcsolatban
-- érvényesülnek; ezek összeadódása önmagában nem jogosultsági hiba.
-- A #103 már aktív tagsághoz köti az office_admin olvasási policy-t,
-- a jóváhagyási RPC pedig külön kizárja az office_admin szerepkört.
