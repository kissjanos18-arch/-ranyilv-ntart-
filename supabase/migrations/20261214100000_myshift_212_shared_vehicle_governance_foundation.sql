-- MYSHIFT 212 – közös járműnyilvántartás és hozzáférés-kezelési alap
-- Additív migráció: a SAJÁT GARAGE és organization_vehicles meglévő adatait nem módosítja.
-- Az éles adatbázisra kizárólag külön, jóváhagyott migrációfuttatás telepítheti.
--
-- Alapelv:
--   * a rendszám csak keresési jelölt, nem globális egyedi kulcs;
--   * egy járműhöz egy közös kilométeróra-adatfolyam tartozik;
--   * a személyes/céges vezetési naplók külön maradnak;
--   * minden hozzáférés RLS + szerveroldali jogosultságellenőrzés mögött van.

create table if not exists public.shared_vehicles (
  id uuid primary key default gen_random_uuid(),
  plate text not null check (length(btrim(plate)) between 2 and 20),
  normalized_plate text generated always as (
    regexp_replace(upper(btrim(plate)), '[^A-Z0-9]', '', 'g')
  ) stored,
  make text not null check (length(btrim(make)) between 1 and 60),
  model text,
  display_name text,
  note text,
  owner_user_id uuid references auth.users(id) on delete cascade,
  owner_organization_id uuid references public.organizations(id) on delete restrict,
  current_odometer_km numeric(12,1) not null default 0
    check (current_odometer_km >= 0),
  status text not null default 'active'
    check (status in ('active','suspended','archived')),
  created_by uuid not null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint shared_vehicles_exactly_one_owner
    check ((owner_user_id is not null) <> (owner_organization_id is not null)),
  constraint shared_vehicles_normalized_plate_not_empty
    check (length(normalized_plate) between 2 and 20)
);

-- Szándékosan nem UNIQUE: a rendszám önmagában nem bizonyítja, hogy két rekord
-- ugyanahhoz a járműhöz tartozik. A találat későbbi jóváhagyási folyamatot indít.
create index if not exists shared_vehicles_plate_lookup_idx
  on public.shared_vehicles (normalized_plate, status);
create index if not exists shared_vehicles_owner_user_idx
  on public.shared_vehicles (owner_user_id, status)
  where owner_user_id is not null;
create index if not exists shared_vehicles_owner_org_idx
  on public.shared_vehicles (owner_organization_id, status)
  where owner_organization_id is not null;

create table if not exists public.shared_vehicle_access (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.shared_vehicles(id) on delete restrict,
  user_id uuid references auth.users(id) on delete restrict,
  organization_id uuid references public.organizations(id) on delete restrict,
  access_role text not null default 'driver'
    check (access_role in ('viewer','driver','manager')),
  status text not null default 'active'
    check (status in ('active','revoked','suspended')),
  granted_by uuid not null,
  granted_at timestamptz not null default pg_catalog.now(),
  revoked_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  constraint shared_vehicle_access_one_subject
    check ((user_id is not null) <> (organization_id is not null))
);

create unique index if not exists shared_vehicle_access_active_user_uidx
  on public.shared_vehicle_access (vehicle_id, user_id)
  where user_id is not null and status = 'active';
create unique index if not exists shared_vehicle_access_active_org_uidx
  on public.shared_vehicle_access (vehicle_id, organization_id)
  where organization_id is not null and status = 'active';
create index if not exists shared_vehicle_access_user_status_idx
  on public.shared_vehicle_access (user_id, status)
  where user_id is not null;
create index if not exists shared_vehicle_access_org_status_idx
  on public.shared_vehicle_access (organization_id, status)
  where organization_id is not null;

create table if not exists public.shared_vehicle_requests (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.shared_vehicles(id) on delete restrict,
  requester_user_id uuid references auth.users(id) on delete set null,
  requester_organization_id uuid references public.organizations(id) on delete restrict,
  owner_user_id uuid, -- retained as an ownership reference; account deletion must not be blocked
  owner_organization_id uuid references public.organizations(id) on delete restrict,
  requested_scope text not null check (requested_scope in ('user','organization')),
  requested_role text not null default 'driver'
    check (requested_role in ('viewer','driver')),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','cancelled')),
  decision_note text,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  constraint shared_vehicle_requests_owner_present
    check ((owner_user_id is not null) <> (owner_organization_id is not null)),
  constraint shared_vehicle_requests_scope_target
    check (
      (requested_scope = 'user' and requester_organization_id is null)
      or (requested_scope = 'organization' and requester_organization_id is not null)
    )
);

