-- MYSHIFT 147: céges műszak- és meghívási eseményértesítések
-- A meglévő organization_notifications rendszert használja; új tábla vagy publikus RPC nem jön létre.

CREATE OR REPLACE FUNCTION public.myshift_notify_company_shift_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_org uuid;
  v_user uuid;
  v_date date;
  v_start time;
  v_end time;
  v_type text;
  v_title text;
  v_body text;
  v_source_key text;
  v_metadata jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF public.myshift_is_organization_restore_context(OLD.organization_id) THEN
      RETURN OLD;
    END IF;

    v_org := OLD.organization_id;
    v_user := OLD.user_id;
    v_date := OLD.shift_date;
    v_start := OLD.start_time;
    v_end := OLD.end_time;
    v_type := 'shift_cancelled';
    v_title := 'Műszakbeosztás törölve';
    v_body := 'A beosztásodat törölték: '
      || pg_catalog.to_char(v_date, 'YYYY.MM.DD.')
      || ' ' || pg_catalog.to_char(v_start, 'HH24:MI')
      || '–' || pg_catalog.to_char(v_end, 'HH24:MI') || '.';
    v_source_key := 'shift_cancelled:' || OLD.id::text || ':'
      || pg_catalog.clock_timestamp()::text;
    v_metadata := pg_catalog.jsonb_build_object(
      'shift_date', v_date::text,
      'start_time', v_start::text,
      'end_time', v_end::text,
      'event', v_type
    );

    IF v_user IS NOT NULL
       AND v_user IS DISTINCT FROM v_actor
       AND EXISTS (
         SELECT 1 FROM public.organization_members m
         WHERE m.organization_id = v_org
           AND m.user_id = v_user
           AND m.status = 'active'
       ) THEN
      INSERT INTO public.organization_notifications (
        organization_id, recipient_user_id, notification_type,
        title, body, source_key, entity_type, entity_id, metadata
      ) VALUES (
        v_org, v_user, v_type, v_title, v_body, v_source_key,
        'shift', OLD.id, v_metadata
      )
      ON CONFLICT (organization_id, recipient_user_id, source_key) DO NOTHING;
    END IF;

    RETURN OLD;
  END IF;

  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_org := NEW.organization_id;
    v_user := NEW.user_id;
    v_date := NEW.shift_date;
    v_start := NEW.start_time;
    v_end := NEW.end_time;
    v_type := 'shift_assigned';
    v_title := 'Új műszakbeosztás';
    v_body := 'Új műszakot osztottak be neked: '
      || pg_catalog.to_char(v_date, 'YYYY.MM.DD.')
      || ' ' || pg_catalog.to_char(v_start, 'HH24:MI')
      || '–' || pg_catalog.to_char(v_end, 'HH24:MI') || '.';
    v_source_key := 'shift_assigned:' || NEW.id::text || ':'
      || COALESCE(NEW.created_at, pg_catalog.clock_timestamp())::text;
    v_metadata := pg_catalog.jsonb_build_object(
      'shift_date', v_date::text,
      'start_time', v_start::text,
      'end_time', v_end::text,
      'event', v_type
    );

    IF v_user IS NOT NULL
       AND v_user IS DISTINCT FROM v_actor
       AND EXISTS (
         SELECT 1 FROM public.organization_members m
         WHERE m.organization_id = v_org
           AND m.user_id = v_user
           AND m.status = 'active'
       ) THEN
      INSERT INTO public.organization_notifications (
        organization_id, recipient_user_id, notification_type,
        title, body, source_key, entity_type, entity_id, metadata
      ) VALUES (
        v_org, v_user, v_type, v_title, v_body, v_source_key,
        'shift', NEW.id, v_metadata
      )
      ON CONFLICT (organization_id, recipient_user_id, source_key) DO NOTHING;
    END IF;

    RETURN NEW;
  END IF;

  -- A technikai updated_at változás önmagában nem küld értesítést.
  IF ROW(
    OLD.organization_id, OLD.user_id, OLD.shift_date,
    OLD.start_time, OLD.end_time, OLD.break_minutes, OLD.note
  ) IS NOT DISTINCT FROM ROW(
    NEW.organization_id, NEW.user_id, NEW.shift_date,
    NEW.start_time, NEW.end_time, NEW.break_minutes, NEW.note
  ) THEN
    RETURN NEW;
  END IF;

  IF OLD.organization_id IS DISTINCT FROM NEW.organization_id
     OR OLD.user_id IS DISTINCT FROM NEW.user_id THEN
    -- Áthelyezés vagy másik dolgozóhoz rendelés: a korábbi dolgozó is értesül.
    v_org := OLD.organization_id;
    v_user := OLD.user_id;
    v_date := OLD.shift_date;
    v_start := OLD.start_time;
    v_end := OLD.end_time;
    v_type := 'shift_cancelled';
    v_title := 'Műszakbeosztás módosult';
    v_body := 'A korábbi beosztásodat áthelyezték vagy törölték: '
      || pg_catalog.to_char(v_date, 'YYYY.MM.DD.')
      || ' ' || pg_catalog.to_char(v_start, 'HH24:MI')
      || '–' || pg_catalog.to_char(v_end, 'HH24:MI') || '.';
    v_source_key := 'shift_reassigned_old:' || OLD.id::text || ':'
      || COALESCE(NEW.updated_at, pg_catalog.clock_timestamp())::text;
    v_metadata := pg_catalog.jsonb_build_object(
      'shift_date', v_date::text,
      'start_time', v_start::text,
      'end_time', v_end::text,
      'event', v_type
    );

    IF v_user IS NOT NULL
       AND v_user IS DISTINCT FROM v_actor
       AND EXISTS (
         SELECT 1 FROM public.organization_members m
         WHERE m.organization_id = v_org
           AND m.user_id = v_user
           AND m.status = 'active'
       ) THEN
      INSERT INTO public.organization_notifications (
        organization_id, recipient_user_id, notification_type,
        title, body, source_key, entity_type, entity_id, metadata
      ) VALUES (
        v_org, v_user, v_type, v_title, v_body, v_source_key,
        'shift', OLD.id, v_metadata
      )
      ON CONFLICT (organization_id, recipient_user_id, source_key) DO NOTHING;
    END IF;

    v_org := NEW.organization_id;
    v_user := NEW.user_id;
    v_date := NEW.shift_date;
    v_start := NEW.start_time;
    v_end := NEW.end_time;
    v_type := 'shift_assigned';
    v_title := 'Új műszakbeosztás';
    v_body := 'Új műszakot osztottak be neked: '
      || pg_catalog.to_char(v_date, 'YYYY.MM.DD.')
      || ' ' || pg_catalog.to_char(v_start, 'HH24:MI')
      || '–' || pg_catalog.to_char(v_end, 'HH24:MI') || '.';
    v_source_key := 'shift_reassigned_new:' || NEW.id::text || ':'
      || COALESCE(NEW.updated_at, pg_catalog.clock_timestamp())::text;
    v_metadata := pg_catalog.jsonb_build_object(
      'shift_date', v_date::text,
      'start_time', v_start::text,
      'end_time', v_end::text,
      'event', v_type
    );

    IF v_user IS NOT NULL
       AND v_user IS DISTINCT FROM v_actor
       AND EXISTS (
         SELECT 1 FROM public.organization_members m
         WHERE m.organization_id = v_org
           AND m.user_id = v_user
           AND m.status = 'active'
       ) THEN
      INSERT INTO public.organization_notifications (
        organization_id, recipient_user_id, notification_type,
        title, body, source_key, entity_type, entity_id, metadata
      ) VALUES (
        v_org, v_user, v_type, v_title, v_body, v_source_key,
        'shift', NEW.id, v_metadata
      )
      ON CONFLICT (organization_id, recipient_user_id, source_key) DO NOTHING;
    END IF;
  ELSE
    v_org := NEW.organization_id;
    v_user := NEW.user_id;
    v_date := NEW.shift_date;
    v_start := NEW.start_time;
    v_end := NEW.end_time;
    v_type := 'shift_updated';
    v_title := 'Műszakbeosztás módosítva';
    v_body := 'A beosztásod adatai megváltoztak: '
      || pg_catalog.to_char(v_date, 'YYYY.MM.DD.')
      || ' ' || pg_catalog.to_char(v_start, 'HH24:MI')
      || '–' || pg_catalog.to_char(v_end, 'HH24:MI') || '.';
    v_source_key := 'shift_updated:' || NEW.id::text || ':'
      || COALESCE(NEW.updated_at, pg_catalog.clock_timestamp())::text;
    v_metadata := pg_catalog.jsonb_build_object(
      'shift_date', v_date::text,
      'start_time', v_start::text,
      'end_time', v_end::text,
      'break_minutes', NEW.break_minutes,
      'event', v_type
    );

    IF v_user IS NOT NULL
       AND v_user IS DISTINCT FROM v_actor
       AND EXISTS (
         SELECT 1 FROM public.organization_members m
         WHERE m.organization_id = v_org
           AND m.user_id = v_user
           AND m.status = 'active'
       ) THEN
      INSERT INTO public.organization_notifications (
        organization_id, recipient_user_id, notification_type,
        title, body, source_key, entity_type, entity_id, metadata
      ) VALUES (
        v_org, v_user, v_type, v_title, v_body, v_source_key,
        'shift', NEW.id, v_metadata
      )
      ON CONFLICT (organization_id, recipient_user_id, source_key) DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_notify_company_shift_assignment()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_company_shift_assignment_notifications
  ON public.organization_shift_assignments;
