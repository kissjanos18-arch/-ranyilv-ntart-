-- MYSHIFT 204: keep the historical group-membership RLS helper out
-- of the PostgREST-exposed public schema. RLS can still invoke it through
-- the granted private-schema usage and function EXECUTE privileges.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.myshift_is_group_leader_for_historical_member(
  p_organization_id uuid,
  p_target_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    (SELECT auth.uid()) IS NOT NULL
    AND p_target_user_id IS NOT NULL
    AND p_target_user_id <> (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.organization_members leader
      JOIN public.organization_members target
        ON target.organization_id = leader.organization_id
       AND target.work_group_id = leader.work_group_id
      WHERE leader.organization_id = p_organization_id
        AND leader.user_id = (SELECT auth.uid())
        AND leader.status = 'active'
        AND leader.role = 'group_leader'
        AND leader.work_group_id IS NOT NULL
        AND target.user_id = p_target_user_id
        AND target.status IN ('active', 'suspended')
    );
$function$;

REVOKE ALL ON FUNCTION private.myshift_is_group_leader_for_historical_member(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.myshift_is_group_leader_for_historical_member(uuid, uuid)
  TO authenticated;

DROP FUNCTION IF EXISTS public.myshift_is_group_leader_for_historical_member(uuid, uuid);

DROP POLICY IF EXISTS organization_drives_select_scope
  ON public.organization_drives;
CREATE POLICY organization_drives_select_scope
ON public.organization_drives
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.organization_members caller
    WHERE caller.organization_id = organization_drives.organization_id
      AND caller.user_id = (SELECT auth.uid())
      AND caller.status = 'active'
  )
  AND (
    organization_drives.user_id = (SELECT auth.uid())
    OR public.myshift_is_org_manager(organization_drives.organization_id)
    OR EXISTS (
      SELECT 1 FROM public.organization_members caller
      WHERE caller.organization_id = organization_drives.organization_id
        AND caller.user_id = (SELECT auth.uid())
        AND caller.status = 'active'
        AND caller.role = 'office_admin'
    )
    OR (
      organization_drives.project_id IS NOT NULL
      AND public.myshift_is_project_manager(organization_drives.project_id)
    )
    OR private.myshift_is_group_leader_for_historical_member(
      organization_drives.organization_id,
      organization_drives.user_id
    )
  )
);

DROP POLICY IF EXISTS organization_drive_sessions_select_scope
  ON public.organization_drive_sessions;
CREATE POLICY organization_drive_sessions_select_scope
ON public.organization_drive_sessions
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.organization_members caller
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
    OR private.myshift_is_group_leader_for_historical_member(
      organization_drive_sessions.organization_id,
      organization_drive_sessions.user_id
    )
  )
);

DROP POLICY IF EXISTS organization_drive_gps_points_select_scope
  ON public.organization_drive_gps_points;
CREATE POLICY organization_drive_gps_points_select_scope
ON public.organization_drive_gps_points
FOR SELECT TO authenticated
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
        OR private.myshift_is_group_leader_for_historical_member(
          s.organization_id,
          s.user_id
        )
      )
  )
);
