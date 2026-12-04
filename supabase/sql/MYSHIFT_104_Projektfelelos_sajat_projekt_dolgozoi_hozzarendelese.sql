-- MYSHIFT #104 – Projektfelelős saját projektjének dolgozói hozzárendelése
-- A projektfelelős a saját projektjéhez aktív céges dolgozót rendelhet.
-- Projektfelelőst továbbra is kizárólag céges rendszergazda jelölhet ki.

DROP POLICY IF EXISTS "MYSHIFT: csak admin rendelhet dolgozót"
  ON public.organization_project_members;

CREATE POLICY "MYSHIFT: admin vagy saját projekt felelőse rendelhet dolgozót"
  ON public.organization_project_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      public.myshift_is_org_manager(organization_id)
      AND public.myshift_is_active_org_member(organization_id, user_id)
    )
    OR
    (
      public.myshift_is_project_manager(project_id)
      AND project_role = 'worker'
      AND public.myshift_is_active_org_member(organization_id, user_id)
    )
  );

-- Szűk, csak név- és e-mail-alapú lista a projektfelelősök hozzárendelő felületéhez.
-- Nem ad vissza céges szerepköröket, jogosultságokat vagy egyéb személyes adatokat.
CREATE OR REPLACE FUNCTION public.myshift_company_project_member_options(
  p_organization_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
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

  RETURN jsonb_build_object(
    'members',
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'user_id', m.user_id,
          'name', COALESCE(
            NULLIF(pg_catalog.btrim(d.data #>> '{settings,name}'), ''),
            NULLIF(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
            NULLIF(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
            'Munkatárs'
          ),
          'email', u.email,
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

REVOKE ALL ON FUNCTION public.myshift_company_project_member_options(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_company_project_member_options(uuid) TO authenticated;