create unique index if not exists shared_vehicle_requests_pending_user_uidx
  on public.shared_vehicle_requests (vehicle_id, requester_user_id)
  where status = 'pending' and requested_scope = 'user';
create unique index if not exists shared_vehicle_requests_pending_org_uidx
  on public.shared_vehicle_requests (vehicle_id, requester_organization_id)
  where status = 'pending' and requested_scope = 'organization';
create index if not exists shared_vehicle_requests_status_created_idx
  on public.shared_vehicle_requests (status, created_at desc);

create table if not exists public.shared_vehicle_odometer_events (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.shared_vehicles(id) on delete restrict,
  idempotency_key uuid not null,
  odometer_km numeric(12,1) not null check (odometer_km >= 0),
  previous_odometer_km numeric(12,1) not null check (previous_odometer_km >= 0),
  source text not null check (source in ('manual','drive_sync','import')),
  note text,
  recorded_by uuid not null,
  occurred_at timestamptz not null default pg_catalog.now(),
  created_at timestamptz not null default pg_catalog.now(),
  constraint shared_vehicle_odometer_non_decreasing
    check (odometer_km >= previous_odometer_km),
  constraint shared_vehicle_odometer_idempotency
    unique (vehicle_id, idempotency_key)
);
create index if not exists shared_vehicle_odometer_vehicle_time_idx
  on public.shared_vehicle_odometer_events (vehicle_id, created_at desc);

create table if not exists public.shared_vehicle_audit_log (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references public.shared_vehicles(id) on delete restrict,
  request_id uuid references public.shared_vehicle_requests(id) on delete restrict,
  actor_user_id uuid not null,
  operation text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now()
);
create index if not exists shared_vehicle_audit_vehicle_time_idx
  on public.shared_vehicle_audit_log (vehicle_id, created_at desc);
create index if not exists shared_vehicle_audit_request_idx
  on public.shared_vehicle_audit_log (request_id)
  where request_id is not null;

