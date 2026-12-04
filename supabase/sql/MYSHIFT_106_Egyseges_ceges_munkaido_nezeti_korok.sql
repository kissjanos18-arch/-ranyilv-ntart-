-- MYSHIFT #106 – Egységes céges munkaidő-nézeti körök
-- Mentési név: MYSHIFT_106_Egyseges_ceges_munkaido_nezeti_korok
--
-- A kliens csak azokat a munkatársakat listázhatja naptárban/idővonalon,
-- akiknek a munkaidejét a szerveroldali RLS alapján is megtekintheti:
-- admin és Cégvezető: teljes aktív céges tagság;
-- Irodai ügyintéző: teljes aktív céges munkaidő-áttekintés, döntési jog nélkül;
-- Csoportvezető: kizárólag a saját aktív munkacsoportja;
-- Projektfelelős: kizárólag a saját projektjeihez rendelt aktív tagok;
-- Dolgozó: kizárólag saját maga.
CREATE OR REPLACE FUNCTION public.myshift_company_work_scope_members(
  p_organization_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_caller public.organization_members%ROWTYPE;
  v_is_wide boolean;
  v_members jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_organization_id IS NULL THEN
    RAISE EXCEPTION 'Bejelentkezés és érvényes céges munkaterület szükséges.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO v_caller
  FROM public.organization_members
  WHERE organization_id = p_organization_id
    AND user_id = auth.uid()
    AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ehhez a céges munkaterülethez nincs aktív tagságod.'
      USING ERRCODE = '42501';
  END IF;

  v_is_wide :=
    v_caller.role IN ('admin', 'company_admin', 'company_owner', 'office_admin')
    OR v_caller.permissions ->> 'company_owner' = 'true';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'user_id', m.user_id,
        'name', COALESCE(
          NULLIF(pg_catalog.btrim(ud.data #>> '{settings,name}'), ''),
          NULLIF(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
          NULLIF(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
          NULLIF(pg_catalog.btrim(u.raw_user_meta_data ->> 'display_name'), ''),
          'Munkatárs'
        ),
        'email', u.email,
        'role', m.role,
        'work_group_id', m.work_group_id
      )
      ORDER BY pg_catalog.lower(COALESCE(u.email, ''))
    ),
    '[]'::jsonb
  )
  INTO v_members
  FROM public.organization_members m
  LEFT JOIN auth.users u ON u.id = m.user_id
  LEFT JOIN public.myshift_user_data ud ON ud.user_id = m.user_id
  WHERE m.organization_id = p_organization_id
    AND m.status = 'active'
    AND (
      v_is_wide
      OR m.user_id = auth.uid()
      OR (
        v_caller.role = 'group_leader'
        AND v_caller.work_group_id IS NOT NULL
        AND m.work_group_id = v_caller.work_group_id
      )
      OR EXISTS (
        SELECT 1
        FROM public.organization_project_members own_pm
        JOIN public.organization_project_members target_pm
          ON target_pm.organization_id = own_pm.organization_id
         AND target_pm.project_id = own_pm.project_id
        WHERE own_pm.organization_id = p_organization_id
          AND own_pm.user_id = auth.uid()
          AND own_pm.project_role = 'manager'
          AND target_pm.user_id = m.user_id
      )
    );

  RETURN jsonb_build_object('members', v_members);
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_company_work_scope_members(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_company_work_scope_members(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.myshift_company_work_scope_members(uuid) TO authenticated;

COMMENT ON FUNCTION public.myshift_company_work_scope_members(uuid) IS
'MYSHIFT: szerepkörhöz kötött munkatársi kör a céges naptárhoz, idővonalhoz és jelentésekhez; az adatelérést továbbra is az RLS korlátozza.';
