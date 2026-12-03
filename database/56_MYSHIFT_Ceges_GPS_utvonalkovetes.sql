-- MYSHIFT Céges – élő GPS útvonalkövetés
-- Supabase SQL Editor mentési név: MYSHIFT_92__Ceges_GPS_utvonalkovetes
create table if not exists public.organization_drive_sessions (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, created_by uuid not null references auth.users(id),
 drive_date date not null, started_at timestamptz not null, ended_at timestamptz,
 km numeric(10,3) not null default 0 check(km>=0 and km<=1000000), point_count integer not null default 0 check(point_count>=0),
 vehicle_name text, project_id uuid references public.organization_projects(id) on delete set null, project_name text,
 status text not null default 'active' check(status in ('active','completed','cancelled')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists organization_drive_sessions_one_active_user_idx on public.organization_drive_sessions(organization_id,user_id) where status='active';
create index if not exists organization_drive_sessions_org_date_idx on public.organization_drive_sessions(organization_id,drive_date desc);
create table if not exists public.organization_drive_gps_points (
 id uuid primary key default gen_random_uuid(), session_id uuid not null references public.organization_drive_sessions(id) on delete cascade,
 organization_id uuid not null references public.organizations(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
 point_no integer not null check(point_no>0), latitude double precision not null check(latitude between -90 and 90), longitude double precision not null check(longitude between -180 and 180),
 accuracy_m double precision not null default 0 check(accuracy_m>=0), recorded_at timestamptz not null, created_at timestamptz not null default now(), unique(session_id,point_no)
);
create index if not exists organization_drive_gps_points_session_idx on public.organization_drive_gps_points(session_id,point_no);
alter table public.organization_drive_sessions enable row level security;
alter table public.organization_drive_gps_points enable row level security;
drop policy if exists organization_drive_sessions_select_scope on public.organization_drive_sessions;
create policy organization_drive_sessions_select_scope on public.organization_drive_sessions for select to authenticated using (
 exists(select 1 from public.organization_members m where m.organization_id=organization_drive_sessions.organization_id and m.user_id=auth.uid()) and
 (user_id=auth.uid() or exists(select 1 from public.organization_members m where m.organization_id=organization_drive_sessions.organization_id and m.user_id=auth.uid() and (
 m.role in ('company_owner','company_admin','admin') or (m.role='group_leader' and exists(
 select 1 from public.organization_members own_member join public.organization_members target_member on target_member.organization_id=own_member.organization_id and target_member.work_group_id=own_member.work_group_id
 where own_member.organization_id=organization_drive_sessions.organization_id and own_member.user_id=auth.uid() and own_member.work_group_id is not null and target_member.user_id=organization_drive_sessions.user_id)))))
);
drop policy if exists organization_drive_sessions_insert_own on public.organization_drive_sessions;
create policy organization_drive_sessions_insert_own on public.organization_drive_sessions for insert to authenticated with check(user_id=auth.uid() and created_by=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=organization_drive_sessions.organization_id and m.user_id=auth.uid() and m.status='active'));
drop policy if exists organization_drive_sessions_update_own on public.organization_drive_sessions;
create policy organization_drive_sessions_update_own on public.organization_drive_sessions for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and exists(select 1 from public.organization_members m where m.organization_id=organization_drive_sessions.organization_id and m.user_id=auth.uid() and m.status='active'));
drop policy if exists organization_drive_sessions_delete_own on public.organization_drive_sessions;
create policy organization_drive_sessions_delete_own on public.organization_drive_sessions for delete to authenticated using(user_id=auth.uid());
drop policy if exists organization_drive_gps_points_select_scope on public.organization_drive_gps_points;
create policy organization_drive_gps_points_select_scope on public.organization_drive_gps_points for select to authenticated using(exists(select 1 from public.organization_drive_sessions s where s.id=organization_drive_gps_points.session_id and s.organization_id=organization_drive_gps_points.organization_id));
drop policy if exists organization_drive_gps_points_insert_own on public.organization_drive_gps_points;
create policy organization_drive_gps_points_insert_own on public.organization_drive_gps_points for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.organization_drive_sessions s where s.id=organization_drive_gps_points.session_id and s.organization_id=organization_drive_gps_points.organization_id and s.user_id=auth.uid() and s.status='active') and exists(select 1 from public.organization_members m where m.organization_id=organization_drive_gps_points.organization_id and m.user_id=auth.uid() and m.status='active'));
drop policy if exists organization_drive_gps_points_delete_own on public.organization_drive_gps_points;
create policy organization_drive_gps_points_delete_own on public.organization_drive_gps_points for delete to authenticated using(user_id=auth.uid());
grant select,insert,update,delete on public.organization_drive_sessions to authenticated;
grant select,insert,delete on public.organization_drive_gps_points to authenticated;
