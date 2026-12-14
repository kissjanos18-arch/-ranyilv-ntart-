-- MYSHIFT 213 – SAJÁT GARAGE közös járműkapcsolat és rendszámkereső
-- Additív bővítés: a régi személyes GARAGE-adatokhoz nem nyúl.
-- Éles Supabase-re csak külön jóváhagyott migrációval telepíthető.

alter table public.shared_vehicles
  add column if not exists source_local_vehicle_id text;

create unique index if not exists shared_vehicles_owner_local_source_uidx
  on public.shared_vehicles(owner_user_id, source_local_vehicle_id)
  where owner_user_id is not null and source_local_vehicle_id is not null;

-- Saját GARAGE-jármű explicit megosztásának regisztrálása.
-- A forrásazonosító idempotenssé teszi az ismételt kattintást / hálózati retry-t.
create or replace function public.myshift_register_personal_shared_vehicle(
  p_source_local_vehicle_id text,
  p_plate text,
  p_make text,
  p_model text default null,
  p_display_name text default null,
  p_note text default null,
  p_current_odometer_km numeric default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_vehicle_id uuid;
  v_existing_vehicle_id uuid;
  v_previous_odometer numeric(12,1) := 0;
  v_odometer numeric(12,1);
  v_idempotency_key uuid;
  v_inserted integer := 0;
  v_plate text;
  v_make text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Bejelentkezés szükséges.' using errcode = '42501';
  end if;

  v_plate := upper(btrim(coalesce(p_plate,'')));
  v_make := btrim(coalesce(p_make,''));
  if length(coalesce(p_source_local_vehicle_id,'')) not between 1 and 120
     or length(v_plate) not between 2 and 20
     or length(regexp_replace(v_plate,'[^A-Z0-9]','','g')) not between 2 and 20
     or length(v_make) not between 1 and 60
     or p_current_odometer_km is null
     or p_current_odometer_km < 0 then
    raise exception 'A közös jármű adatai hiányosak vagy érvénytelenek.' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text||':'||p_source_local_vehicle_id,0)
  );

  select id,current_odometer_km
    into v_existing_vehicle_id,v_previous_odometer
  from public.shared_vehicles
  where owner_user_id=v_user_id
    and source_local_vehicle_id=p_source_local_vehicle_id
  for update;

  v_odometer := round(p_current_odometer_km,1);
  insert into public.shared_vehicles(
    plate, make, model, display_name, note, owner_user_id,
    owner_organization_id, current_odometer_km, created_by, source_local_vehicle_id
  ) values (
    v_plate, v_make, nullif(left(btrim(coalesce(p_model,'')),80),''),
    nullif(left(btrim(coalesce(p_display_name,'')),120),''),
    nullif(left(coalesce(p_note,''),1000),''),
    v_user_id, null, v_odometer, v_user_id,
    p_source_local_vehicle_id
  )
  on conflict (owner_user_id, source_local_vehicle_id)
    where owner_user_id is not null and source_local_vehicle_id is not null
  do update set
    plate = excluded.plate,
    make = excluded.make,
    model = excluded.model,
    display_name = excluded.display_name,
    note = excluded.note,
    status = 'active',
    updated_at = pg_catalog.now()
  returning id into v_vehicle_id;

  if v_existing_vehicle_id is null and v_odometer > 0 then
    v_idempotency_key := md5(v_user_id::text||':'||p_source_local_vehicle_id||':'||v_odometer::text)::uuid;
    insert into public.shared_vehicle_odometer_events(
      vehicle_id,idempotency_key,odometer_km,previous_odometer_km,
      source,note,recorded_by
    ) values (
      v_vehicle_id,v_idempotency_key,v_odometer,coalesce(v_previous_odometer,0),
      'manual','Óraállás átvétele a SAJÁT GARAGE megosztásakor.',v_user_id
    )
    on conflict (vehicle_id,idempotency_key) do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted > 0 then
      insert into public.shared_vehicle_audit_log(
        vehicle_id,actor_user_id,operation,details
      ) values (
        v_vehicle_id,v_user_id,'odometer_seeded_from_personal_garage',
        pg_catalog.jsonb_build_object(
          'previous_odometer_km',coalesce(v_previous_odometer,0),
          'odometer_km',v_odometer,
          'source_local_vehicle_id',p_source_local_vehicle_id
        )
      );
    end if;
  end if;

  return v_vehicle_id;
end;
$function$;

revoke all on function public.myshift_register_personal_shared_vehicle(text,text,text,text,text,text,numeric)
  from public, anon;
grant execute on function public.myshift_register_personal_shared_vehicle(text,text,text,text,text,text,numeric)
  to authenticated;

