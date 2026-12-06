-- MYSHIFT_161_Projektfelelos_emailcim_hozzaferesenek_korlatozasa.sql
-- A projektfelelős a munkatársak projekt-hozzárendeléséhez szükséges
-- nevét és belső azonosítóját láthatja, a teljes céges e-mail-címlistát nem.

CREATE OR REPLACE FUNCTION public.myshift_company_project_member_options(
  p_organization_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL OR p_organization_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.organization_members AS caller
    JOIN public.organization_project_members AS pm
      ON pm.organization_id = caller.organization_id
     AND pm.user_id = caller.user_id
    WHERE caller.organization_id = p_organization_id
      AND caller.user_id = v_user_id
      AND caller.status = 'active'
      AND pm.project_role = 'manager'
  ) THEN
    RAISE EXCEPTION 'A munkatárslista megtekintéséhez aktív projektfelelősi jogosultság szükséges.'
      USING ERRCODE = '42501';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'members',
    COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'user_id', m.user_id,
          'name', COALESCE(
            NULLIF(pg_catalog.btrim(d.data #>> '{settings,name}'), ''),
            NULLIF(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
            NULLIF(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
            'Munkatárs'
          ),
          'status', m.status
        )
        ORDER BY m.created_at
      )
      FROM public.organization_members AS m
      LEFT JOIN auth.users AS u ON u.id = m.user_id
      LEFT JOIN public.myshift_user_data AS d ON d.user_id = m.user_id
      WHERE m.organization_id = p_organization_id
        AND m.status = 'active'
    ), '[]'::jsonb)
  );
END;
$function$;
