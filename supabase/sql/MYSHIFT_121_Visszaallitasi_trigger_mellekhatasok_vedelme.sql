-- MYSHIFT #121 – Visszaállítási trigger-mellékhatások korlátozása
-- Supabase SQL Editor mentési név: MYSHIFT_121_Visszaallitasi_trigger_mellekhatasok_vedelme
-- Ez a migráció csak előkészíti a triggerek biztonságos viselkedését.
-- A visszaállítási kontextust jelenleg semmilyen publikus RPC nem aktiválja,
-- így a normál céges működés változatlan marad.

-- A későbbi, SECURITY DEFINER visszaállító RPC ezen belső függvénnyel
-- jelölheti meg a SAJÁT tranzakcióját. Közvetlen klienshívásra nincs jogosultság.
CREATE OR REPLACE FUNCTION myshift_private.begin_organization_restore_context(
  p_organization_id uuid
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'A céges visszaállítási kontextust kizárólag a MYSHIFT főrendszergazda aktiválhatja.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.organizations AS o
    WHERE o.id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'A visszaállításhoz megadott vállalkozás nem található.'
      USING ERRCODE = '23503';
  END IF;

  -- Régi, már biztosan lezárult tranzakciók jelölőinek takarítása.
  DELETE FROM myshift_private.organization_restore_context
  WHERE created_at < now() - interval '1 day';

  INSERT INTO myshift_private.organization_restore_context (
    backend_pid,
    transaction_id,
    organization_id,
    actor_user_id
  )
  VALUES (
    pg_catalog.pg_backend_pid(),
    pg_catalog.txid_current(),
    p_organization_id,
    auth.uid()
  )
  ON CONFLICT (backend_pid, transaction_id, organization_id)
  DO UPDATE SET actor_user_id = EXCLUDED.actor_user_id;
END;
$function$;

REVOKE ALL ON FUNCTION myshift_private.begin_organization_restore_context(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myshift_private.begin_organization_restore_context(uuid) FROM anon;
REVOKE ALL ON FUNCTION myshift_private.begin_organization_restore_context(uuid) FROM authenticated;

COMMENT ON FUNCTION myshift_private.begin_organization_restore_context(uuid) IS
'Belső, közvetlenül nem hívható jelölő a későbbi platformfőadmin visszaállító RPC számára. A backend PID és tranzakcióazonosító miatt a kontextus másik kérésre nem vihető át.';

-- Vezetési rekord visszatöltésekor ne növelje másodszor a jármű kilométeróráját.
CREATE OR REPLACE FUNCTION public.myshift_company_add_drive_km_to_vehicle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.vehicle_id IS NOT NULL THEN
    UPDATE public.organization_vehicles
       SET current_odometer_km = COALESCE(current_odometer_km, 0) + round(COALESCE(NEW.km, 0), 1),
           updated_at = now()
     WHERE id = NEW.vehicle_id
       AND organization_id = NEW.organization_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'A kiválasztott jármű nem található a vezetési bejegyzés szervezetében.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- Visszatöltött munkaidőből ne keletkezzen új jóváhagyási értesítés.
CREATE OR REPLACE FUNCTION public.myshift_notify_company_work_entry_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_pending_event boolean := false;
  v_decision_event boolean := false;
  v_recipient uuid;
  v_date_label text;
  v_category_label text;
  v_source_key text;
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_pending_event := COALESCE(NEW.approval_status = 'pending', false);
  ELSIF TG_OP = 'UPDATE' THEN
    v_pending_event := OLD.approval_status IS DISTINCT FROM 'pending'
      AND NEW.approval_status = 'pending';
    v_decision_event := OLD.approval_status = 'pending'
      AND NEW.approval_status IN ('approved', 'rejected');
  END IF;

  IF NOT v_pending_event AND NOT v_decision_event THEN
    RETURN NEW;
  END IF;

  v_date_label := to_char(NEW.work_date, 'YYYY.MM.DD.');
  v_category_label := CASE NEW.category::text
    WHEN 'work' THEN 'Munka'
    WHEN 'vacation' THEN 'Szabadság'
    WHEN 'sick_leave' THEN 'Betegszabadság'
    WHEN 'not_worked' THEN 'Nem dolgoztam'
    ELSE NEW.category::text
  END;

  IF v_pending_event THEN
    FOR v_recipient IN
      SELECT DISTINCT m.user_id
      FROM public.organization_members AS m
      WHERE m.organization_id = NEW.organization_id
        AND m.status = 'active'
        AND m.user_id <> NEW.user_id
        AND (
          m.role = 'company_owner'
          OR m.permissions ->> 'company_owner' = 'true'
          OR (
            m.role = 'group_leader'
            AND m.work_group_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.organization_members AS target_member
              WHERE target_member.organization_id = NEW.organization_id
                AND target_member.user_id = NEW.user_id
                AND target_member.status = 'active'
                AND target_member.work_group_id = m.work_group_id
            )
          )
          OR (
            NEW.project_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.organization_project_members AS pm
              WHERE pm.organization_id = NEW.organization_id
                AND pm.project_id = NEW.project_id
                AND pm.user_id = m.user_id
                AND pm.project_role = 'manager'
            )
          )
        )
    LOOP
      v_source_key := 'work_approval_pending:' || NEW.id::text || ':'
        || COALESCE(NEW.updated_at, NEW.created_at, now())::text;

      INSERT INTO public.organization_notifications (
        organization_id, recipient_user_id, notification_type,
        title, body, source_key, entity_type, entity_id, metadata
      )
      VALUES (
        NEW.organization_id,
        v_recipient,
        'work_approval_pending',
        'Munkaidő-jóváhagyás szükséges',
        v_date_label || ' · ' || v_category_label
          || ' – új céges munkaidő-bejegyzés vár jóváhagyásra.',
        v_source_key,
        'approval',
        NEW.id,
        jsonb_build_object(
          'work_date', NEW.work_date::text,
          'category', NEW.category::text,
          'decision', 'pending',
          'project_id', NEW.project_id
        )
      )
      ON CONFLICT (organization_id, recipient_user_id, source_key) DO NOTHING;
    END LOOP;
  END IF;

  IF v_decision_event THEN
    INSERT INTO public.organization_notifications (
      organization_id, recipient_user_id, notification_type,
      title, body, source_key, entity_type, entity_id, metadata
    )
    VALUES (
      NEW.organization_id,
      NEW.user_id,
      'work_approval_decision',
      CASE NEW.approval_status
        WHEN 'approved' THEN 'Munkaidő-bejegyzés jóváhagyva'
        ELSE 'Munkaidő-bejegyzés elutasítva'
      END,
      v_date_label || ' · ' || v_category_label
        || CASE NEW.approval_status
          WHEN 'approved' THEN ' – a bejegyzésedet jóváhagyták.'
          ELSE ' – a bejegyzésedet elutasították.'
        END,
      'work_approval_decision:' || NEW.id::text || ':'
        || NEW.approval_status || ':'
        || COALESCE(NEW.approved_at, NEW.updated_at, now())::text,
      'approval',
      NEW.id,
      jsonb_build_object(
        'work_date', NEW.work_date::text,
        'category', NEW.category::text,
        'decision', NEW.approval_status,
        'approved_by', NEW.approved_by
      )
    )
    ON CONFLICT (organization_id, recipient_user_id, source_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$function$;

-- A visszatöltés megőrizheti az eredeti jóváhagyási állapotot.
CREATE OR REPLACE FUNCTION public.myshift_guard_organization_work_entry_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_approval_required boolean;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NEW.user_id IS DISTINCT FROM auth.uid()
       OR NEW.created_by IS DISTINCT FROM auth.uid() THEN
      IF NOT public.myshift_is_organization_restore_context(NEW.organization_id) THEN
        RAISE EXCEPTION 'Csak saját munkaidő-bejegyzés rögzíthető.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  SELECT o.work_approval_required
  INTO v_approval_required
  FROM public.organizations AS o
  WHERE o.id = NEW.organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A munkaidő-bejegyzéshez tartozó vállalkozás nem található.'
      USING ERRCODE = '23503';
  END IF;

  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF v_approval_required THEN
    NEW.approval_status := 'pending';
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
  ELSE
    NEW.approval_status := 'approved';
    NEW.approved_by := NULL;
    NEW.approved_at := now();
  END IF;

  RETURN NEW;
END;
$function$;

-- A visszatöltés a validált, eredeti rekordmezőket állíthatja vissza.
CREATE OR REPLACE FUNCTION public.myshift_guard_organization_work_entry_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  v_approval_required boolean;
BEGIN
  IF public.myshift_is_organization_restore_context(OLD.organization_id) THEN
    RETURN NEW;
  END IF;

  IF OLD.approval_status = 'approved'
     AND NEW.approval_status = 'pending'
     AND OLD.approved_by IS NOT NULL
     AND NEW.approved_by IS NULL
     AND NEW.approved_at IS NULL
     AND NEW.id IS NOT DISTINCT FROM OLD.id
     AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
     AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id
     AND NEW.work_date IS NOT DISTINCT FROM OLD.work_date
     AND NEW.category IS NOT DISTINCT FROM OLD.category
     AND NEW.start_time IS NOT DISTINCT FROM OLD.start_time
     AND NEW.end_time IS NOT DISTINCT FROM OLD.end_time
     AND NEW.break_minutes IS NOT DISTINCT FROM OLD.break_minutes
     AND NEW.leave_hours IS NOT DISTINCT FROM OLD.leave_hours
     AND NEW.note IS NOT DISTINCT FROM OLD.note
     AND NEW.created_by IS NOT DISTINCT FROM OLD.created_by
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
     AND EXISTS (
       SELECT 1
       FROM public.organization_work_entry_edit_requests r
       WHERE r.work_entry_id = OLD.id
         AND r.status = 'approved'
         AND r.reviewed_by = auth.uid()
         AND r.reviewed_at IS NOT NULL
         AND r.reviewed_at > OLD.approved_at
         AND r.organization_id = OLD.organization_id
         AND r.requested_by = OLD.user_id
     )
  THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.approval_status = 'pending'
     AND NEW.approval_status IN ('approved', 'rejected')
     AND OLD.user_id IS DISTINCT FROM auth.uid()
     AND (
       public.myshift_is_org_owner(OLD.organization_id)
       OR public.myshift_is_group_leader_for_work_entry(OLD.organization_id, OLD.user_id)
       OR (
         OLD.project_id IS NOT NULL
         AND public.myshift_is_project_manager(OLD.project_id)
       )
     )
     AND NEW.approved_by = auth.uid()
     AND NEW.approved_at IS NOT NULL
     AND NEW.id IS NOT DISTINCT FROM OLD.id
     AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
     AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id
     AND NEW.work_date IS NOT DISTINCT FROM OLD.work_date
     AND NEW.category IS NOT DISTINCT FROM OLD.category
     AND NEW.start_time IS NOT DISTINCT FROM OLD.start_time
     AND NEW.end_time IS NOT DISTINCT FROM OLD.end_time
     AND NEW.break_minutes IS NOT DISTINCT FROM OLD.break_minutes
     AND NEW.leave_hours IS NOT DISTINCT FROM OLD.leave_hours
     AND NEW.note IS NOT DISTINCT FROM OLD.note
     AND NEW.created_by IS NOT DISTINCT FROM OLD.created_by
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
  THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF auth.uid() IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION
      'Nincs jogosultságod ennek a munkaidő-bejegyzésnek a módosítására.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.approval_status <> 'pending' THEN
    SELECT o.work_approval_required
    INTO v_approval_required
    FROM public.organizations AS o
    WHERE o.id = OLD.organization_id;

    IF OLD.approval_status <> 'approved'
       OR OLD.approved_by IS NOT NULL
       OR v_approval_required IS DISTINCT FROM false THEN
      RAISE EXCEPTION
        'Csak függőben lévő bejegyzés, illetve kikapcsolt jóváhagyás mellett automatikusan jóváhagyott saját bejegyzés módosítható.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
     OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
  THEN
    RAISE EXCEPTION
      'A bejegyzés védett adatai nem módosíthatók.'
      USING ERRCODE = '42501';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

-- Irodai ügyintéző jóváhagyási tiltása normál műveleteknél továbbra is aktív.
-- Csak az ellenőrzött, belső visszaállítási tranzakció kap kivételt.
CREATE OR REPLACE FUNCTION public.myshift_block_office_admin_work_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF public.myshift_is_organization_restore_context(OLD.organization_id) THEN
    RETURN NEW;
  END IF;

  IF OLD.approval_status = 'pending'
     AND NEW.approval_status IN ('approved', 'rejected')
     AND EXISTS (
       SELECT 1
       FROM public.organization_members AS m
       WHERE m.organization_id = OLD.organization_id
         AND m.user_id = (SELECT auth.uid())
         AND m.status = 'active'
         AND m.role = 'office_admin'
     )
  THEN
    RAISE EXCEPTION
      'Az Irodai ügyintéző megtekintheti a munkaidő-bejegyzéseket, de nem hagyhatja jóvá és nem utasíthatja el azokat.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

-- A Cégvezetői szerepkör és egyedi jogosultságok védelme normál műveleteknél aktív.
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
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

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

CREATE OR REPLACE FUNCTION public.myshift_guard_org_member_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_trusted_owner_invitation boolean := false;
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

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

  IF NEW.role = 'admin'
     AND OLD.role IS DISTINCT FROM NEW.role
     AND NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION
      'Legacy admin szerepkört csak a MYSHIFT főrendszergazda adhat.'
      USING ERRCODE = '42501';
  END IF;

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

CREATE OR REPLACE FUNCTION public.myshift_prevent_self_company_role_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL
     AND OLD.user_id = auth.uid()
     AND NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'A saját céges szerepköröd nem módosítható ezen a felületen.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

-- Az audit trigger visszatöltéskor nem ír új, félrevezető rekordot.
-- A későbbi restore RPC egyetlen, kifejezett RESTORE eseményt rögzít majd.
CREATE OR REPLACE FUNCTION public.myshift_write_org_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_data jsonb;
  v_old_data jsonb;
  v_new_data jsonb;
  v_org_id uuid;
  v_record_id text;
  v_key text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_data := to_jsonb(OLD);
    v_old_data := v_data;
  ELSE
    v_data := to_jsonb(NEW);

    IF TG_OP = 'UPDATE' THEN
      v_old_data := to_jsonb(OLD);
    END IF;

    v_new_data := v_data;
  END IF;

  IF TG_TABLE_NAME = 'organizations' THEN
    v_org_id := (v_data ->> 'id')::uuid;
  ELSE
    v_org_id := (v_data ->> 'organization_id')::uuid;
  END IF;

  IF public.myshift_is_organization_restore_context(v_org_id) THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  v_record_id := COALESCE(
    v_data ->> 'id',
    concat_ws(':', v_data ->> 'project_id', v_data ->> 'user_id')
  );

  IF v_old_data IS NOT NULL THEN
    FOR v_key IN SELECT jsonb_object_keys(v_old_data)
    LOOP
      IF v_key ILIKE '%token%'
         OR v_key ILIKE '%password%'
         OR v_key ILIKE '%secret%' THEN
        v_old_data := v_old_data - v_key;
      END IF;
    END LOOP;
  END IF;

  IF v_new_data IS NOT NULL THEN
    FOR v_key IN SELECT jsonb_object_keys(v_new_data)
    LOOP
      IF v_key ILIKE '%token%'
         OR v_key ILIKE '%password%'
         OR v_key ILIKE '%secret%' THEN
        v_new_data := v_new_data - v_key;
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.organization_audit_log (
    organization_id,
    actor_user_id,
    table_name,
    record_id,
    operation,
    old_data,
    new_data
  )
  VALUES (
    v_org_id,
    auth.uid(),
    TG_TABLE_NAME,
    v_record_id,
    TG_OP,
    v_old_data,
    v_new_data
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.myshift_company_add_drive_km_to_vehicle() IS
'Normál vezetési rekordnál növeli a jármű kilométeróráját; a tranzakcióhoz kötött, főadminisztrátori visszaállítási kontextusban nem dupláz.';

COMMENT ON FUNCTION public.myshift_notify_company_work_entry_approval() IS
'Normál munkaidő-jóváhagyási eseményeknél értesítést küld; ellenőrzött visszaállítási tranzakcióban nem generál új értesítést.';

COMMENT ON FUNCTION public.myshift_write_org_audit_log() IS
'Normál adatváltozásokat naplóz; ellenőrzött visszaállítási tranzakcióban a restore RPC külön összesített RESTORE naplóbejegyzést készít.';
