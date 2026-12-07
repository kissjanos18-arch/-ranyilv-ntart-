-- MYSHIFT_207_Felfuggesztett_ceges_tagsag_meghivasos_ujraaktivalasa
-- Csak új, érvényes és e-mailhez kötött meghívó aktiválhat újra korábbi,
-- nem védett szerepkörű tagságot. A történeti tagsági sor megmarad.

CREATE OR REPLACE FUNCTION public.myshift_accept_company_invitation(
  p_invitation_id uuid,
  p_user_id uuid,
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_invitation public.organization_invitations%ROWTYPE;
  v_existing_member public.organization_members%ROWTYPE;
  v_now timestamptz := pg_catalog.now();
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'A meghívás elfogadása csak hitelesített szerveroldali folyamatból engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF p_invitation_id IS NULL OR p_user_id IS NULL
     OR p_email IS NULL OR pg_catalog.btrim(p_email) = '' THEN
    RAISE EXCEPTION 'A meghívás elfogadásához hiányzó adatok vannak.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_invitation
  FROM public.organization_invitations
  WHERE id = p_invitation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A meghívó nem található.'
      USING ERRCODE = 'P0002';
  END IF;

  IF pg_catalog.lower(v_invitation.email) <> pg_catalog.lower(pg_catalog.btrim(p_email)) THEN
    RAISE EXCEPTION 'A meghívó másik e-mail-címhez szól.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing_member
  FROM public.organization_members
  WHERE organization_id = v_invitation.organization_id
    AND user_id = p_user_id
  FOR UPDATE;

  IF v_invitation.accepted_at IS NOT NULL THEN
    IF FOUND THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'already_accepted', true,
        'reactivated', false,
        'organization_id', v_invitation.organization_id
      );
    END IF;
    RAISE EXCEPTION 'A meghívót már elfogadták, de a céges tagság nem található.'
      USING ERRCODE = '23505';
  END IF;

  IF v_invitation.revoked_at IS NOT NULL OR v_invitation.expires_at <= v_now THEN
    RAISE EXCEPTION 'A meghívó lejárt vagy visszavonták.'
      USING ERRCODE = '22023';
  END IF;

  IF v_invitation.role NOT IN ('worker', 'group_leader', 'office_admin', 'company_admin', 'company_owner') THEN
    RAISE EXCEPTION 'A meghívóban szereplő céges szerepkör már nem engedélyezett.'
      USING ERRCODE = '22023';
  END IF;

  IF FOUND THEN
    IF v_existing_member.status = 'active' THEN
      RAISE EXCEPTION 'Ehhez a vállalkozáshoz már aktív tagság tartozik.'
        USING ERRCODE = '23505';
    END IF;

    -- Védett vezetői és legacy admin tagságot a meghívó elfogadása
    -- nem állíthat vissza; ezekhez külön platformfőadmin művelet szükséges.
    IF v_existing_member.role IN ('admin', 'company_admin', 'company_owner')
       OR COALESCE(v_existing_member.permissions ->> 'company_owner', 'false') = 'true' THEN
      RAISE EXCEPTION 'A korábbi vezetői tagság visszaállítása kizárólag MYSHIFT platformfőadmin művelettel lehetséges.'
        USING ERRCODE = '42501';
    END IF;

    -- Új meghívó nem változtathatja meg a meglévő tagság szerepkörét.
    -- Ezzel megakadályozzuk a meghívóval történő jogosultság-emelést.
    IF v_existing_member.role IS DISTINCT FROM v_invitation.role THEN
      RAISE EXCEPTION 'A meghívó szerepköre eltér a korábbi tagság szerepkörétől. A szerepkört platformfőadminnak kell rendeznie.'
        USING ERRCODE = '42501';
    END IF;

    UPDATE public.organization_members
    SET status = 'active'
    WHERE id = v_existing_member.id
      AND status = 'suspended';

    UPDATE public.organization_invitations
    SET accepted_at = v_now
    WHERE id = v_invitation.id;

    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'already_accepted', false,
      'reactivated', true,
      'organization_id', v_invitation.organization_id
    );
  END IF;

  INSERT INTO public.organization_members (
    organization_id, user_id, role, status, permissions
  ) VALUES (
    v_invitation.organization_id, p_user_id, v_invitation.role, 'active', '{}'::jsonb
  );

  UPDATE public.organization_invitations
  SET accepted_at = v_now
  WHERE id = v_invitation.id;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'already_accepted', false,
    'reactivated', false,
    'organization_id', v_invitation.organization_id
  );
END;
$function$;

COMMENT ON FUNCTION public.myshift_accept_company_invitation(uuid, uuid, text) IS
'Accepts a valid email-bound company invitation. Creates a new membership or reactivates a suspended non-privileged membership only when the invited role exactly matches the existing role. Protected admin/owner memberships and role changes require a separate platform-admin operation.';
