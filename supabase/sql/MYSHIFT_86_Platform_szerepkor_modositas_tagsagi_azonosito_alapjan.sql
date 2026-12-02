-- MYSHIFT #86 – Platformfőadmin szerepkör-módosítás tagsági azonosító alapján
-- A kliens nem kér e-mail mezőt az organization_members táblából:
-- a felhasználó azonosítása a tagsági rekord user_id mezőjével történik.

CREATE OR REPLACE FUNCTION public.myshift_platform_update_company_member_role_by_id(
  p_organization_id uuid,
  p_user_id uuid,
  p_role text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_updated_role text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'A művelet kizárólag MYSHIFT platformfőadmin számára engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL
     OR p_user_id IS NULL
     OR p_role IS NULL
     OR p_role NOT IN ('worker', 'group_leader', 'office_admin', 'company_admin', 'company_owner') THEN
    RAISE EXCEPTION 'Érvénytelen cég, felhasználó vagy céges szerepkör.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.organization_members
     SET role = p_role
   WHERE organization_id = p_organization_id
     AND user_id = p_user_id
     AND status = 'active'
  RETURNING role INTO v_updated_role;

  IF v_updated_role IS NULL THEN
    RAISE EXCEPTION 'A felhasználónak nincs aktív tagsága ebben a vállalkozásban.'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN v_updated_role;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_update_company_member_role_by_id(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_platform_update_company_member_role_by_id(uuid, uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.myshift_platform_update_company_member_role_by_id(uuid, uuid, text) TO authenticated;
