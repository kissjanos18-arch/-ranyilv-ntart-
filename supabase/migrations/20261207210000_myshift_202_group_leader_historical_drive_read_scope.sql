-- MYSHIFT 202: group leaders retain read-only access to historical driving
-- records and GPS details for former members of their work group.
-- The caller must still be an active group leader in the organization.
-- Only the target member's active-status condition is removed.

DROP POLICY IF EXISTS organization_drives_select_scope
  ON public.organization_drives;
CREATE POLICY organization_drives_select_scope
ON public.organization_drives
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.organization_members caller
    WHERE caller.organization_id = organization_drives.organization_id
      AND caller.user_id = (SELECT auth.uid())
      AND caller.status = 'active'
  )
  AND (
    organization_drives.user_id = (SELECT auth.uid())
    OR public.myshift_is_org_manager(organization_drives.organization_id)
    OR EXISTS (
      SELECT 1
      FROM public.organization_members caller
      WHERE caller.organization_id = organization_drives.organization_id
        AND caller.user_id = (SELECT auth.uid())
        AND caller.status = 'active'
        AND caller.role = 'office_admin'
    )
    OR (
      organization_drives.project_id IS NOT NULL
      AND public.myshift_is_project_manager(organization_drives.project_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.organization_members caller
      JOIN public.organization_members target
        ON target.organization_id = caller.organization_id
       AND target.work_group_id = caller.work_group_id
      WHERE caller.organization_id = organization_drives.organization_id
        AND caller.user_id = (SELECT auth.uid())
        AND caller.status = 'active'
        AND caller.role = 'group_leader'
        AND caller.work_group_id IS NOT NULL
        AND target.user_id = organization_drives.user_id
    )
  )
);

DROP POLICY IF EXISTS organization_drive_sessions_select_scope
  ON public.organization_drive_sessions;
CREATE POLICY organization_drive_sessions_select_scope
ON public.organization_drive_sessions
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.organization_members caller
    WHERE caller.organization_id = organization_drive_sessions.organization_id
      AND caller.user_id = (SELECT auth.uid())
      AND caller.status = 'active'
  )
  AND (
    organization_drive_sessions.user_id = (SELECT auth.uid())
    OR public.myshift_is_org_manager(organization_drive_sessions.organization_id)
    OR (
      organization_drive_sessions.project_id IS NOT NULL
      AND public.myshift_is_project_manager(organization_drive_sessions.project_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.organization_members caller
      JOIN public.organization_members target
        ON target.organization_id = caller.organization_id
       AND target.work_group_id = caller.work_group_id
      WHERE caller.organization_id = organization_drive_sessions.organization_id
        AND caller.user_id = (SELECT auth.uid())
        AND caller.status = 'active'
        AND caller.role = 'group_leader'
        AND caller.work_group_id IS NOT NULL
        AND target.user_id = organization_drive_sessions.user_id
    )
  )
);

DROP POLICY IF EXISTS organization_drive_gps_points_select_scope
  ON public.organization_drive_gps_points;
CREATE POLICY organization_drive_gps_points_select_scope
ON public.organization_drive_gps_points
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.organization_drive_sessions s
    JOIN public.organization_members caller
      ON caller.organization_id = s.organization_id
     AND caller.user_id = (SELECT auth.uid())
     AND caller.status = 'active'
    WHERE s.id = organization_drive_gps_points.session_id
      AND s.organization_id = organization_drive_gps_points.organization_id
      AND s.user_id = organization_drive_gps_points.user_id
      AND (
        s.user_id = (SELECT auth.uid())
        OR public.myshift_is_org_manager(s.organization_id)
        OR (
          s.project_id IS NOT NULL
          AND public.myshift_is_project_manager(s.project_id)
        )
        OR (
          caller.role = 'group_leader'
          AND caller.work_group_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.organization_members target
            WHERE target.organization_id = s.organization_id
              AND target.user_id = s.user_id
              AND target.work_group_id = caller.work_group_id
          )
        )
      )
  )
);
