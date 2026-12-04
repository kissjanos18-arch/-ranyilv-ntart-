-- MYSHIFT #102 – Céges jogosultságok egységesítése és saját platformfiók védelme
-- A Cégvezető a céges taglistát is elérheti.
-- A saját céges tagság szerepköre sem RPC-n, sem közvetlen UPDATE-tel nem módosítható.
-- A platformfőadmin jogosultság forrását (myshift_is_platform_admin) ez a migráció NEM módosítja.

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
          AND (
            caller.role IN ('admin', 'company_admin', 'company_owner')
            OR caller.permissions ->> 'company_owner' = 'true'
          )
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

-- Védőtrigger: egy felhasználó a saját organization_members.role mezőjét
-- nem változtathatja meg. A platformszintű főadmin jogosultság külön rendszerben
-- marad, ehhez a triggerhez és a céges szerepkörökhöz nem kapcsolódik.
CREATE OR REPLACE FUNCTION public.myshift_prevent_self_company_role_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
    IF auth.uid() IS NOT NULL
       AND OLD.user_id = auth.uid()
       AND NEW.role IS DISTINCT FROM OLD.role THEN
        RAISE EXCEPTION 'A saját céges szerepköröd nem módosítható ezen a felületen.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS myshift_prevent_self_company_role_change
    ON public.organization_members;

CREATE TRIGGER myshift_prevent_self_company_role_change
BEFORE UPDATE OF role ON public.organization_members
FOR EACH ROW
EXECUTE FUNCTION public.myshift_prevent_self_company_role_change();

REVOKE ALL ON FUNCTION public.myshift_prevent_self_company_role_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_prevent_self_company_role_change() FROM anon;
