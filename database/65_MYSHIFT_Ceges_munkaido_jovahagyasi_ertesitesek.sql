-- MYSHIFT Céges – automatikus munkaidő-jóváhagyási értesítések
-- Supabase SQL Editor mentési név: MYSHIFT_101__Ceges_munkaido_jovahagyasi_ertesitesek
-- Az értesítések adatbázis-triggerből készülnek, így dolgozói fiók is kiválthatja őket.
-- Címzettek: az adott dolgozó Cégvezetője, saját csoportvezetője és a kapcsolódó projekt felelőse.
-- Döntés után kizárólag a bejegyzést rögzítő dolgozó kap eredményértesítést.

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

REVOKE ALL ON FUNCTION public.myshift_notify_company_work_entry_approval()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_company_work_entry_approval_notifications
  ON public.organization_work_entries;

CREATE TRIGGER myshift_company_work_entry_approval_notifications
AFTER INSERT OR UPDATE OF approval_status, approved_by, approved_at
ON public.organization_work_entries
FOR EACH ROW
EXECUTE FUNCTION public.myshift_notify_company_work_entry_approval();

COMMENT ON FUNCTION public.myshift_notify_company_work_entry_approval() IS
  'MYSHIFT: automatikus értesítés a jogosult céges jóváhagyóknak és a bejegyzést rögzítő dolgozónak.';
