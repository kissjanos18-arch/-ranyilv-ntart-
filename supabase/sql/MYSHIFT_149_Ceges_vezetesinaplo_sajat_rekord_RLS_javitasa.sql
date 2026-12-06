-- MYSHIFT 149: a broad ALL policy previously bypassed the own-row
-- INSERT/DELETE policies on organization_drives. Remove it and make every
-- remaining write/read scope require active membership.

DROP POLICY IF EXISTS "MYSHIFT: vezetési napló csak aktív cégtagnak"
  ON public.organization_drives;

DROP POLICY IF EXISTS organization_drives_insert_own
  ON public.organization_drives;
CREATE POLICY organization_drives_insert_own
  ON public.organization_drives
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.organization_members m
      WHERE m.organization_id = organization_drives.organization_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
    AND (
      vehicle_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.organization_vehicles v
        WHERE v.id = organization_drives.vehicle_id
          AND v.organization_id = organization_drives.organization_id
          AND v.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS organization_drives_delete_scope
  ON public.organization_drives;
CREATE POLICY organization_drives_delete_scope
  ON public.organization_drives
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.organization_members m
      WHERE m.organization_id = organization_drives.organization_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
  );

DROP POLICY IF EXISTS organization_drives_select_scope
  ON public.organization_drives;
CREATE POLICY organization_drives_select_scope
  ON public.organization_drives
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.organization_members m
      WHERE m.organization_id = organization_drives.organization_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
    AND (
      user_id = (SELECT auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.organization_id = organization_drives.organization_id
          AND m.user_id = (SELECT auth.uid())
          AND m.status = 'active'
          AND (
            m.role IN ('company_owner', 'company_admin', 'admin', 'office_admin')
            OR (
              m.role = 'group_leader'
              AND m.work_group_id IS NOT NULL
              AND EXISTS (
                SELECT 1
                FROM public.organization_members target_member
                WHERE target_member.organization_id = organization_drives.organization_id
                  AND target_member.user_id = organization_drives.user_id
                  AND target_member.status = 'active'
                  AND target_member.work_group_id = m.work_group_id
              )
            )
          )
      )
    )
  );

-- Deliberately no UPDATE policy: manual drive records are append/delete-own,
-- not editable. No company-wide write privilege is introduced.
