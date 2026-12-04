-- MYSHIFT Céges – saját értesítések biztonságos törlése
-- Supabase SQL Editor mentési név: MYSHIFT_100__Ceges_ertesitesek_torlese
-- A címzett kizárólag a saját, aktív céges tagságához tartozó értesítéseit törölheti.
grant delete on table public.organization_notifications to authenticated;

drop policy if exists organization_notifications_delete_own on public.organization_notifications;
create policy organization_notifications_delete_own
on public.organization_notifications
for delete
to authenticated
using (
  recipient_user_id = auth.uid()
  and exists (
    select 1
    from public.organization_members m
    where m.organization_id = organization_notifications.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
);
