-- MYSHIFT 185: felfüggesztett tagság saját céges adatainak olvasási korlátozása
-- A személyes fiókadatok (myshift_user_data) saját olvasása változatlan marad.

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
  public.myshift_is_org_manager(organization_id)
  OR (
    user_id = (SELECT auth.uid())
    AND public.myshift_is_active_org_member(
      organization_id,
      (SELECT auth.uid())
    )
  )
  OR public.myshift_is_project_manager(project_id)
);

DROP POLICY IF EXISTS "MYSHIFT: javítási kérelmek olvasása"
  ON public.organization_work_entry_edit_requests;
CREATE POLICY "MYSHIFT: javítási kérelmek olvasása"
ON public.organization_work_entry_edit_requests
FOR SELECT TO authenticated
USING (
  (
    requested_by = (SELECT auth.uid())
    AND public.myshift_is_active_org_member(
      organization_id,
      (SELECT auth.uid())
    )
  )
  OR public.myshift_is_org_owner(organization_id)
  OR public.myshift_is_org_manager(organization_id)
  OR (
    work_entry_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.organization_work_entries e
      WHERE e.id = organization_work_entry_edit_requests.work_entry_id
        AND e.organization_id = organization_work_entry_edit_requests.organization_id
        AND (
          (
            e.project_id IS NOT NULL
            AND public.myshift_is_project_manager(e.project_id)
          )
          OR public.myshift_is_group_leader_for_work_entry(
            e.organization_id,
            e.user_id
          )
        )
    )
  )
);
