-- MYSHIFT #85 – Céges munkacsoport Cégvezető jogosultságának javítása
-- A Cégvezető jogosultság mindkét meglévő formáját kezeli:
-- company_owner szerepkör VAGY permissions.company_owner = true.

CREATE OR REPLACE FUNCTION public.myshift_can_manage_work_groups(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      public.myshift_is_platform_admin()
      OR public.myshift_is_org_owner(p_organization_id)
      OR EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.organization_id = p_organization_id
          AND m.user_id = auth.uid()
          AND m.status = 'active'
          AND (
            m.role IN ('admin', 'company_admin', 'company_owner')
            OR m.permissions ->> 'company_owner' = 'true'
          )
      )
    );
$function$;

REVOKE ALL ON FUNCTION public.myshift_can_manage_work_groups(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_can_manage_work_groups(uuid) TO authenticated;
