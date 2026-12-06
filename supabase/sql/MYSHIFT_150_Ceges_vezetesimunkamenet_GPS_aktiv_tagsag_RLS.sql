-- MYSHIFT 150: vezetési munkamenetek és GPS-pontok hozzáférése
-- csak aktív cégtagság mellett legyen elérhető.
-- A csoportvezetői betekintés csak aktív csoporttagokra terjedjen ki.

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
      user_id = (SELECT auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.organization_members caller
        WHERE caller.organization_id = organization_drive_sessions.organization_id
          AND caller.user_id = (SELECT auth.uid())
          AND caller.status = 'active'
          AND (
            caller.role IN ('company_owner', 'company_admin', 'admin')
            OR (
              caller.role = 'group_leader'
              AND caller.work_group_id IS NOT NULL
              AND EXISTS (
                SELECT 1
                FROM public.organization_members target
                WHERE target.organization_id = organization_drive_sessions.organization_id
                  AND target.user_id = organization_drive_sessions.user_id
                  AND target.status = 'active'
                  AND target.work_group_id = caller.work_group_id
              )
            )
          )
      )
    )
  );

DROP POLICY IF EXISTS organization_drive_sessions_update_own
  ON public.organization_drive_sessions;
CREATE POLICY organization_drive_sessions_update_own
  ON public.organization_drive_sessions
  FOR UPDATE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.organization_members m
      WHERE m.organization_id = organization_drive_sessions.organization_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.organization_members m
      WHERE m.organization_id = organization_drive_sessions.organization_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
    AND (
      vehicle_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.organization_vehicles v
        WHERE v.id = organization_drive_sessions.vehicle_id
          AND v.organization_id = organization_drive_sessions.organization_id
          AND v.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS organization_drive_sessions_delete_own
  ON public.organization_drive_sessions;
CREATE POLICY organization_drive_sessions_delete_own
  ON public.organization_drive_sessions
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.organization_members m
      WHERE m.organization_id = organization_drive_sessions.organization_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
  );

DROP POLICY IF EXISTS organization_drive_gps_points_delete_own
  ON public.organization_drive_gps_points;
CREATE POLICY organization_drive_gps_points_delete_own
  ON public.organization_drive_gps_points
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.organization_drive_sessions s
      JOIN public.organization_members m
        ON m.organization_id = s.organization_id
       AND m.user_id = s.user_id
      WHERE s.id = organization_drive_gps_points.session_id
        AND s.organization_id = organization_drive_gps_points.organization_id
        AND s.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
  );

-- A GPS SELECT policy is intentionally kept parent-session-scoped:
-- its parent session SELECT policy now enforces active membership and role scope.
