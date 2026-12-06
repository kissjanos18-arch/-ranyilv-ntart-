-- MYSHIFT_147_Ceges_meghivasi_es_muszakbeosztasi_ertesitesek
CREATE OR REPLACE FUNCTION public.myshift_notify_company_invitation_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
 v_user uuid; v_org text; v_role text; v_recipient uuid; v_event text; v_title text; v_body text; v_key text;
BEGIN
 IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN RETURN NEW; END IF;
 SELECT u.id INTO v_user FROM auth.users u WHERE lower(u.email)=lower(NEW.email) ORDER BY u.created_at DESC LIMIT 1;
 SELECT o.name INTO v_org FROM public.organizations o WHERE o.id=NEW.organization_id;
 v_role:=CASE NEW.role WHEN 'worker' THEN 'Dolgozó' WHEN 'group_leader' THEN 'Csoportvezető' WHEN 'office_admin' THEN 'Irodai ügyintéző' WHEN 'company_admin' THEN 'Céges rendszergazda' WHEN 'company_owner' THEN 'Cégvezető' ELSE NEW.role END;

 IF TG_OP='INSERT' THEN
  v_event:='created'; v_title:='Új céges meghívó'; v_body:=NEW.email||' meghívót kapott. Szerepkör: '||v_role||'.'; v_key:='company_invitation_created:'||NEW.id::text;
 ELSIF OLD.accepted_at IS NULL AND NEW.accepted_at IS NOT NULL THEN
  v_event:='accepted'; v_title:='Új munkatárs csatlakozott'; v_body:=NEW.email||' elfogadta a céges meghívást. Szerepkör: '||v_role||'.'; v_key:='company_invitation_accepted:'||NEW.id::text;
 ELSIF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
  v_event:='revoked'; v_title:='Céges meghívás visszavonva'; v_body:=NEW.email||' meghívását visszavonták.'; v_key:='company_invitation_revoked:'||NEW.id::text;
 ELSE
  RETURN NEW;
 END IF;

 -- A meghívott csak tagság után fér hozzá a céges értesítésekhez.
 -- Meghívás létrehozásakor és visszavonásakor ezért a céges adminok kapnak értesítést.
 IF v_event='accepted' AND v_user IS NOT NULL THEN
  INSERT INTO public.organization_notifications(organization_id,recipient_user_id,notification_type,title,body,source_key,entity_type,entity_id,metadata)
  VALUES(NEW.organization_id,v_user,'company_invitation_accepted','Meghívásod elfogadva',COALESCE(v_org,'A vállalkozás')||' céges munkaterületéhez sikeresen csatlakoztál.','company_invitation_accepted_member:'||NEW.id::text,'invitation',NEW.id,jsonb_build_object('role',NEW.role,'event',v_event))
  ON CONFLICT(organization_id,recipient_user_id,source_key) DO NOTHING;
 END IF;

 FOR v_recipient IN
  SELECT DISTINCT m.user_id
  FROM public.organization_members m
  WHERE m.organization_id=NEW.organization_id AND m.status='active'
    AND m.user_id IS DISTINCT FROM CASE WHEN v_event='accepted' THEN v_user ELSE NEW.invited_by END
    AND (m.role IN ('company_owner','company_admin','admin') OR m.permissions->>'company_owner'='true')
 LOOP
  INSERT INTO public.organization_notifications(organization_id,recipient_user_id,notification_type,title,body,source_key,entity_type,entity_id,metadata)
  VALUES(NEW.organization_id,v_recipient,
    CASE v_event WHEN 'created' THEN 'company_invitation_created' WHEN 'accepted' THEN 'company_member_joined' ELSE 'company_invitation_revoked' END,
    v_title,v_body,v_key,'invitation',NEW.id,jsonb_build_object('role',NEW.role,'event',v_event))
  ON CONFLICT(organization_id,recipient_user_id,source_key) DO NOTHING;
 END LOOP;
 RETURN NEW;
END; $function$;

REVOKE ALL ON FUNCTION public.myshift_notify_company_invitation_event() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_notify_company_invitation_event() TO service_role;
DROP TRIGGER IF EXISTS myshift_company_invitation_notifications_insert ON public.organization_invitations;
DROP TRIGGER IF EXISTS myshift_company_invitation_notifications_update ON public.organization_invitations;
CREATE TRIGGER myshift_company_invitation_notifications_insert AFTER INSERT ON public.organization_invitations FOR EACH ROW EXECUTE FUNCTION public.myshift_notify_company_invitation_event();
CREATE TRIGGER myshift_company_invitation_notifications_update AFTER UPDATE OF accepted_at,revoked_at ON public.organization_invitations FOR EACH ROW EXECUTE FUNCTION public.myshift_notify_company_invitation_event();

