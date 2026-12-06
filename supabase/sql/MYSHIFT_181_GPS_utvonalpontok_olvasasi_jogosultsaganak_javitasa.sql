-- MYSHIFT_181_GPS_utvonalpontok_olvasasi_jogosultsaganak_javitasa.sql
-- A GPS pontok olvasása ugyanazt a hozzáférési kört követi, mint a munkameneté.

DROP POLICY IF EXISTS organization_drive_gps_points_select_scope
  ON public.organization_drive_gps_points;

CREATE POLICY organization_drive_gps_points_select_scope
ON public.organization_drive_gps_points
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.organization_drive_sessions AS s
    JOIN public.organization_members AS caller
      ON caller.organization_id = s.organization_id
     AND caller.user_id = (SELECT auth.uid())
     AND caller.status = 'active'
    WHERE s.id = organization_drive_gps_points.session_id
      AND s.organization_id = organization_drive_gps_points.organization_id
      AND (
        s.user_id = (SELECT auth.uid())
        OR caller.role IN ('company_owner', 'company_admin', 'admin')
        OR (
          caller.role = 'group_leader'
          AND caller.work_group_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.organization_members AS target
            WHERE target.organization_id = s.organization_id
              AND target.user_id = s.user_id
              AND target.status = 'active'
              AND target.work_group_id = caller.work_group_id
          )
        )
      )
  )
);
