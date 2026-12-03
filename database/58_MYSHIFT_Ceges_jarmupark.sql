-- MYSHIFT Céges – szervezeti járműpark
-- Supabase SQL Editor mentési név: MYSHIFT_94__Ceges_jarmupark
-- A járművek kizárólag a saját szervezethez tartoznak.
-- A vezetési napló és GPS-session korábbi szöveges járműneveit megőrizzük.

create table if not exists public.organization_vehicles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  plate text not null check (length(trim(plate)) between 2 and 20),
  make text not null check (length(trim(make)) between 1 and 60),
  model text,
  display_name text,
  note text,
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists organization_vehicles_org_plate_uidx
  on public.organization_vehicles (organization_id, lower(trim(plate)));
create index if not exists organization_vehicles_org_active_idx
  on public.organization_vehicles (organization_id, is_active, plate);

alter table public.organization_vehicles enable row level security;

drop policy if exists organization_vehicles_select_scope on public.organization_vehicles;
create policy organization_vehicles_select_scope
on public.organization_vehicles for select to authenticated
using (
  exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_vehicles.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
  and (
    is_active
    or exists (
      select 1 from public.organization_members m
      where m.organization_id = organization_vehicles.organization_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role in ('company_owner', 'company_admin', 'admin')
    )
  )
);

drop policy if exists organization_vehicles_insert_managers on public.organization_vehicles;
create policy organization_vehicles_insert_managers
on public.organization_vehicles for insert to authenticated
with check (
  created_by = auth.uid()
  and exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_vehicles.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('company_owner', 'company_admin', 'admin')
  )
);

drop policy if exists organization_vehicles_update_managers on public.organization_vehicles;
create policy organization_vehicles_update_managers
on public.organization_vehicles for update to authenticated
using (
  exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_vehicles.organization_id
      and m.user_id = auth.uid()
      and m.role in ('company_owner', 'company_admin', 'admin')
  )
)
with check (
  exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_vehicles.organization_id
      and m.user_id = auth.uid()
      and m.role in ('company_owner', 'company_admin', 'admin')
  )
);

drop policy if exists organization_vehicles_delete_managers on public.organization_vehicles;
create policy organization_vehicles_delete_managers
on public.organization_vehicles for delete to authenticated
using (
  exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_vehicles.organization_id
      and m.user_id = auth.uid()
      and m.role in ('company_owner', 'company_admin', 'admin')
  )
);

grant select, insert, update, delete on public.organization_vehicles to authenticated;

alter table public.organization_drives
  add column if not exists vehicle_id uuid
  references public.organization_vehicles(id) on delete set null;
create index if not exists organization_drives_vehicle_idx
  on public.organization_drives (organization_id, vehicle_id);

alter table public.organization_drive_sessions
  add column if not exists vehicle_id uuid
  references public.organization_vehicles(id) on delete set null;
create index if not exists organization_drive_sessions_vehicle_idx
  on public.organization_drive_sessions (organization_id, vehicle_id);

-- A kiválasztott jármű csak ugyanahhoz a szervezethez tartozhat és aktív lehet.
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
  and (
    vehicle_id is null
    or exists (
      select 1 from public.organization_vehicles v
      where v.id = organization_drives.vehicle_id
        and v.organization_id = organization_drives.organization_id
        and v.is_active
    )
  )
);

drop policy if exists organization_drive_sessions_insert_own on public.organization_drive_sessions;
create policy organization_drive_sessions_insert_own
on public.organization_drive_sessions for insert to authenticated
with check (
  user_id = auth.uid()
  and created_by = auth.uid()
  and exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_drive_sessions.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
  and (
    vehicle_id is null
    or exists (
      select 1 from public.organization_vehicles v
      where v.id = organization_drive_sessions.vehicle_id
        and v.organization_id = organization_drive_sessions.organization_id
        and v.is_active
    )
  )
);

-- A már elindított saját GPS-session frissíthető marad akkor is,
-- ha a járművet később inaktiválják; másik szervezet járműve nem kapcsolható hozzá.
drop policy if exists organization_drive_sessions_update_own on public.organization_drive_sessions;
create policy organization_drive_sessions_update_own
on public.organization_drive_sessions for update to authenticated
using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_drive_sessions.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
  and (
    vehicle_id is null
    or exists (
      select 1 from public.organization_vehicles v
      where v.id = organization_drive_sessions.vehicle_id
        and v.organization_id = organization_drive_sessions.organization_id
    )
  )
);
