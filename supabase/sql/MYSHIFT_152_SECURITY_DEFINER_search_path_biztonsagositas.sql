-- MYSHIFT 152: Harden SECURITY DEFINER search_path configuration.
-- This migration narrows search_path to the empty path and schema-qualifies
-- built-in JSON/string functions used by the notification RPCs.

CREATE OR REPLACE FUNCTION public.myshift_company_create_notifications(p_notifications jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_item jsonb;
  v_count integer := 0;
  v_org uuid;
  v_recipient uuid;
begin
  if v_actor is null then raise exception 'Bejelentkezés szükséges.'; end if;
  if pg_catalog.jsonb_typeof(p_notifications) <> 'array'
     or pg_catalog.jsonb_array_length(p_notifications) > 500 then
    raise exception 'Érvénytelen értesítési lista.';
  end if;

  for v_item in select value from pg_catalog.jsonb_array_elements(p_notifications)
  loop
    v_org := (v_item->>'organization_id')::uuid;
    v_recipient := (v_item->>'recipient_user_id')::uuid;
    if not exists (
      select 1 from public.organization_members m
      where m.organization_id = v_org and m.user_id = v_actor and m.status = 'active'
        and (m.role in ('company_owner','company_admin','admin') or m.permissions->>'company_owner' = 'true')
    ) then raise exception 'Nincs jogosultság értesítés létrehozásához ebben a szervezetben.'; end if;
    if not exists (
      select 1 from public.organization_members m
      where m.organization_id = v_org and m.user_id = v_recipient and m.status = 'active'
        and (m.role in ('company_owner','company_admin','admin') or m.permissions->>'company_owner' = 'true')
    ) then raise exception 'A címzett nem aktív céges vezető vagy rendszergazda.'; end if;
    if pg_catalog.length(pg_catalog.btrim(coalesce(v_item->>'notification_type',''))) not between 2 and 60
       or pg_catalog.length(pg_catalog.btrim(coalesce(v_item->>'title',''))) not between 1 and 180
       or pg_catalog.length(pg_catalog.btrim(coalesce(v_item->>'body',''))) not between 1 and 1000
       or pg_catalog.length(pg_catalog.btrim(coalesce(v_item->>'source_key',''))) not between 1 and 240 then
      raise exception 'Az értesítés kötelező mezői hiányoznak vagy túl hosszúak.';
    end if;
  end loop;

  insert into public.organization_notifications
    (organization_id, recipient_user_id, notification_type, title, body, source_key, entity_type, entity_id, metadata)
  select
    (x->>'organization_id')::uuid, (x->>'recipient_user_id')::uuid,
    x->>'notification_type', x->>'title', x->>'body', x->>'source_key',
    nullif(x->>'entity_type',''), nullif(x->>'entity_id','')::uuid,
    case when pg_catalog.jsonb_typeof(x->'metadata') = 'object' then x->'metadata' else '{}'::jsonb end
  from pg_catalog.jsonb_array_elements(p_notifications) as t(x)
  on conflict (organization_id, recipient_user_id, source_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.myshift_company_delete_notification(p_notification_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_actor is null then
    raise exception 'Bejelentkezés szükséges.';
  end if;

  delete from public.organization_notifications n
  where n.id = p_notification_id
    and n.recipient_user_id = v_actor
    and exists (
      select 1
      from public.organization_members m
      where m.organization_id = n.organization_id
        and m.user_id = v_actor
        and m.status = 'active'
    );

  get diagnostics v_deleted = row_count;
  return v_deleted = 1;
end;
$function$;

CREATE OR REPLACE FUNCTION public.myshift_company_delete_read_notifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_actor is null then
    raise exception 'Bejelentkezés szükséges.';
  end if;

  delete from public.organization_notifications n
  where n.recipient_user_id = v_actor
    and n.read_at is not null
    and exists (
      select 1
      from public.organization_members m
      where m.organization_id = n.organization_id
        and m.user_id = v_actor
        and m.status = 'active'
    );

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$function$;

CREATE OR REPLACE FUNCTION public.myshift_company_add_drive_km_to_vehicle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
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