CREATE TRIGGER myshift_company_shift_assignment_notifications
AFTER INSERT OR UPDATE OR DELETE
ON public.organization_shift_assignments
FOR EACH ROW
EXECUTE FUNCTION public.myshift_notify_company_shift_assignment();


CREATE OR REPLACE FUNCTION public.myshift_notify_company_invitation_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_org_name text;
  v_type text;
  v_title text;
  v_body text;
  v_source_key text;
  v_event_at timestamptz;
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF OLD.accepted_at IS NULL
     AND NEW.accepted_at IS NOT NULL
     AND NEW.revoked_at IS NULL THEN
    v_type := 'company_invitation_accepted';
    v_title := 'Céges meghívás elfogadva';
    v_body := COALESCE(NEW.email, 'A meghívott munkatárs')
      || ' elfogadta a céges meghívást.';
    v_event_at := NEW.accepted_at;
  ELSIF OLD.revoked_at IS NULL
        AND NEW.revoked_at IS NOT NULL
        AND OLD.accepted_at IS NULL THEN
    v_type := 'company_invitation_revoked';
    v_title := 'Céges meghívás visszavonva';
    v_body := 'A(z) ' || COALESCE(NEW.email, 'meghívott munkatárs')
      || ' címére küldött meghívást visszavonták.';
    v_event_at := NEW.revoked_at;
  ELSE
    RETURN NEW;
  END IF;

  IF NEW.invited_by IS NULL
     OR NEW.invited_by IS NOT DISTINCT FROM v_actor
     OR NOT EXISTS (
       SELECT 1 FROM public.organization_members m
       WHERE m.organization_id = NEW.organization_id
         AND m.user_id = NEW.invited_by
         AND m.status = 'active'
     ) THEN
    RETURN NEW;
  END IF;

  SELECT o.name INTO v_org_name
  FROM public.organizations o
  WHERE o.id = NEW.organization_id;

  v_source_key := v_type || ':' || NEW.id::text || ':'
    || COALESCE(v_event_at, pg_catalog.clock_timestamp())::text;

  INSERT INTO public.organization_notifications (
    organization_id, recipient_user_id, notification_type,
    title, body, source_key, entity_type, entity_id, metadata
  ) VALUES (
    NEW.organization_id,
    NEW.invited_by,
    v_type,
    v_title,
    COALESCE(v_org_name, 'A vállalkozás') || ' · ' || v_body,
    v_source_key,
    'invitation',
    NEW.id,
    pg_catalog.jsonb_build_object(
      'email', NEW.email,
      'role', NEW.role,
      'event', v_type,
      'event_at', v_event_at
    )
  )
  ON CONFLICT (organization_id, recipient_user_id, source_key) DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_notify_company_invitation_status()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_company_invitation_status_notifications
  ON public.organization_invitations;
CREATE TRIGGER myshift_company_invitation_status_notifications
AFTER UPDATE OF accepted_at, revoked_at
ON public.organization_invitations
FOR EACH ROW
EXECUTE FUNCTION public.myshift_notify_company_invitation_status();