CREATE OR REPLACE FUNCTION public.myshift_notify_company_shift_assignment_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v_event text; v_title text; v_body text; v_key text;
BEGIN
 IF public.myshift_is_organization_restore_context(CASE WHEN TG_OP='DELETE' THEN OLD.organization_id ELSE NEW.organization_id END) THEN
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_OP='DELETE' THEN
  INSERT INTO public.organization_notifications(organization_id,recipient_user_id,notification_type,title,body,source_key,entity_type,entity_id,metadata)
  VALUES(OLD.organization_id,OLD.user_id,'shift_cancelled','Műszakbeosztás törölve',to_char(OLD.shift_date,'YYYY.MM.DD.')||' · '||left(OLD.start_time::text,5)||'–'||left(OLD.end_time::text,5)||' – a tervezett műszakodat törölték.','shift_cancelled:'||OLD.id::text||':'||txid_current()::text,'shift',OLD.id,jsonb_build_object('event','cancelled','shift_date',OLD.shift_date::text,'start_time',OLD.start_time::text,'end_time',OLD.end_time::text))
  ON CONFLICT(organization_id,recipient_user_id,source_key) DO NOTHING;
  RETURN OLD;
 END IF;
 IF TG_OP='INSERT' THEN
  v_event:='assigned'; v_title:='Új műszakbeosztás'; v_body:=to_char(NEW.shift_date,'YYYY.MM.DD.')||' · '||left(NEW.start_time::text,5)||'–'||left(NEW.end_time::text,5)||' – új műszakot osztottak be neked.'; v_key:='shift_assigned:'||NEW.id::text||':'||txid_current()::text;
 ELSIF OLD.user_id IS DISTINCT FROM NEW.user_id THEN
  INSERT INTO public.organization_notifications(organization_id,recipient_user_id,notification_type,title,body,source_key,entity_type,entity_id,metadata)
  VALUES(OLD.organization_id,OLD.user_id,'shift_reassigned','Műszakbeosztás módosult',to_char(OLD.shift_date,'YYYY.MM.DD.')||' – a korábbi műszakodat másik munkatárshoz rendelték.','shift_reassigned:'||OLD.id::text||':'||txid_current()::text,'shift',OLD.id,jsonb_build_object('event','reassigned','shift_date',OLD.shift_date::text))
  ON CONFLICT(organization_id,recipient_user_id,source_key) DO NOTHING;
  v_event:='assigned'; v_title:='Új műszakbeosztás'; v_body:=to_char(NEW.shift_date,'YYYY.MM.DD.')||' · '||left(NEW.start_time::text,5)||'–'||left(NEW.end_time::text,5)||' – új műszakot osztottak be neked.'; v_key:='shift_assigned:'||NEW.id::text||':'||txid_current()::text;
 ELSE
  IF OLD.shift_date IS NOT DISTINCT FROM NEW.shift_date AND OLD.start_time IS NOT DISTINCT FROM NEW.start_time AND OLD.end_time IS NOT DISTINCT FROM NEW.end_time AND OLD.break_minutes IS NOT DISTINCT FROM NEW.break_minutes AND OLD.note IS NOT DISTINCT FROM NEW.note THEN RETURN NEW; END IF;
  v_event:='updated'; v_title:='Műszakbeosztás módosult'; v_body:=to_char(NEW.shift_date,'YYYY.MM.DD.')||' · '||left(NEW.start_time::text,5)||'–'||left(NEW.end_time::text,5)||' – módosították a tervezett műszakodat.'; v_key:='shift_updated:'||NEW.id::text||':'||txid_current()::text;
 END IF;
 INSERT INTO public.organization_notifications(organization_id,recipient_user_id,notification_type,title,body,source_key,entity_type,entity_id,metadata)
 VALUES(NEW.organization_id,NEW.user_id,CASE v_event WHEN 'assigned' THEN 'shift_assigned' ELSE 'shift_updated' END,v_title,v_body,v_key,'shift',NEW.id,jsonb_build_object('event',v_event,'shift_date',NEW.shift_date::text,'start_time',NEW.start_time::text,'end_time',NEW.end_time::text,'break_minutes',NEW.break_minutes))
 ON CONFLICT(organization_id,recipient_user_id,source_key) DO NOTHING;
 RETURN NEW;
END; $function$;
REVOKE ALL ON FUNCTION public.myshift_notify_company_shift_assignment_event() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_notify_company_shift_assignment_event() TO service_role;
DROP TRIGGER IF EXISTS myshift_company_shift_assignment_notifications ON public.organization_shift_assignments;
CREATE TRIGGER myshift_company_shift_assignment_notifications AFTER INSERT OR UPDATE OR DELETE ON public.organization_shift_assignments FOR EACH ROW EXECUTE FUNCTION public.myshift_notify_company_shift_assignment_event();
