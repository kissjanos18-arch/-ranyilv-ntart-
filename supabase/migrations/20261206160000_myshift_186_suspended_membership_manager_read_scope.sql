-- MYSHIFT 186: felfüggesztett tagság melletti vezetői olvasási jogosultságok megőrzése

DROP POLICY IF EXISTS "MYSHIFT: jogosultak olvashatják a munkaidőket"
  ON public.organization_work_entries;
CREATE POLICY "MYSHIFT: jogosultak olvashatják a munkaidőket"
ON public.organization_work_entries
FOR SELECT TO authenticated
USING (
  (
    user_id = (SELECT auth.uid())
    AND public.myshift_is_active_org_member(
      organization_id,
      (SELECT auth.uid())
    )
  )
  OR public.myshift_is_org_owner(organization_id)
  OR public.myshift_is_org_manager(organization_id)
  OR public.myshift_is_org_admin(organization_id)
  OR public.myshift_is_org_accountant(organization_id)
  OR (
    project_id IS NOT NULL
    AND public.myshift_is_project_manager(project_id)
  )
);

DROP POLICY IF EXISTS "MYSHIFT: jogosultak láthatják a projektcsapatot"
  ON public.organization_project_members;
CREATE POLICY "MYSHIFT: jogosultak láthatják a projektcsapatot"
ON public.organization_project_members
FOR SELECT TO authenticated
USING (
  public.myshift_is_org_owner(organization_id)
  OR public.myshift_is_org_manager(organization_id)
  OR (
    user_id = (SELECT auth.uid())
    AND public.myshift_is_active_org_member(
      organization_id,
      (SELECT auth.uid())
    )
  )
  OR public.myshift_is_project_manager(project_id)
);
