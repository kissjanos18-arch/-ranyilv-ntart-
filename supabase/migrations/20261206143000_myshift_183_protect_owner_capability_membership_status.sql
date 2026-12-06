-- MYSHIFT 183: company_owner capability tagság állapotvédelme
CREATE OR REPLACE FUNCTION public.myshift_guard_org_member_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_trusted_privileged_invitation boolean := false;
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role IN ('company_admin', 'company_owner')
       AND COALESCE(NEW.permissions, '{}'::jsonb) = '{}'::jsonb
       AND COALESCE(auth.role(), '') = 'service_role'
    THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.organization_invitations i
        JOIN public.myshift_platform_admins pa ON pa.user_id = i.invited_by
        JOIN auth.users u ON u.id = NEW.user_id
        WHERE i.organization_id = NEW.organization_id
          AND i.role = NEW.role
          AND lower(i.email) = lower(u.email)
          AND u.email_confirmed_at IS NOT NULL
          AND i.accepted_at IS NULL
          AND i.revoked_at IS NULL
          AND i.expires_at > now()
      ) INTO v_trusted_privileged_invitation;
    END IF;

    IF COALESCE(NEW.permissions, '{}'::jsonb) <> '{}'::jsonb
       AND NOT public.myshift_is_platform_admin() THEN
      RAISE EXCEPTION
        'Egyedi céges jogosultságot csak a MYSHIFT főrendszergazda állíthat be.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.role = 'admin'
       AND NOT public.myshift_is_platform_admin()
       AND NOT public.myshift_can_add_initial_admin(NEW.organization_id) THEN
      RAISE EXCEPTION
        'Céges admin szerepkört csak a MYSHIFT főrendszergazda vagy az első admin létrehozási folyamata állíthat be.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.role IN ('company_admin', 'company_owner')
       AND NOT public.myshift_is_platform_admin()
       AND NOT v_trusted_privileged_invitation THEN
      RAISE EXCEPTION
        'Céges rendszergazda és Cégvezető szerepkört csak a MYSHIFT platformfőadmin adhat, illetve az általa létrehozott érvényes meghívás fogadható el.'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  IF COALESCE(NEW.permissions, '{}'::jsonb)
     IS DISTINCT FROM
     COALESCE(OLD.permissions, '{}'::jsonb)
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'A céges egyedi jogosultságok módosítása csak a MYSHIFT főrendszergazdának engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF (
      NEW.role IS DISTINCT FROM OLD.role
      OR NEW.status IS DISTINCT FROM OLD.status
     )
     AND OLD.user_id = (SELECT auth.uid())
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'Saját céges szerepkör vagy tagsági állapot nem módosítható.'
      USING ERRCODE = '42501';
  END IF;

  -- A védett vezetői szerepkörök mellett a company_owner capability-vel
  -- rendelkező tagság is csak platformfőadmin által inaktiválható vagy fokozható le.
  IF (
       OLD.role IN ('admin', 'company_admin', 'company_owner')
       OR COALESCE(OLD.permissions ->> 'company_owner', 'false') = 'true'
     )
     AND (
       NEW.role IS DISTINCT FROM OLD.role
       OR NEW.status IS DISTINCT FROM OLD.status
     )
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'A védett céges vezetői tagság módosítása csak a MYSHIFT főrendszergazdának engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.role IN ('admin', 'company_admin', 'company_owner')
     AND OLD.role IS DISTINCT FROM NEW.role
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'Céges rendszergazda, legacy admin és Cégvezető szerepkört csak a MYSHIFT főrendszergazda adhat.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;
