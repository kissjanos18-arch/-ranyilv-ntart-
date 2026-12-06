-- MYSHIFT_176_Tavollet_beszurasi_RLS_jovahagyasi_szabaly_javitasa.sql
-- A szabadság és betegszabadság mindig pending állapotú kérelmet hoz létre,
-- az általános munkaidő-jóváhagyási beállítástól függetlenül.
-- A normál munkaidő-bejegyzések továbbra is az eredeti beállítást követik.

DROP POLICY IF EXISTS "MYSHIFT: dolgozó saját munkaidőt rögzíthet"
  ON public.organization_work_entries;

CREATE POLICY "MYSHIFT: dolgozó saját munkaidőt rögzíthet"
ON public.organization_work_entries
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND created_by = (SELECT auth.uid())
  AND myshift_is_active_org_member(organization_id, (SELECT auth.uid()))
  AND (project_id IS NULL OR myshift_is_project_member(project_id))
  AND (
    (
      category IN ('vacation', 'sick_leave')
      AND approval_status = 'pending'
    )
    OR
    (
      category NOT IN ('vacation', 'sick_leave')
      AND EXISTS (
        SELECT 1
        FROM public.organizations o
        WHERE o.id = organization_work_entries.organization_id
          AND (
            (o.work_approval_required = true AND organization_work_entries.approval_status = 'pending')
            OR
            (o.work_approval_required = false AND organization_work_entries.approval_status = 'approved')
          )
      )
    )
  )
);