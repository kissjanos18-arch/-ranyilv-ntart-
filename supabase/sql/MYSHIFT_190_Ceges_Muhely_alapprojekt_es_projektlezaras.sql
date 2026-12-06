-- MYSHIFT_190_Ceges_Muhely_alapprojekt_es_projektlezaras.sql
-- Minden aktív céges dolgozó automatikusan megkapja a Műhely alapprojektet.
-- A dolgozó csak aktív, saját projekthozzárendelésű projekthez rögzíthet új munkanapot.
-- A lezárt projekt korábbi munkaidő-bejegyzései változatlanul megmaradnak.

CREATE OR REPLACE FUNCTION public.myshift_ensure_organization_workshop(p_organization_id uuid, p_created_by uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_project_id uuid;
BEGIN
  SELECT p.id INTO v_project_id FROM public.organization_projects AS p
  WHERE p.organization_id=p_organization_id AND lower(btrim(p.name))=lower('Műhely')
  ORDER BY p.created_at,p.id LIMIT 1;
  IF v_project_id IS NULL THEN
    INSERT INTO public.organization_projects(organization_id,name,description,status,created_by)
    VALUES(p_organization_id,'Műhely','Minden dolgozó alapértelmezett munkahelye.','active',p_created_by)
    RETURNING id INTO v_project_id;
  ELSE
    UPDATE public.organization_projects SET status='active',updated_at=now()
    WHERE id=v_project_id AND organization_id=p_organization_id AND status<>'active';
  END IF;
  RETURN v_project_id;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.myshift_ensure_organization_workshop(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.myshift_create_organization_workshop()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN PERFORM public.myshift_ensure_organization_workshop(NEW.id,NEW.created_by); RETURN NEW; END;
$function$;
REVOKE EXECUTE ON FUNCTION public.myshift_create_organization_workshop() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS myshift_create_organization_workshop ON public.organizations;
CREATE TRIGGER myshift_create_organization_workshop AFTER INSERT ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.myshift_create_organization_workshop();

CREATE OR REPLACE FUNCTION public.myshift_assign_member_to_workshop()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_project_id uuid;
BEGIN
  IF NEW.status<>'active' THEN RETURN NEW; END IF;
  SELECT p.id INTO v_project_id FROM public.organization_projects AS p
  WHERE p.organization_id=NEW.organization_id AND lower(btrim(p.name))=lower('Műhely') AND p.status='active'
  ORDER BY p.created_at,p.id LIMIT 1;
  IF v_project_id IS NULL THEN
    SELECT public.myshift_ensure_organization_workshop(NEW.organization_id,o.created_by) INTO v_project_id
    FROM public.organizations AS o WHERE o.id=NEW.organization_id;
  END IF;
  INSERT INTO public.organization_project_members(organization_id,project_id,user_id,project_role)
  VALUES(NEW.organization_id,v_project_id,NEW.user_id,'worker')
  ON CONFLICT(project_id,user_id) DO NOTHING;
  RETURN NEW;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.myshift_assign_member_to_workshop() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS myshift_assign_member_to_workshop ON public.organization_members;
CREATE TRIGGER myshift_assign_member_to_workshop AFTER INSERT OR UPDATE OF status ON public.organization_members
FOR EACH ROW WHEN(NEW.status='active') EXECUTE FUNCTION public.myshift_assign_member_to_workshop();

INSERT INTO public.organization_projects(organization_id,name,description,status,created_by)
SELECT o.id,'Műhely','Minden dolgozó alapértelmezett munkahelye.','active',o.created_by
FROM public.organizations AS o
WHERE NOT EXISTS(SELECT 1 FROM public.organization_projects AS p WHERE p.organization_id=o.id AND lower(btrim(p.name))=lower('Műhely'));

INSERT INTO public.organization_project_members(organization_id,project_id,user_id,project_role)
SELECT m.organization_id,p.id,m.user_id,'worker'
FROM public.organization_members AS m
JOIN public.organization_projects AS p ON p.organization_id=m.organization_id AND lower(btrim(p.name))=lower('Műhely') AND p.status='active'
WHERE m.status='active'
ON CONFLICT(project_id,user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.myshift_guard_workshop_project()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF lower(btrim(OLD.name))=lower('Műhely') THEN
    IF TG_OP='DELETE' THEN
      RAISE EXCEPTION 'A Műhely minden dolgozó alapprojektje, ezért nem törölhető.' USING ERRCODE='42501';
    END IF;
    IF lower(btrim(NEW.name))<>lower('Műhely') OR NEW.status<>'active' THEN
      RAISE EXCEPTION 'A Műhely alapprojekt neve és aktív állapota nem módosítható.' USING ERRCODE='42501';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.myshift_guard_workshop_project() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS myshift_guard_workshop_project ON public.organization_projects;
CREATE TRIGGER myshift_guard_workshop_project BEFORE UPDATE OF name,status OR DELETE ON public.organization_projects
FOR EACH ROW EXECUTE FUNCTION public.myshift_guard_workshop_project();

CREATE OR REPLACE FUNCTION public.myshift_guard_work_entry_project()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_workshop_id uuid; v_project_status text; v_is_member boolean;
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND NEW.project_id IS NOT DISTINCT FROM OLD.project_id
     AND NEW.category IS NOT DISTINCT FROM OLD.category THEN RETURN NEW; END IF;
  IF NEW.category<>'work' THEN NEW.project_id:=NULL; RETURN NEW; END IF;
  IF NEW.project_id IS NULL THEN
    SELECT p.id INTO v_workshop_id FROM public.organization_projects AS p
    WHERE p.organization_id=NEW.organization_id AND lower(btrim(p.name))=lower('Műhely') AND p.status='active'
    ORDER BY p.created_at,p.id LIMIT 1;
    NEW.project_id:=v_workshop_id;
  END IF;
  IF NEW.project_id IS NULL THEN
    RAISE EXCEPTION 'Munkaidő rögzítéséhez aktív projektet kell választani.' USING ERRCODE='23514';
  END IF;
  SELECT p.status INTO v_project_status FROM public.organization_projects AS p
  WHERE p.id=NEW.project_id AND p.organization_id=NEW.organization_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'A kiválasztott projekt nem tartozik ehhez a céghez.' USING ERRCODE='23514'; END IF;
  IF v_project_status<>'active' THEN RAISE EXCEPTION 'Lezárt projekthez nem lehet új munkaidőt rögzíteni.' USING ERRCODE='23514'; END IF;
  SELECT EXISTS(SELECT 1 FROM public.organization_project_members AS pm
    WHERE pm.organization_id=NEW.organization_id AND pm.project_id=NEW.project_id AND pm.user_id=NEW.user_id)
    INTO v_is_member;
  IF NOT v_is_member THEN RAISE EXCEPTION 'Csak a dolgozóhoz rendelt aktív projekthez rögzíthető munkaidő.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.myshift_guard_work_entry_project() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS myshift_guard_work_entry_project ON public.organization_work_entries;
CREATE TRIGGER myshift_guard_work_entry_project BEFORE INSERT OR UPDATE OF organization_id,user_id,project_id,category
ON public.organization_work_entries FOR EACH ROW EXECUTE FUNCTION public.myshift_guard_work_entry_project();
