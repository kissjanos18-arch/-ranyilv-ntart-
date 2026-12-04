-- MYSHIFT Céges – értesítési központ jogosultsági megerősítése
-- Supabase SQL Editor mentési név: MYSHIFT_99__Ceges_ertesitesi_kozpont_biztonsag
revoke insert, update on table public.organization_notifications from authenticated;
grant update (read_at) on table public.organization_notifications to authenticated;

create or replace function public.myshift_company_create_notifications(p_notifications jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_item jsonb;
  v_count integer := 0;
  v_org uuid;
  v_recipient uuid;
begin
  if v_actor is null then raise exception 'Bejelentkezés szükséges.'; end if;
  if jsonb_typeof(p_notifications) <> 'array' or jsonb_array_length(p_notifications) > 500 then
    raise exception 'Érvénytelen értesítési lista.';
  end if;

  for v_item in select value from jsonb_array_elements(p_notifications)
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
    if length(trim(coalesce(v_item->>'notification_type',''))) not between 2 and 60
       or length(trim(coalesce(v_item->>'title',''))) not between 1 and 180
       or length(trim(coalesce(v_item->>'body',''))) not between 1 and 1000
       or length(trim(coalesce(v_item->>'source_key',''))) not between 1 and 240 then
      raise exception 'Az értesítés kötelező mezői hiányoznak vagy túl hosszúak.';
    end if;
  end loop;

  insert into public.organization_notifications
    (organization_id, recipient_user_id, notification_type, title, body, source_key, entity_type, entity_id, metadata)
  select
    (x->>'organization_id')::uuid, (x->>'recipient_user_id')::uuid,
    x->>'notification_type', x->>'title', x->>'body', x->>'source_key',
    nullif(x->>'entity_type',''), nullif(x->>'entity_id','')::uuid,
    case when jsonb_typeof(x->'metadata') = 'object' then x->'metadata' else '{}'::jsonb end
  from jsonb_array_elements(p_notifications) as t(x)
  on conflict (organization_id, recipient_user_id, source_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.myshift_company_create_notifications(jsonb) from public, anon;
grant execute on function public.myshift_company_create_notifications(jsonb) to authenticated;
