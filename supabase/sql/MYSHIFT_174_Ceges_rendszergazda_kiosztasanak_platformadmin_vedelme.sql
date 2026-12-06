-- MYSHIFT_174_Ceges_rendszergazda_kiosztasanak_platformadmin_vedelme.sql
-- A jóváhagyott szerepkörmodell szerint Céges rendszergazdát kizárólag
-- MYSHIFT platformfőadmin nevezhet ki vagy vonhat vissza.
-- A Céges rendszergazda továbbra is kezelheti az alacsonyabb céges szerepköröket.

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
    -- Company admin és company owner tagság csak olyan, függő meghívás
    -- elfogadásával jöhet létre, amelyet platformfőadmin hozott létre.
    IF NEW.role IN ('company_admin', 'company_owner')
       AND COALESCE(NEW.permissions, '{}'::jsonb) = '{}'::jsonb
       AND COALESCE(auth.role(), '') = 'service_role'
    THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.organization_invitations i
        JOIN public.myshift_platform_admins pa
          ON pa.user_id = i.invited_by
        JOIN auth.users u
          ON u.id = NEW.user_id
        WHERE i.organization_id = NEW.organization_id
          AND i.role = NEW.role
          AND lower(i.email) = lower(u.email)
          AND u.email_confirmed_at IS NOT NULL
          AND i.accepted_at IS NULL
          AND i.revoked_at IS NULL
          AND i.expires_at > now()
      )
      INTO v_trusted_privileged_invitation;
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

  -- Egyedi jogosultságok módosítása csak platformfőadminnak.
  IF COALESCE(NEW.permissions, '{}'::jsonb)
     IS DISTINCT FROM
     COALESCE(OLD.permissions, '{}'::jsonb)
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'A céges egyedi jogosultságok módosítása csak a MYSHIFT főrendszergazdának engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  -- Saját szerepkörét vagy tagsági állapotát senki nem módosíthatja.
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

  -- Legacy admin, Céges rendszergazda és Cégvezető kinevezése/visszavonása
  -- kizárólag a központi MYSHIFT platformfőadmin feladata.
  IF OLD.role IN ('admin', 'company_admin', 'company_owner')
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

COMMENT ON FUNCTION public.myshift_guard_org_member_permissions() IS
'MYSHIFT: egyedi jogosultságokat és védett vezetői szerepköröket csak a platformfőadmin kezelhet; company_admin/company_owner meghívás elfogadásához platformfőadmin által létrehozott, érvényes meghívás szükséges.';

CREATE OR REPLACE FUNCTION public.myshift_create_company_invitation(
  p_organization_id uuid,
  p_email text,
  p_role text,
  p_token_hash text,
  p_invited_by uuid,
  p_expires_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text := pg_catalog.lower(pg_catalog.btrim(p_email));
  v_invitation_id uuid;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'A meghívó létrehozása csak a hitelesített szerveroldali folyamatból engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL
     OR p_invited_by IS NULL
     OR v_email IS NULL
     OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'
     OR p_role NOT IN ('worker', 'group_leader', 'office_admin', 'company_admin', 'company_owner')
     OR p_token_hash IS NULL
     OR p_token_hash !~ '^[a-f0-9]{64}$'
     OR p_expires_at IS NULL
     OR p_expires_at <= now()
     OR p_expires_at > now() + interval '7 days 1 minute'
  THEN
    RAISE EXCEPTION 'A meghívó adatai érvénytelenek.'
      USING ERRCODE = '22023';
  END IF;

  -- A Céges rendszergazda és a Cégvezető szerepkört csak platformfőadmin
  -- oszthatja ki meghívással is.
  IF p_role IN ('company_admin', 'company_owner') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.myshift_platform_admins pa
      WHERE pa.user_id = p_invited_by
    ) THEN
      RAISE EXCEPTION 'Céges rendszergazdai vagy Cégvezetői meghívást kizárólag MYSHIFT platformfőadmin hozhat létre.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = p_organization_id
      AND m.user_id = p_invited_by
      AND m.status = 'active'
      AND m.role IN ('admin', 'company_admin')
  ) THEN
    RAISE EXCEPTION 'Csak aktív Céges rendszergazda hozhat létre meghívót.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      p_organization_id::text || ':' || v_email,
      0
    )
  );

  IF EXISTS (
    SELECT 1
    FROM public.organization_invitations i
    WHERE i.organization_id = p_organization_id
      AND pg_catalog.lower(i.email) = v_email
      AND i.accepted_at IS NULL
      AND i.revoked_at IS NULL
      AND i.expires_at > now()
  ) THEN
    RAISE EXCEPTION 'Ehhez az e-mail-címhez már van érvényes, függő meghívó ebben a cégben. Új meghívó előtt a régit vissza kell vonni vagy meg kell várni a lejáratát.'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.organization_invitations (
    organization_id,
    email,
    role,
    token_hash,
    invited_by,
    expires_at
  )
  VALUES (
    p_organization_id,
    v_email,
    p_role,
    p_token_hash,
    p_invited_by,
    p_expires_at
  )
  RETURNING id INTO v_invitation_id;

  RETURN v_invitation_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_create_company_invitation(uuid, text, text, text, uuid, timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_create_company_invitation(uuid, text, text, text, uuid, timestamptz)
  TO service_role;