-- A security-definer helper izolálja az összetett hozzáférés-ellenőrzést az RLS
-- policy-k rekurziójától. A helper kizárólag boolean eredményt ad vissza.
create or replace function public.myshift_can_access_shared_vehicle(p_vehicle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(public.myshift_is_platform_admin(), false)
    or exists (
      select 1
      from public.shared_vehicles v
      where v.id = p_vehicle_id
        and (
          v.owner_user_id = auth.uid()
          or (
            v.owner_organization_id is not null
            and public.myshift_is_org_manager(v.owner_organization_id)
          )
          or (
            v.status = 'active'
            and exists (
              select 1
              from public.shared_vehicle_access a
              where a.vehicle_id = v.id
                and a.status = 'active'
                and (
                  a.user_id = auth.uid()
                  or (
                    a.organization_id is not null
                    and exists (
                      select 1
                      from public.organization_members m
                      where m.organization_id = a.organization_id
                        and m.user_id = auth.uid()
                        and m.status = 'active'
                    )
                  )
                )
            )
          )
        )
    );
$function$;

create or replace function public.myshift_can_manage_shared_vehicle(p_vehicle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(public.myshift_is_platform_admin(), false)
    or exists (
      select 1
      from public.shared_vehicles v
      where v.id = p_vehicle_id
        and (
          v.owner_user_id = auth.uid()
          or (
            v.owner_organization_id is not null
            and public.myshift_is_org_manager(v.owner_organization_id)
          )
          or exists (
            select 1
            from public.shared_vehicle_access a
            where a.vehicle_id = v.id
              and a.user_id = auth.uid()
              and a.status = 'active'
              and a.access_role = 'manager'
          )
        )
    );
$function$;

create or replace function public.myshift_can_write_shared_vehicle(p_vehicle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select public.myshift_can_manage_shared_vehicle(p_vehicle_id)
    or exists (
      select 1
      from public.shared_vehicle_access a
      where a.vehicle_id = p_vehicle_id
        and a.user_id = auth.uid()
        and a.status = 'active'
        and a.access_role in ('driver','manager')
    )
    or exists (
      select 1
      from public.shared_vehicle_access a
      join public.organization_members m
        on m.organization_id = a.organization_id
       and m.user_id = auth.uid()
       and m.status = 'active'
      where a.vehicle_id = p_vehicle_id
        and a.organization_id is not null
        and a.status = 'active'
        and a.access_role in ('driver','manager')
    );
$function$;

revoke all on function public.myshift_can_access_shared_vehicle(uuid) from public, anon;
revoke all on function public.myshift_can_manage_shared_vehicle(uuid) from public, anon;
revoke all on function public.myshift_can_write_shared_vehicle(uuid) from public, anon;
grant execute on function public.myshift_can_access_shared_vehicle(uuid) to authenticated;
grant execute on function public.myshift_can_manage_shared_vehicle(uuid) to authenticated;
grant execute on function public.myshift_can_write_shared_vehicle(uuid) to authenticated;

alter table public.shared_vehicles enable row level security;
alter table public.shared_vehicle_access enable row level security;
alter table public.shared_vehicle_requests enable row level security;
alter table public.shared_vehicle_odometer_events enable row level security;
alter table public.shared_vehicle_audit_log enable row level security;

drop policy if exists shared_vehicles_select_access on public.shared_vehicles;
create policy shared_vehicles_select_access
on public.shared_vehicles for select to authenticated
using (
  public.myshift_is_platform_admin()
  or owner_user_id = auth.uid()
  or (
    owner_organization_id is not null
    and public.myshift_is_org_manager(owner_organization_id)
  )
  or (
    status = 'active'
    and exists (
      select 1
      from public.shared_vehicle_access a
      where a.vehicle_id = shared_vehicles.id
        and a.status = 'active'
        and (
          a.user_id = auth.uid()
          or (
            a.organization_id is not null
            and exists (
              select 1
              from public.organization_members m
              where m.organization_id = a.organization_id
                and m.user_id = auth.uid()
                and m.status = 'active'
            )
          )
        )
    )
  )
);

drop policy if exists shared_vehicles_insert_owner on public.shared_vehicles;
create policy shared_vehicles_insert_owner
on public.shared_vehicles for insert to authenticated
with check (
  created_by = auth.uid()
  and (
    (owner_user_id = auth.uid() and owner_organization_id is null)
    or (
      owner_user_id is null
      and owner_organization_id is not null
      and public.myshift_is_org_manager(owner_organization_id)
    )
  )
);

drop policy if exists shared_vehicles_update_manager on public.shared_vehicles;
create policy shared_vehicles_update_manager
on public.shared_vehicles for update to authenticated
using (public.myshift_can_manage_shared_vehicle(id))
with check (public.myshift_can_manage_shared_vehicle(id));

drop policy if exists shared_vehicle_access_select_scope on public.shared_vehicle_access;
create policy shared_vehicle_access_select_scope
on public.shared_vehicle_access for select to authenticated
using (public.myshift_can_access_shared_vehicle(vehicle_id));

drop policy if exists shared_vehicle_requests_select_scope on public.shared_vehicle_requests;
create policy shared_vehicle_requests_select_scope
on public.shared_vehicle_requests for select to authenticated
using (
  requester_user_id = auth.uid()
  or owner_user_id = auth.uid()
  or (
    requester_organization_id is not null
    and public.myshift_is_org_manager(requester_organization_id)
  )
  or (
    owner_organization_id is not null
    and public.myshift_is_org_manager(owner_organization_id)
  )
  or public.myshift_is_platform_admin()
);

drop policy if exists shared_vehicle_odometer_select_scope on public.shared_vehicle_odometer_events;
create policy shared_vehicle_odometer_select_scope
on public.shared_vehicle_odometer_events for select to authenticated
using (public.myshift_can_access_shared_vehicle(vehicle_id));

drop policy if exists shared_vehicle_audit_select_scope on public.shared_vehicle_audit_log;
create policy shared_vehicle_audit_select_scope
on public.shared_vehicle_audit_log for select to authenticated
using (
  public.myshift_is_platform_admin()
  or public.myshift_can_manage_shared_vehicle(vehicle_id)
);

revoke all on public.shared_vehicles from anon, authenticated;
revoke all on public.shared_vehicle_access from anon, authenticated;
revoke all on public.shared_vehicle_requests from anon, authenticated;
revoke all on public.shared_vehicle_odometer_events from anon, authenticated;
revoke all on public.shared_vehicle_audit_log from anon, authenticated;

grant select, insert on public.shared_vehicles to authenticated;
grant update (plate, make, model, display_name, note, status, updated_at)
  on public.shared_vehicles to authenticated;
grant select on public.shared_vehicle_access to authenticated;
grant select on public.shared_vehicle_requests to authenticated;
grant select on public.shared_vehicle_odometer_events to authenticated;
grant select on public.shared_vehicle_audit_log to authenticated;

-- Az owner és a tulajdonosi szervezet nem cserélhető át egy sima kliens UPDATE-tel.
create or replace function public.myshift_guard_shared_vehicle_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.id is distinct from old.id
     or new.owner_user_id is distinct from old.owner_user_id
     or new.owner_organization_id is distinct from old.owner_organization_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'A közös jármű tulajdonosi azonosítója nem módosítható.'
      using errcode = '42501';
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;
revoke all on function public.myshift_guard_shared_vehicle_identity() from public, anon, authenticated;
drop trigger if exists myshift_guard_shared_vehicle_identity on public.shared_vehicles;
create trigger myshift_guard_shared_vehicle_identity
before update on public.shared_vehicles
for each row execute function public.myshift_guard_shared_vehicle_identity();

-- A jármű létrehozása és adatainak módosítása is bekerül az auditnaplóba.
create or replace function public.myshift_audit_shared_vehicle_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid;
begin
  v_actor := coalesce(auth.uid(), new.created_by);
  if tg_op = 'INSERT' then
    insert into public.shared_vehicle_audit_log (
      vehicle_id, actor_user_id, operation, details
    ) values (
      new.id, v_actor, 'vehicle_created',
      pg_catalog.jsonb_build_object(
        'plate', new.plate,
        'make', new.make,
        'model', new.model,
        'owner_user_id', new.owner_user_id,
        'owner_organization_id', new.owner_organization_id
      )
    );
  elsif tg_op = 'UPDATE' and (
    old.plate is distinct from new.plate
    or old.make is distinct from new.make
    or old.model is distinct from new.model
    or old.display_name is distinct from new.display_name
    or old.note is distinct from new.note
    or old.status is distinct from new.status
  ) then
    insert into public.shared_vehicle_audit_log (
      vehicle_id, actor_user_id, operation, details
    ) values (
      new.id, v_actor, 'vehicle_updated',
      pg_catalog.jsonb_build_object(
        'old', pg_catalog.jsonb_build_object(
          'plate', old.plate, 'make', old.make, 'model', old.model,
          'display_name', old.display_name, 'note', old.note, 'status', old.status
        ),
        'new', pg_catalog.jsonb_build_object(
          'plate', new.plate, 'make', new.make, 'model', new.model,
          'display_name', new.display_name, 'note', new.note, 'status', new.status
        )
      )
    );
  end if;
  return new;
end;
$function$;
revoke all on function public.myshift_audit_shared_vehicle_change() from public, anon, authenticated;
drop trigger if exists myshift_audit_shared_vehicle_change on public.shared_vehicles;
create trigger myshift_audit_shared_vehicle_change
after insert or update on public.shared_vehicles
for each row execute function public.myshift_audit_shared_vehicle_change();

-- Kérelem létrehozása: a cél-tulajdonost a szerver olvassa ki, a kliens nem
-- adhat meg tetszőleges jóváhagyót vagy tulajdonost.
create or replace function public.myshift_request_shared_vehicle_access(
  p_vehicle_id uuid,
  p_request_scope text default 'user',
  p_requester_organization_id uuid default null,
  p_requested_role text default 'driver'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_vehicle public.shared_vehicles%rowtype;
  v_request_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Bejelentkezés szükséges.' using errcode = '42501';
  end if;
  if p_request_scope not in ('user','organization')
     or p_requested_role not in ('viewer','driver') then
    raise exception 'Érvénytelen hozzáférési kérelem.' using errcode = '22023';
  end if;
  if (p_request_scope = 'user' and p_requester_organization_id is not null)
     or (p_request_scope = 'organization' and p_requester_organization_id is null) then
    raise exception 'A kérelem célja és a szervezeti azonosító nem egyezik.' using errcode = '22023';
  end if;

  select * into v_vehicle
  from public.shared_vehicles
  where id = p_vehicle_id and status = 'active'
  for update;

  if not found then
    raise exception 'A közös jármű nem található vagy nem aktív.';
  end if;
  if v_vehicle.owner_user_id = auth.uid()
     or (v_vehicle.owner_organization_id is not null
         and p_requester_organization_id = v_vehicle.owner_organization_id) then
    raise exception 'A saját járműhöz nem szükséges hozzáférési kérelem.';
  end if;
  if p_request_scope = 'organization'
     and not public.myshift_is_org_manager(p_requester_organization_id) then
    raise exception 'Szervezeti hozzáférést csak a saját cég jogosult vezetője kérhet.'
      using errcode = '42501';
  end if;

  insert into public.shared_vehicle_requests (
    vehicle_id, requester_user_id, requester_organization_id,
    owner_user_id, owner_organization_id, requested_scope, requested_role
  ) values (
    v_vehicle.id, auth.uid(), p_requester_organization_id,
    v_vehicle.owner_user_id, v_vehicle.owner_organization_id,
    p_request_scope, p_requested_role
  )
  returning id into v_request_id;

  insert into public.shared_vehicle_audit_log (
    vehicle_id, request_id, actor_user_id, operation, details
  ) values (
    v_vehicle.id, v_request_id, auth.uid(), 'access_requested',
    pg_catalog.jsonb_build_object(
      'scope', p_request_scope,
      'requester_organization_id', p_requester_organization_id,
      'requested_role', p_requested_role
    )
  );

  return v_request_id;
end;
$function$;

revoke all on function public.myshift_request_shared_vehicle_access(uuid,text,uuid,text)
  from public, anon;
grant execute on function public.myshift_request_shared_vehicle_access(uuid,text,uuid,text)
  to authenticated;

-- A kérelmező vagy a kérelmező szervezet jogosult vezetője visszavonhatja
-- a még függő kérelmet; a döntés naplózott.
create or replace function public.myshift_cancel_shared_vehicle_request(
  p_request_id uuid,
  p_reason text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_request public.shared_vehicle_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Bejelentkezés szükséges.' using errcode = '42501';
  end if;

  select * into v_request
  from public.shared_vehicle_requests
  where id = p_request_id
  for update;

  if not found or v_request.status <> 'pending' then
    return false;
  end if;

  if v_request.requester_user_id is distinct from auth.uid()
     and (
       v_request.requester_organization_id is null
       or not public.myshift_is_org_manager(v_request.requester_organization_id)
     )
     and not public.myshift_is_platform_admin() then
    raise exception 'Csak a kérelmező vagy a kérelmező cég vezetője vonhatja vissza a kérelmet.'
      using errcode = '42501';
  end if;

  update public.shared_vehicle_requests
  set status = 'cancelled',
      decision_note = nullif(left(coalesce(p_reason,''),1000),''),
      decided_by = auth.uid(),
      decided_at = pg_catalog.now()
  where id = v_request.id;

  insert into public.shared_vehicle_audit_log (
    vehicle_id, request_id, actor_user_id, operation, details
  ) values (
    v_request.vehicle_id, v_request.id, auth.uid(), 'access_request_cancelled',
    pg_catalog.jsonb_build_object('reason', nullif(left(coalesce(p_reason,''),1000),''))
  );

  return true;
end;
$function$;
revoke all on function public.myshift_cancel_shared_vehicle_request(uuid,text)
  from public, anon;
grant execute on function public.myshift_cancel_shared_vehicle_request(uuid,text)
  to authenticated;

-- Jóváhagyás: magánjárműnél a tulajdonos, céges járműnél a céges vezető,
-- eltérő cégek közötti szervezeti megosztásnál a platform-főadmin dönt.
create or replace function public.myshift_review_shared_vehicle_request(
  p_request_id uuid,
  p_decision text,
  p_decision_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_request public.shared_vehicle_requests%rowtype;
  v_cross_company boolean;
begin
  if auth.uid() is null then
    raise exception 'Bejelentkezés szükséges.' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'Érvénytelen döntés.' using errcode = '22023';
  end if;

  select * into v_request
  from public.shared_vehicle_requests
  where id = p_request_id
  for update;

  if not found or v_request.status <> 'pending' then
    return false;
  end if;

  v_cross_company :=
    v_request.requested_scope = 'organization'
    and v_request.requester_organization_id is not null
    and v_request.owner_organization_id is not null
    and v_request.requester_organization_id <> v_request.owner_organization_id;

  if v_cross_company then
    if not public.myshift_is_platform_admin() then
      raise exception 'Különböző vállalatok közötti megosztást csak a platform-főadmin engedélyezhet.'
        using errcode = '42501';
    end if;
  elsif v_request.owner_user_id is not null then
    if v_request.owner_user_id <> auth.uid()
       and not public.myshift_is_platform_admin() then
      raise exception 'A jármű tulajdonosa vagy a platform-főadmin dönthet a kérelemről.'
        using errcode = '42501';
    end if;
  elsif v_request.owner_organization_id is not null then
    if not public.myshift_is_org_manager(v_request.owner_organization_id)
       and not public.myshift_is_platform_admin() then
      raise exception 'A járművet birtokló vállalat rendszergazdája vagy a platform-főadmin dönthet.'
        using errcode = '42501';
    end if;
  end if;

  if p_decision = 'approved' then
    if v_request.requester_user_id is null then
      raise exception 'A kérelmező fiókja már nem aktív, a hozzáférés nem adható meg.'
        using errcode = '23514';
    end if;
    insert into public.shared_vehicle_access (
      vehicle_id, user_id, organization_id, access_role, status, granted_by
    ) values (
      v_request.vehicle_id,
      case when v_request.requested_scope = 'user' then v_request.requester_user_id else null end,
      case when v_request.requested_scope = 'organization' then v_request.requester_organization_id else null end,
      v_request.requested_role, 'active', auth.uid()
    )
    on conflict do nothing;
  end if;

  update public.shared_vehicle_requests
  set status = p_decision,
      decision_note = nullif(left(coalesce(p_decision_note,''),1000),''),
      decided_by = auth.uid(),
      decided_at = pg_catalog.now()
  where id = v_request.id;

  insert into public.shared_vehicle_audit_log (
    vehicle_id, request_id, actor_user_id, operation, details
  ) values (
    v_request.vehicle_id, v_request.id, auth.uid(),
    case when p_decision = 'approved' then 'access_approved' else 'access_rejected' end,
    pg_catalog.jsonb_build_object(
      'scope', v_request.requested_scope,
      'requester_user_id', v_request.requester_user_id,
      'requester_organization_id', v_request.requester_organization_id,
      'decision_note', nullif(left(coalesce(p_decision_note,''),1000),'')
    )
  );

  return true;
end;
$function$;

revoke all on function public.myshift_review_shared_vehicle_request(uuid,text,text)
  from public, anon;
grant execute on function public.myshift_review_shared_vehicle_request(uuid,text,text)
  to authenticated;

-- Hozzáférés visszavonása: a jármű tulajdonosa, a jogosult céges vezető,
-- a hozzáférés céljának céges vezetője vagy a platform-főadmin kezdeményezheti.
create or replace function public.myshift_revoke_shared_vehicle_access(
  p_access_id uuid,
  p_reason text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_access public.shared_vehicle_access%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Bejelentkezés szükséges.' using errcode = '42501';
  end if;

  select * into v_access
  from public.shared_vehicle_access
  where id = p_access_id
  for update;

  if not found or v_access.status <> 'active' then
    return false;
  end if;

  if not public.myshift_can_manage_shared_vehicle(v_access.vehicle_id)
     and v_access.user_id is distinct from auth.uid()
     and not (
       v_access.organization_id is not null
       and public.myshift_is_org_manager(v_access.organization_id)
     ) then
    raise exception 'Nincs jogosultságod ennek a jármű-hozzáférésnek a visszavonásához.'
      using errcode = '42501';
  end if;

  update public.shared_vehicle_access
  set status = 'revoked',
      revoked_at = pg_catalog.now()
  where id = v_access.id;

  insert into public.shared_vehicle_audit_log (
    vehicle_id, actor_user_id, operation, details
  ) values (
    v_access.vehicle_id, auth.uid(), 'access_revoked',
    pg_catalog.jsonb_build_object(
      'access_id', v_access.id,
      'user_id', v_access.user_id,
      'organization_id', v_access.organization_id,
      'reason', nullif(left(coalesce(p_reason,''),1000),'')
    )
  );

  return true;
end;
$function$;

revoke all on function public.myshift_revoke_shared_vehicle_access(uuid,text)
  from public, anon;
grant execute on function public.myshift_revoke_shared_vehicle_access(uuid,text)
  to authenticated;

-- Közös kilométeróra: tranzakciós zárolás + monoton érték + idempotenciakulcs.
-- A kliens nem írhat közvetlenül az eseménytáblába vagy az aktuális óraállásba.
create or replace function public.myshift_record_shared_vehicle_odometer(
  p_vehicle_id uuid,
  p_odometer_km numeric,
  p_idempotency_key uuid,
  p_source text default 'manual',
  p_note text default null
)
returns table (
  event_id uuid,
  current_odometer_km numeric,
  duplicate boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_vehicle public.shared_vehicles%rowtype;
  v_existing public.shared_vehicle_odometer_events%rowtype;
  v_event_id uuid;
  v_odometer_km numeric(12,1);
begin
  if auth.uid() is null then
    raise exception 'Bejelentkezés szükséges.' using errcode = '42501';
  end if;
  if p_odometer_km is null or p_odometer_km < 0
     or p_idempotency_key is null
     or p_source not in ('manual','drive_sync','import') then
    raise exception 'Érvénytelen kilométeróra-adat.' using errcode = '22023';
  end if;
  if p_source = 'import' and not public.myshift_is_platform_admin() then
    raise exception 'Importált óraállást csak a platform-főadmin rögzíthet.'
      using errcode = '42501';
  end if;
  v_odometer_km := round(p_odometer_km, 1);
  if not public.myshift_can_write_shared_vehicle(p_vehicle_id) then
    raise exception 'Nincs írási jogosultságod ehhez a közös járműhöz.'
      using errcode = '42501';
  end if;

  select * into v_vehicle
  from public.shared_vehicles
  where id = p_vehicle_id and status = 'active'
  for update;

  if not found then
    raise exception 'A közös jármű nem található vagy nem aktív.';
  end if;

  select * into v_existing
  from public.shared_vehicle_odometer_events
  where vehicle_id = p_vehicle_id
    and idempotency_key = p_idempotency_key;

  if found then
    return query select v_existing.id, v_vehicle.current_odometer_km, true;
    return;
  end if;

  if v_odometer_km < v_vehicle.current_odometer_km then
    raise exception 'Az új kilométeróra-állás nem lehet kisebb a jelenlegi közös értéknél (% km).',
      v_vehicle.current_odometer_km
      using errcode = '23514';
  end if;

  insert into public.shared_vehicle_odometer_events (
    vehicle_id, idempotency_key, odometer_km, previous_odometer_km,
    source, note, recorded_by
  ) values (
    p_vehicle_id, p_idempotency_key, v_odometer_km,
    v_vehicle.current_odometer_km, p_source,
    nullif(left(coalesce(p_note,''),1000),''), auth.uid()
  )
  returning id into v_event_id;

  update public.shared_vehicles
  set current_odometer_km = v_odometer_km,
      updated_at = pg_catalog.now()
  where id = p_vehicle_id;

  insert into public.shared_vehicle_audit_log (
    vehicle_id, actor_user_id, operation, details
  ) values (
    p_vehicle_id, auth.uid(), 'odometer_recorded',
    pg_catalog.jsonb_build_object(
      'event_id', v_event_id,
      'previous_odometer_km', v_vehicle.current_odometer_km,
      'odometer_km', v_odometer_km,
      'source', p_source
    )
  );

  return query select v_event_id, v_odometer_km, false;
end;
$function$;

revoke all on function public.myshift_record_shared_vehicle_odometer(uuid,numeric,uuid,text,text)
  from public, anon;
grant execute on function public.myshift_record_shared_vehicle_odometer(uuid,numeric,uuid,text,text)
  to authenticated;

comment on table public.shared_vehicles is
  'Közös MYSHIFT járműrekord. A rendszám nem egyedi kulcs; személyes és céges régi járműtábláktól elkülönül.';
comment on table public.shared_vehicle_access is
  'Közös járműhöz engedélyezett felhasználói vagy szervezeti hozzáférések.';
comment on table public.shared_vehicle_requests is
  'Közös jármű megosztására és hozzáférésére irányuló jóváhagyási kérelmek.';
comment on table public.shared_vehicle_odometer_events is
  'Közös jármű monoton, idempotens kilométeróra-eseményei.';
comment on table public.shared_vehicle_audit_log is
  'Közös jármű engedélyezési, hozzáférési és óraállás-módosítási auditnapló.';
