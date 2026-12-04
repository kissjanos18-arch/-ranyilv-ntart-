-- MYSHIFT Céges – központi értesítési központ
-- Supabase SQL Editor mentési név: MYSHIFT_98__Ceges_kozponti_ertesitesi_kozpont
create table if not exists public.organization_notifications (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 recipient_user_id uuid not null references auth.users(id) on delete cascade,
 notification_type text not null check(length(trim(notification_type)) between 2 and 60),
 title text not null check(length(trim(title)) between 1 and 180),
 body text not null check(length(trim(body)) between 1 and 1000),
 source_key text not null check(length(trim(source_key)) between 1 and 240),
 entity_type text, entity_id uuid, metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(), read_at timestamptz,
 constraint organization_notifications_recipient_source_uidx unique(organization_id,recipient_user_id,source_key)
);
create index if not exists organization_notifications_inbox_idx on public.organization_notifications(organization_id,recipient_user_id,created_at desc);
alter table public.organization_notifications enable row level security;
drop policy if exists organization_notifications_select_own on public.organization_notifications;
create policy organization_notifications_select_own on public.organization_notifications for select to authenticated using (recipient_user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=organization_notifications.organization_id and m.user_id=auth.uid() and m.status='active'));
drop policy if exists organization_notifications_update_own on public.organization_notifications;
create policy organization_notifications_update_own on public.organization_notifications for update to authenticated using (recipient_user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=organization_notifications.organization_id and m.user_id=auth.uid() and m.status='active')) with check (recipient_user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=organization_notifications.organization_id and m.user_id=auth.uid() and m.status='active'));
drop policy if exists organization_notifications_insert_managers on public.organization_notifications;
create policy organization_notifications_insert_managers on public.organization_notifications for insert to authenticated with check (exists(select 1 from public.organization_members a where a.organization_id=organization_notifications.organization_id and a.user_id=auth.uid() and a.status='active' and (a.role in ('company_owner','company_admin','admin') or a.permissions->>'company_owner'='true')) and exists(select 1 from public.organization_members r where r.organization_id=organization_notifications.organization_id and r.user_id=organization_notifications.recipient_user_id and r.status='active' and (r.role in ('company_owner','company_admin','admin') or r.permissions->>'company_owner'='true')));
grant select,insert,update on public.organization_notifications to authenticated;