-- Pontos, normalizált rendszámkeresés. Nincs wildcard és nincs automatikus összevonás.
-- Csak minimális járműadatot ad vissza; tulajdonosi UUID-t nem fed fel.
create or replace function public.myshift_find_shared_vehicles_by_plate(p_plate text)
returns table (
  vehicle_id uuid,
  plate text,
  make text,
  model text,
  display_name text,
  current_odometer_km numeric,
  owner_type text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_normalized_plate text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Bejelentkezés szükséges.' using errcode = '42501';
  end if;

  v_normalized_plate := regexp_replace(upper(btrim(coalesce(p_plate,''))), '[^A-Z0-9]', '', 'g');
  if length(v_normalized_plate) not between 2 and 20 then
    raise exception 'Adj meg legalább 2 érvényes rendszámkaraktert.' using errcode = '22023';
  end if;

  return query
  select v.id, v.plate, v.make, v.model, v.display_name,
         v.current_odometer_km,
         case when v.owner_user_id is not null then 'Személyes' else 'Céges' end
  from public.shared_vehicles v
  where v.normalized_plate = v_normalized_plate
    and v.status = 'active'
    and v.owner_user_id is not null
    and v.owner_user_id is distinct from v_user_id
    and not (
      v.owner_organization_id is not null
      and public.myshift_is_org_manager(v.owner_organization_id)
    )
    and not exists (
      select 1
      from public.shared_vehicle_access a
      where a.vehicle_id=v.id and a.status='active'
        and (
          a.user_id=v_user_id
          or (
            a.organization_id is not null
            and exists (
              select 1 from public.organization_members m
              where m.organization_id=a.organization_id
                and m.user_id=v_user_id and m.status='active'
            )
          )
        )
    )
  order by v.created_at asc
  limit 10;
end;
$function$;

revoke all on function public.myshift_find_shared_vehicles_by_plate(text)
  from public, anon;
grant execute on function public.myshift_find_shared_vehicles_by_plate(text)
  to authenticated;

comment on column public.shared_vehicles.source_local_vehicle_id is
  'SAJÁT GARAGE helyi járműazonosítója; kizárólag a tulajdonos idempotens megosztási kapcsolatának fenntartására.';


-- A visszavonás az érintett felhasználó kérelemlistáján is jelenjen meg,
-- így a hozzáférés megszűnéséről a SAJÁT MYSHIFT értesítést tud készíteni.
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
  set status='revoked',revoked_at=pg_catalog.now()
  where id=v_access.id;

  if v_access.user_id is not null then
    update public.shared_vehicle_requests
    set status='cancelled',
        decision_note=nullif(left(coalesce(p_reason,'A járműhozzáférés visszavonásra került.'),1000),''),
        decided_by=auth.uid(),
        decided_at=pg_catalog.now()
    where vehicle_id=v_access.vehicle_id
      and requester_user_id=v_access.user_id
      and requested_scope='user'
      and status='approved';
  end if;

  insert into public.shared_vehicle_audit_log(
    vehicle_id,actor_user_id,operation,details
  ) values (
    v_access.vehicle_id,auth.uid(),'access_revoked',
    pg_catalog.jsonb_build_object(
      'access_id',v_access.id,
      'user_id',v_access.user_id,
      'organization_id',v_access.organization_id,
      'reason',nullif(left(coalesce(p_reason,''),1000),'')
    )
  );
  return true;
end;
$function$;

revoke all on function public.myshift_revoke_shared_vehicle_access(uuid,text)
  from public, anon;
grant execute on function public.myshift_revoke_shared_vehicle_access(uuid,text)
  to authenticated;


-- A már aktív hozzáférés nem kérhető újra; az ismételt függő kérelem idempotens.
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
  if p_request_scope is null or p_requested_role is null
     or p_request_scope not in ('user','organization')
     or p_requested_role not in ('viewer','driver') then
    raise exception 'Érvénytelen hozzáférési kérelem.' using errcode = '22023';
  end if;
  if (p_request_scope='user' and p_requester_organization_id is not null)
     or (p_request_scope='organization' and p_requester_organization_id is null) then
    raise exception 'A kérelem célja és a szervezeti azonosító nem egyezik.' using errcode = '22023';
  end if;

  select * into v_vehicle
  from public.shared_vehicles
  where id=p_vehicle_id and status='active'
  for update;
  if not found then
    raise exception 'A közös jármű nem található vagy nem aktív.';
  end if;
  if v_vehicle.owner_user_id=auth.uid()
     or (v_vehicle.owner_organization_id is not null
         and p_requester_organization_id=v_vehicle.owner_organization_id)
     or (v_vehicle.owner_organization_id is not null
         and public.myshift_is_org_manager(v_vehicle.owner_organization_id)) then
    raise exception 'A saját járműhöz nem szükséges hozzáférési kérelem.';
  end if;
  if p_request_scope='organization'
     and not public.myshift_is_org_manager(p_requester_organization_id) then
    raise exception 'Szervezeti hozzáférést csak a saját cég jogosult vezetője kérhet.'
      using errcode='42501';
  end if;

  if p_request_scope='user' and exists(
    select 1 from public.shared_vehicle_access a
    where a.vehicle_id=v_vehicle.id and a.status='active'
      and (
        a.user_id=auth.uid()
        or (
          a.organization_id is not null
          and exists (
            select 1 from public.organization_members m
            where m.organization_id=a.organization_id
              and m.user_id=auth.uid() and m.status='active'
          )
        )
      )
  ) then
    raise exception 'Ehhez a járműhöz már van aktív hozzáférésed.' using errcode='23505';
  elsif p_request_scope='organization' and exists(
    select 1 from public.shared_vehicle_access a
    where a.vehicle_id=v_vehicle.id
      and a.organization_id=p_requester_organization_id and a.status='active'
  ) then
    raise exception 'A szervezetnek már van aktív hozzáférése ehhez a járműhöz.' using errcode='23505';
  end if;

  if p_request_scope='user' then
    select id into v_request_id
    from public.shared_vehicle_requests
    where vehicle_id=v_vehicle.id and requester_user_id=auth.uid()
      and requested_scope='user' and status='pending'
    for update;
  else
    select id into v_request_id
    from public.shared_vehicle_requests
    where vehicle_id=v_vehicle.id
      and requester_organization_id=p_requester_organization_id
      and requested_scope='organization' and status='pending'
    for update;
  end if;
  if v_request_id is not null then
    return v_request_id;
  end if;

  insert into public.shared_vehicle_requests(
    vehicle_id,requester_user_id,requester_organization_id,
    owner_user_id,owner_organization_id,requested_scope,requested_role
  ) values (
    v_vehicle.id,auth.uid(),p_requester_organization_id,
    v_vehicle.owner_user_id,v_vehicle.owner_organization_id,
    p_request_scope,p_requested_role
  )
  returning id into v_request_id;

  insert into public.shared_vehicle_audit_log(
    vehicle_id,request_id,actor_user_id,operation,details
  ) values (
    v_vehicle.id,v_request_id,auth.uid(),'access_requested',
    pg_catalog.jsonb_build_object(
      'scope',p_request_scope,
      'requester_organization_id',p_requester_organization_id,
      'requested_role',p_requested_role
    )
  );
  return v_request_id;
end;
$function$;

revoke all on function public.myshift_request_shared_vehicle_access(uuid,text,uuid,text)
  from public, anon;
grant execute on function public.myshift_request_shared_vehicle_access(uuid,text,uuid,text)
  to authenticated;


-- Atomikus kilométer-növelés: több felhasználó egyidejű útjai sem írhatják felül egymást.
create or replace function public.myshift_add_shared_vehicle_trip_distance(
  p_vehicle_id uuid,
  p_distance_km numeric,
  p_idempotency_key uuid,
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
  v_next_odometer numeric(12,1);
begin
  if auth.uid() is null then
    raise exception 'Bejelentkezés szükséges.' using errcode = '42501';
  end if;
  if p_vehicle_id is null
     or p_distance_km is null
     or p_distance_km <= 0
     or p_distance_km > 1000000
     or p_idempotency_key is null then
    raise exception 'Érvénytelen közös kilométeróra-növekmény.' using errcode = '22023';
  end if;

  select * into v_vehicle
  from public.shared_vehicles
  where id=p_vehicle_id and status='active'
  for update;
  if not found then
    raise exception 'A közös jármű nem található vagy nem aktív.';
  end if;
  if not public.myshift_can_write_shared_vehicle(p_vehicle_id) then
    raise exception 'Nincs írási jogosultságod ehhez a közös járműhöz.'
      using errcode = '42501';
  end if;

  select * into v_existing
  from public.shared_vehicle_odometer_events
  where vehicle_id=p_vehicle_id and idempotency_key=p_idempotency_key;
  if found then
    return query select v_existing.id,v_vehicle.current_odometer_km,true;
    return;
  end if;

  v_next_odometer := round(v_vehicle.current_odometer_km+p_distance_km,1);
  insert into public.shared_vehicle_odometer_events(
    vehicle_id,idempotency_key,odometer_km,previous_odometer_km,
    source,note,recorded_by
  ) values (
    p_vehicle_id,p_idempotency_key,v_next_odometer,v_vehicle.current_odometer_km,
    'drive_sync',nullif(left(coalesce(p_note,''),1000),''),auth.uid()
  )
  returning id into v_event_id;

  update public.shared_vehicles
  set current_odometer_km=v_next_odometer,
      updated_at=pg_catalog.now()
  where id=p_vehicle_id;

  insert into public.shared_vehicle_audit_log(
    vehicle_id,actor_user_id,operation,details
  ) values (
    p_vehicle_id,auth.uid(),'odometer_trip_incremented',
    pg_catalog.jsonb_build_object(
      'event_id',v_event_id,
      'distance_km',round(p_distance_km,1),
      'previous_odometer_km',v_vehicle.current_odometer_km,
      'current_odometer_km',v_next_odometer
    )
  );

  return query select v_event_id,v_next_odometer,false;
end;
$function$;

revoke all on function public.myshift_add_shared_vehicle_trip_distance(uuid,numeric,uuid,text)
  from public, anon;
grant execute on function public.myshift_add_shared_vehicle_trip_distance(uuid,numeric,uuid,text)
  to authenticated;
