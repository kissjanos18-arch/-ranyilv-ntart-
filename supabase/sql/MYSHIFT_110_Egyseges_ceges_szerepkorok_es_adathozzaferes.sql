-- MYSHIFT #110 – Egységes céges szerepkörök és adathozzáférés
-- Supabase SQL Editor mentési név: MYSHIFT_110_Egyseges_ceges_szerepkorok_es_adathozzaferes
--
-- Egyben rendezi a korábban feltárt, egymással ütköző jogosultsági útvonalakat:
-- 1. Cégvezetői meghívás: mindkét tagság-trigger csak valódi, platformfőadmin
--    által létrehozott, függő és e-mailben megerősített meghívás elfogadását engedi.
-- 2. Csoportok: platformfőadmin olvashat, de céges tagság nélkül nem módosíthat.
-- 3. Munkaidő: a company_admin teljes céges megtekintési joga RLS-ben is érvényesül.
-- 4. Vezetési napló: minden olvasási/írási út aktív tagsághoz kötött.
-- 5. A régi accountant szerepkör nem marad rejtett hatodik céges szerepkör.
-- 6. A régi jóváhagyó RPC ugyanazt a védett logikát használja, mint az aktuális RPC.

-- ---------------------------------------------------------------------------
-- 1. Csak platformfőadmin által létrehozott, érvényes meghívás adhat company_owner
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.myshift_guard_company_owner_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_old_owner boolean := false;
  v_new_owner boolean := false;
  v_owner_change boolean := false;
  v_trusted_invitation_insert boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old_owner :=
      OLD.role = 'company_owner'
      OR COALESCE(OLD.permissions ->> 'company_owner', 'false') = 'true';

    v_new_owner :=
      NEW.role = 'company_owner'
      OR COALESCE(NEW.permissions ->> 'company_owner', 'false') = 'true';

    v_owner_change :=
      (v_old_owner OR v_new_owner)
      AND (
        OLD.role IS DISTINCT FROM NEW.role
        OR OLD.permissions IS DISTINCT FROM NEW.permissions
      );

  ELSIF TG_OP = 'INSERT' THEN
    v_new_owner :=
      NEW.role = 'company_owner'
      OR COALESCE(NEW.permissions ->> 'company_owner', 'false') = 'true';

    v_owner_change := v_new_owner;

    IF NEW.role = 'company_owner'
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
          AND i.role = 'company_owner'
          AND lower(i.email) = lower(u.email)
          AND u.email_confirmed_at IS NOT NULL
          AND i.accepted_at IS NULL
          AND i.revoked_at IS NULL
          AND i.expires_at > now()
      )
      INTO v_trusted_invitation_insert;
    END IF;
  END IF;

  IF v_owner_change
     AND NOT public.myshift_is_platform_admin()
     AND NOT v_trusted_invitation_insert
  THEN
    RAISE EXCEPTION
      'A Cégvezető szerepkör és a cégvezetői jogosultság kiosztása kizárólag platformfőadmin által végzett művelettel vagy az általa létrehozott érvényes meghívás elfogadásával lehetséges.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.myshift_guard_company_owner_assignment() IS
'MYSHIFT: company_owner szerepkör és jogosultsági flag csak platformfőadmin által végzett művelettel vagy az általa létrehozott, függő, nem lejárt és megerősített e-mailhez kötött meghívás elfogadásával hozható létre.';

-- A második, korábban külön védelmet jelentő trigger is ugyanazt a szűk
-- meghívási feltételt ellenőrzi; a #109 által bevezetett általános
-- service_role kivétel így nem marad nyitva.

CREATE OR REPLACE FUNCTION public.myshift_guard_org_member_permissions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_trusted_owner_invitation boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.role = 'company_owner'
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
          AND i.role = 'company_owner'
          AND lower(i.email) = lower(u.email)
          AND u.email_confirmed_at IS NOT NULL
          AND i.accepted_at IS NULL
          AND i.revoked_at IS NULL
          AND i.expires_at > now()
      )
      INTO v_trusted_owner_invitation;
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

    IF NEW.role = 'company_owner'
       AND NOT public.myshift_is_platform_admin()
       AND NOT v_trusted_owner_invitation THEN
      RAISE EXCEPTION
        'Cégvezető szerepkört csak a MYSHIFT főrendszergazda vagy az általa létrehozott érvényes meghívás elfogadása adhat.'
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

  -- A legacy admin tagságát csak platformfőadmin módosíthatja.
  IF OLD.role = 'admin'
     AND (
       NEW.role IS DISTINCT FROM OLD.role
       OR NEW.status IS DISTINCT FROM OLD.status
     )
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'A védett admin tagság módosítása csak a MYSHIFT főrendszergazdának engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  -- Új legacy admin szerepkört csak platformfőadmin adhat.
  IF NEW.role = 'admin'
     AND OLD.role IS DISTINCT FROM NEW.role
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'Legacy admin szerepkört csak a MYSHIFT főrendszergazda adhat.'
      USING ERRCODE = '42501';
  END IF;

  -- Meglévő Cégvezető szerepkörét vagy állapotát is csak platformfőadmin módosíthatja.
  IF OLD.role = 'company_owner'
     AND (
       NEW.role IS DISTINCT FROM OLD.role
       OR NEW.status IS DISTINCT FROM OLD.status
     )
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'A Cégvezető tagságát csak a MYSHIFT főrendszergazda módosíthatja.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.role = 'company_owner'
     AND OLD.role IS DISTINCT FROM NEW.role
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'Cégvezető szerepkört csak a MYSHIFT főrendszergazda adhat.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 2. Munkacsoportok: platformfőadmin megtekintheti, de nem kezelheti tagság nélkül
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.myshift_can_manage_work_groups(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      public.myshift_is_org_owner(p_organization_id)
      OR EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.organization_id = p_organization_id
          AND m.user_id = auth.uid()
          AND m.status = 'active'
          AND m.role IN ('admin', 'company_admin')
      )
    );
