-- MYSHIFT Céges – saját értesítések törlése
-- Supabase SQL Editor mentési név: MYSHIFT_100__Ceges_ertesitesek_torlese
-- Egyedi törlés: kizárólag a bejelentkezett címzett saját, aktív tagsághoz tartozó értesítése törölhető.
create or replace function public.myshift_company_delete_notification(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
$$;

-- Tömeges törlés: kizárólag a bejelentkezett felhasználó már olvasott értesítései.
create or replace function public.myshift_company_delete_read_notifications()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function public.myshift_company_delete_notification(uuid) from public, anon;
revoke all on function public.myshift_company_delete_read_notifications() from public, anon;
grant execute on function public.myshift_company_delete_notification(uuid) to authenticated;
grant execute on function public.myshift_company_delete_read_notifications() to authenticated;
