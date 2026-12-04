-- MYSHIFT #111 – Duplikált céges meghívók tranzakciós védelme
-- Supabase SQL Editor mentési név: MYSHIFT_111_Duplikalt_ceges_meghivok_tranzakcios_vedelme
--
-- A meghívó létrehozását egyetlen adatbázis-tranzakcióba helyezi.
-- Az advisory lock megakadályozza, hogy két párhuzamos kérés ugyanahhoz
-- a céghez és e-mail-címhez egyszerre hozzon létre aktív meghívót.
-- A migráció nem módosít és nem töröl meglévő meghívásokat.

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
     OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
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

  IF p_role = 'company_owner' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.myshift_platform_admins pa
      WHERE pa.user_id = p_invited_by
    ) THEN
      RAISE EXCEPTION 'Cégvezetői meghívást kizárólag MYSHIFT platformfőadmin hozhat létre.'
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

  -- Azonos cég + normalizált e-mail egyidejű meghívásait sorosítjuk.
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

REVOKE ALL ON FUNCTION public.myshift_create_company_invitation(uuid, text, text, text, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_create_company_invitation(uuid, text, text, text, uuid, timestamptz) FROM anon;
REVOKE ALL ON FUNCTION public.myshift_create_company_invitation(uuid, text, text, text, uuid, timestamptz) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_create_company_invitation(uuid, text, text, text, uuid, timestamptz) TO service_role;

COMMENT ON FUNCTION public.myshift_create_company_invitation(uuid, text, text, text, uuid, timestamptz) IS
'MYSHIFT: service_role-only meghívólétrehozás, szerepkör-ellenőrzéssel és tranzakciós advisory lockkal a párhuzamos aktív duplikátumok ellen.';
