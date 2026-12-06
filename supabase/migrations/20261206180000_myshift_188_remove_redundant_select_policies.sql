-- MYSHIFT 188: remove SELECT policies whose predicates are already included
-- verbatim in another permissive SELECT policy on the same table.
-- Effective row visibility is unchanged; this only avoids duplicate RLS checks.

DROP POLICY IF EXISTS "MYSHIFT: cégvezető láthatja a projektcsapatokat"
  ON public.organization_project_members;

DROP POLICY IF EXISTS "MYSHIFT: céges admin teljes munkaidő olvasás"
  ON public.organization_work_entries;

DROP POLICY IF EXISTS "MYSHIFT: cégvezető olvashatja a céges munkaidőket"
  ON public.organization_work_entries;
