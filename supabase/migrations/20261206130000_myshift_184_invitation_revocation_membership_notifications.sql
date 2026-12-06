-- MYSHIFT 184: biztonságos meghívás-visszavonás és tagsági állapotértesítések

CREATE OR REPLACE FUNCTION public.myshift_revoke_company_invitation(p_invitation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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

  IF NOT public.myshift_is_org_manager(v_invitation.organization_id) THEN
    RAISE EXCEPTION 'A meghívás visszavonásához aktív céges rendszergazdai jogosultság szükséges.'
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

REVOKE ALL ON FUNCTION public.myshift_revoke_company_invitation(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_revoke_company_invitation(uuid)
  TO authenticated, service_role;

-- A meghívó törlése helyett a visszavonás RPC-n keresztül, állapotként történik.
REVOKE DELETE ON TABLE public.organization_invitations FROM authenticated;
DROP POLICY IF EXISTS "MYSHIFT: admin törölhet meghívást" ON public.organization_invitations;

CREATE OR REPLACE FUNCTION public.myshift_notify_company_membership_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_type text;
  v_title text;
  v_body text;
  v_actor uuid := auth.uid();
  v_member_name text;
  v_org_name text;
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'active' AND NEW.status = 'suspended' THEN
    v_type := 'company_membership_suspended';
    v_title := 'Céges hozzáférés felfüggesztve';
    v_body := 'A céges hozzáférésedet felfüggesztették.';
  ELSIF OLD.status = 'suspended' AND NEW.status = 'active' THEN
    v_type := 'company_membership_reactivated';
    v_title := 'Céges hozzáférés visszaállítva';
    v_body := 'A céges hozzáférésedet visszaállították.';
  ELSE
    RETURN NEW;
  END IF;

  SELECT o.name INTO v_org_name
  FROM public.organizations o WHERE o.id = NEW.organization_id;

  SELECT COALESCE(u.raw_user_meta_data ->> 'full_name',
                  u.raw_user_meta_data ->> 'name',
                  u.email, 'Munkatárs')
  INTO v_member_name
  FROM auth.users u WHERE u.id = NEW.user_id;

  INSERT INTO public.organization_notifications (
    organization_id, recipient_user_id, notification_type,
    title, body, source_key, entity_type, entity_id, metadata
  )
  SELECT NEW.organization_id, recipients.user_id, v_type,
         v_title,
         COALESCE(v_org_name, 'A vállalkozás') || ' · ' ||
         CASE WHEN recipients.user_id = NEW.user_id
              THEN v_body
              ELSE v_member_name || ' céges hozzáférése ' ||
                   CASE WHEN NEW.status = 'suspended' THEN 'felfüggesztésre került.' ELSE 'visszaállításra került.' END
         END,
         v_type || ':' || NEW.id::text || ':' || NEW.status || ':' ||
           COALESCE(NEW.updated_at::text, pg_catalog.clock_timestamp()::text),
         'membership', NEW.id,
         pg_catalog.jsonb_build_object('event',v_type,'status',NEW.status)
  FROM (
    SELECT NEW.user_id AS user_id
    WHERE NEW.user_id IS DISTINCT FROM v_actor
    UNION
    SELECT m.user_id
    FROM public.organization_members m
    WHERE m.organization_id = NEW.organization_id
      AND m.status = 'active'
      AND m.user_id IS DISTINCT FROM v_actor
      AND m.user_id IS DISTINCT FROM NEW.user_id
      AND (
        m.role IN ('admin','company_admin','company_owner')
        OR COALESCE(m.permissions ->> 'company_owner','false') = 'true'
      )
  ) recipients
  ON CONFLICT (organization_id, recipient_user_id, source_key) DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_notify_company_membership_status()
  FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS myshift_company_membership_status_notifications
  ON public.organization_members;
CREATE TRIGGER myshift_company_membership_status_notifications
AFTER UPDATE OF status ON public.organization_members
FOR EACH ROW
EXECUTE FUNCTION public.myshift_notify_company_membership_status();

-- A felfüggesztett felhasználó csak a saját felfüggesztés/visszaállítás értesítését olvashatja.
DROP POLICY IF EXISTS organization_notifications_select_own ON public.organization_notifications;
CREATE POLICY organization_notifications_select_own
ON public.organization_notifications
FOR SELECT TO authenticated
USING (
  recipient_user_id = (SELECT auth.uid())
  AND (
    EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.organization_id = organization_notifications.organization_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
    OR notification_type IN ('company_membership_suspended','company_membership_reactivated')
  )
);