$function$;

REVOKE ALL ON FUNCTION public.myshift_can_manage_work_groups(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_can_manage_work_groups(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.myshift_can_view_work_groups(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      public.myshift_is_platform_admin()
      OR public.myshift_can_manage_work_groups(p_organization_id)
    );
$function$;

REVOKE ALL ON FUNCTION public.myshift_can_view_work_groups(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_can_view_work_groups(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.myshift_company_work_groups_overview(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_groups jsonb;
  v_members jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_can_view_work_groups(p_organization_id) THEN
    RAISE EXCEPTION 'Nincs jogosultság a vállalkozás munkacsoportjainak megtekintéséhez.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', g.id,
        'name', g.name,
        'created_at', g.created_at,
        'members', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'user_id', m.user_id,
              'name', COALESCE(
                NULLIF(btrim(u.raw_user_meta_data ->> 'name'), ''),
                NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
                NULLIF(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
                'Munkatárs'
              ),
              'email', u.email,
              'role', m.role
            )
            ORDER BY lower(COALESCE(u.email, ''))
          )
          FROM public.organization_members m
          LEFT JOIN auth.users u ON u.id = m.user_id
          WHERE m.organization_id = g.organization_id
            AND m.work_group_id = g.id
            AND m.status = 'active'
        ), '[]'::jsonb)
      )
      ORDER BY lower(g.name)
    ),
    '[]'::jsonb
  )
  INTO v_groups
  FROM public.organization_work_groups g
  WHERE g.organization_id = p_organization_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'user_id', m.user_id,
        'name', COALESCE(
          NULLIF(btrim(u.raw_user_meta_data ->> 'name'), ''),
          NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
          NULLIF(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
          'Munkatárs'
        ),
        'email', u.email,
        'role', m.role,
        'work_group_id', m.work_group_id
      )
      ORDER BY lower(COALESCE(u.email, ''))
    ),
    '[]'::jsonb
  )
  INTO v_members
  FROM public.organization_members m
  LEFT JOIN auth.users u ON u.id = m.user_id
  WHERE m.organization_id = p_organization_id
    AND m.status = 'active';

  RETURN jsonb_build_object('groups', v_groups, 'members', v_members);
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_company_work_groups_overview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_company_work_groups_overview(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Az öt céges szerepkör közül csak az Irodai ügyintéző kap accountant-scope-ot
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.myshift_is_org_accountant(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = p_organization_id
      AND m.user_id = (SELECT auth.uid())
      AND m.role = 'office_admin'
      AND m.status = 'active'
  );
$function$;

-- ---------------------------------------------------------------------------
-- 4. Munkaidő SELECT: a company_admin is megkapja a neki szánt teljes céges nézetet
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "MYSHIFT: jogosultak láthatják a munkaidőket"
  ON public.organization_work_entries;

CREATE POLICY "MYSHIFT: jogosultak láthatják a munkaidőket"
ON public.organization_work_entries
FOR SELECT
TO authenticated
USING (
  (
    user_id = (SELECT auth.uid())
    AND public.myshift_is_active_org_member(organization_id, (SELECT auth.uid()))
  )
  OR public.myshift_is_org_manager(organization_id)
  OR public.myshift_is_org_accountant(organization_id)
  OR (
    project_id IS NOT NULL
    AND public.myshift_is_project_manager(project_id)
  )
);

-- ---------------------------------------------------------------------------
-- 5. Vezetési napló: aktív tagság, pontos céges és csoportvezetői scope
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS organization_drives_select_scope
  ON public.organization_drives;

CREATE POLICY organization_drives_select_scope
ON public.organization_drives
FOR SELECT
TO authenticated
USING (
  public.myshift_is_active_org_member(organization_id, (SELECT auth.uid()))
  AND (
    user_id = (SELECT auth.uid())
    OR public.myshift_is_org_owner(organization_id)
    OR public.myshift_is_org_manager(organization_id)
    OR public.myshift_is_org_accountant(organization_id)
    OR public.myshift_is_group_leader_for_work_entry(organization_id, user_id)
  )
);

DROP POLICY IF EXISTS organization_drives_insert_own
  ON public.organization_drives;

CREATE POLICY organization_drives_insert_own
ON public.organization_drives
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND created_by = (SELECT auth.uid())
  AND public.myshift_is_active_org_member(organization_id, (SELECT auth.uid()))
);

DROP POLICY IF EXISTS organization_drives_delete_scope
  ON public.organization_drives;

CREATE POLICY organization_drives_delete_scope
ON public.organization_drives
FOR DELETE
TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND public.myshift_is_active_org_member(organization_id, (SELECT auth.uid()))
);

-- ---------------------------------------------------------------------------
-- 6. A régi jóváhagyó RPC is az aktuális, teljesen védett logikát használja
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.myshift_approve_organization_work_entry(
  p_entry_id uuid,
  p_decision text
)
RETURNS public.organization_work_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  RETURN public.myshift_review_pending_work_entry(p_entry_id, p_decision);
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_approve_organization_work_entry(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_approve_organization_work_entry(uuid, text)
  TO authenticated;

COMMENT ON FUNCTION public.myshift_approve_organization_work_entry(uuid, text) IS
'MYSHIFT: kompatibilitási RPC; a myshift_review_pending_work_entry egységes, aktuális jogosultsági ellenőrzését használja.';
