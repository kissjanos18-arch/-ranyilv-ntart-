-- MYSHIFT Céges – vezetési napló
-- Supabase SQL Editor mentési név: 91_MYSHIFT_Ceges_vezetesi_naplo
create table if not exists public.organization_drives (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  drive_date date not null,
  km numeric(10,1) not null check (km >= 0 and km <= 1000000),
  departure_time time not null,
  arrival_time time not null,
  vehicle_name text,
  project_id uuid references public.organization_projects(id) on delete set null,
  project_name text,
  route_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists organization_drives_org_date_idx
  on public.organization_drives (organization_id, drive_date desc);
create index if not exists organization_drives_org_user_date_idx
  on public.organization_drives (organization_id, user_id, drive_date desc);

alter table public.organization_drives enable row level security;

drop policy if exists organization_drives_select_scope on public.organization_drives;
create policy organization_drives_select_scope
on public.organization_drives for select to authenticated
using (
  exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_drives.organization_id
      and m.user_id = auth.uid()
  )
  and (
    user_id = auth.uid()
    or exists (
      select 1 from public.organization_members m
      where m.organization_id = organization_drives.organization_id
        and m.user_id = auth.uid()
        and (
        m.role in ('company_owner','company_admin','admin')
        or (
          m.role = 'group_leader'
          and exists (
            select 1
            from public.organization_members own_member
            where own_member.organization_id = m.organization_id
              and own_member.user_id = auth.uid()
              and own_member.work_group_id is not null
              and own_member.work_group_id = (
                select target_member.work_group_id
                from public.organization_members target_member
                where target_member.organization_id = organization_drives.organization_id
                  and target_member.user_id = organization_drives.user_id
              )
          )
        )
      )
    )
  )
);

drop policy if exists organization_drives_insert_own on public.organization_drives;
create policy organization_drives_insert_own
on public.organization_drives for insert to authenticated
with check (
  user_id = auth.uid()
  and created_by = auth.uid()
  and exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_drives.organization_id
      and m.user_id = auth.uid()
  )
);

drop policy if exists organization_drives_delete_scope on public.organization_drives;
create policy organization_drives_delete_scope
on public.organization_drives for delete to authenticated
using (
  user_id = auth.uid()
  and exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_drives.organization_id
      and m.user_id = auth.uid()
  )
);

grant select, insert, delete on public.organization_drives to authenticated;
