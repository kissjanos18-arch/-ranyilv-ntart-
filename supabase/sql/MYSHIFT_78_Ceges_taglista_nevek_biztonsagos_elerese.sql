-- MYSHIFT_78_Ceges_taglista_nevek_biztonsagos_elerese
-- A céges rendszergazda kizárólag a saját szervezete tagjainak alapazonosítóit és megjelenített nevét kérheti le.
-- A myshift_user_data teljes JSONB tartalma soha nem kerül visszaadásra.

CREATE OR REPLACE FUNCTION public.myshift_company_members_overview(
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
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Bejelentkezés szükséges'
            USING ERRCODE = '42501';
    END IF;

    IF p_organization_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.organization_members AS caller
        WHERE caller.organization_id = p_organization_id
          AND caller.user_id = v_user_id
          AND caller.status = 'active'
          AND caller.role IN ('admin', 'company_admin')
    ) THEN
        RAISE EXCEPTION 'Nincs jogosultság a cég munkatársainak megtekintéséhez'
            USING ERRCODE = '42501';
    END IF;

    RETURN jsonb_build_object(
        'members',
        COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'name', COALESCE(
                        NULLIF(pg_catalog.btrim(d.data #>> '{settings,name}'), ''),
                        NULLIF(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
                        NULLIF(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
                        'Munkatárs'
                    ),
                    'email', u.email,
                    'role', m.role,
                    'status', m.status,
                    'permissions', m.permissions,
                    'created_at', m.created_at,
                    'id', m.id,
                    'user_id', m.user_id
                )
                ORDER BY m.created_at
            )
            FROM public.organization_members AS m
            LEFT JOIN auth.users AS u
                ON u.id = m.user_id
            LEFT JOIN public.myshift_user_data AS d
                ON d.user_id = m.user_id
            WHERE m.organization_id = p_organization_id
        ), '[]'::jsonb)
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_company_members_overview(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_company_members_overview(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.myshift_company_members_overview(uuid) TO authenticated;
