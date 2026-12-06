-- MYSHIFT_191_Cegvezeto_orokolt_naplo_es_meghivo_jogosultsag.sql
-- A Cégvezető a céges jogosultsági modell legfelső szerepköre:
-- a műveleti naplót megtekintheti és a függő meghívásokat visszavonhatja.
-- A meglévő Céges rendszergazda és projektvezető jogosultságok változatlanok.

BEGIN;

CREATE OR REPLACE FUNCTION public.myshift_can_view_org_audit(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT
        public.myshift_is_org_owner(p_organization_id)
        OR public.myshift_is_org_manager(p_organization_id)
        OR EXISTS (
            SELECT 1
            FROM public.organization_project_members pm
            JOIN public.organization_members om
              ON om.organization_id = pm.organization_id
             AND om.user_id = pm.user_id
            WHERE pm.organization_id = p_organization_id
              AND pm.user_id = (SELECT auth.uid())
              AND pm.project_role = 'manager'
              AND om.status = 'active'
        );
$function$;

COMMENT ON FUNCTION public.myshift_can_view_org_audit(uuid) IS
'MYSHIFT: az aktív Cégvezető és céges rendszergazda, valamint az aktív projektvezető megtekintheti a szervezeti műveleti naplót.';

CREATE OR REPLACE FUNCTION public.myshift_revoke_company_invitation(p_invitation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_invitation public.organization_invitations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Bejelentkezés szükséges.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_invitation
  FROM public.organization_invitations
  WHERE id = p_invitation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF NOT public.myshift_is_org_owner(v_invitation.organization_id)
     AND NOT public.myshift_is_org_manager(v_invitation.organization_id) THEN
    RAISE EXCEPTION 'A meghívás visszavonásához aktív Cégvezetői vagy Céges rendszergazdai jogosultság szükséges.'
      USING ERRCODE = '42501';
  END IF;

  IF v_invitation.accepted_at IS NOT NULL
     OR v_invitation.revoked_at IS NOT NULL
     OR v_invitation.expires_at <= pg_catalog.now() THEN
    RETURN false;
  END IF;

  UPDATE public.organization_invitations
  SET revoked_at = pg_catalog.now()
  WHERE id = p_invitation_id;

  RETURN true;
END;
$function$;

COMMENT ON FUNCTION public.myshift_revoke_company_invitation(uuid) IS
'MYSHIFT: függő céges meghívást aktív Cégvezető vagy Céges rendszergazda vonhat vissza.';

COMMIT;
