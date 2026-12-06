-- MYSHIFT_192_Cegvezeto_orokli_a_ceges_rendszergazdai_jogokat.sql
-- A Cégvezető a céges szerepkör-hierarchia legfelső szintje,
-- ezért a Céges rendszergazdai műveletek jogosultságait is örökli.
-- A védett vezetői tagságok módosítását/törlését külön trigger továbbra is
-- kizárólag platformfőadminnak engedi.

BEGIN;

CREATE OR REPLACE FUNCTION public.myshift_is_org_manager(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.organization_id = p_organization_id
          AND m.user_id = (SELECT auth.uid())
          AND m.status = 'active'
          AND (
              m.role IN ('admin', 'company_admin', 'company_owner')
              OR COALESCE(m.permissions, '{}'::jsonb)
                 @> '{"company_owner": true}'::jsonb
          )
    );
$function$;

COMMENT ON FUNCTION public.myshift_is_org_manager(uuid) IS
'MYSHIFT: aktív legacy admin, Céges rendszergazda vagy Cégvezető (beleértve az egyedi company_owner jogosultságot) céges vezetői jogosultsággal rendelkezik. A védett vezetői tagságokat külön platformfőadmin-védelem óvja.';

COMMIT;
