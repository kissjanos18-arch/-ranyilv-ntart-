-- MYSHIFT_77_Platform_fooldalrol_cegvezeto_kijelolese
-- Kizárólag a központi MYSHIFT platformfőadmin rendelhet céges szerepkört
-- egy már létező, aktív szervezeti tagsághoz.
-- A meglévő organization_members audit trigger automatikusan naplózza a módosítást.

CREATE OR REPLACE FUNCTION public.myshift_platform_update_company_member_role(
  p_organization_id uuid,
  p_user_email text,
  p_role text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
  v_member_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'A művelet kizárólag MYSHIFT platformfőadmin számára engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL
     OR NULLIF(lower(trim(p_user_email)), '') IS NULL
     OR p_role IS NULL
     OR p_role NOT IN ('worker', 'group_leader', 'office_admin', 'company_admin', 'company_owner') THEN
    RAISE EXCEPTION 'Érvénytelen cég, e-mail-cím vagy céges szerepkör.'
      USING ERRCODE = '22023';
  END IF;

  SELECT u.id
    INTO v_user_id
    FROM auth.users AS u
   WHERE lower(u.email) = lower(trim(p_user_email))
   LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'A megadott e-mail-címhez nem található MYSHIFT-fiók.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT m.id
    INTO v_member_id
    FROM public.organization_members AS m
   WHERE m.organization_id = p_organization_id
     AND m.user_id = v_user_id
     AND m.status = 'active'
   FOR UPDATE;

  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'A felhasználónak nincs aktív tagsága ebben a vállalkozásban.'
      USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.organization_members
     SET role = p_role
   WHERE id = v_member_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_update_company_member_role(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_platform_update_company_member_role(uuid, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.myshift_platform_update_company_member_role(uuid, text, text) TO authenticated;
