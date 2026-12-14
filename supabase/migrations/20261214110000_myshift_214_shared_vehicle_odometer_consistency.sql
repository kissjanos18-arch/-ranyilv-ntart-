-- MYSHIFT 214 – SAJÁT GARAGE kilométeróra-szinkron és szigorú idempotencia
-- Additív javítás a 212/213 migrációkra; éles telepítés csak külön jóváhagyással.

create or replace function public.myshift_sync_personal_shared_vehicle_odometer(
  p_source_local_vehicle_id text,
  p_current_odometer_km numeric
)
returns table(current_odometer_km numeric, updated boolean)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_vehicle public.shared_vehicles%rowtype;
  v_target numeric(12,1);
  v_event_key uuid;
  v_event_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Bejelentkezés szükséges.' using errcode = '42501';
  end if;
  if p_source_local_vehicle_id is null
     or length(p_source_local_vehicle_id) not between 1 and 120
     or p_current_odometer_km is null
     or p_current_odometer_km < 0 then
    raise exception 'Érvénytelen személyes GARAGE kilométeróra-adat.' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text||':'||p_source_local_vehicle_id,0)
  );
  select * into v_vehicle
  from public.shared_vehicles
  where owner_user_id=v_user_id
    and source_local_vehicle_id=p_source_local_vehicle_id
    and status='active'
  for update;

  if not found then
    raise exception 'A saját megosztott jármű nem található vagy nem aktív.' using errcode = '42501';
  end if;

  v_target := round(p_current_odometer_km,1);
  if v_target <= v_vehicle.current_odometer_km then
    return query select v_vehicle.current_odometer_km,false;
    return;
  end if;

  v_event_key := md5(
    v_user_id::text||':'||p_source_local_vehicle_id||':manual-odometer:'||v_target::text
  )::uuid;

  insert into public.shared_vehicle_odometer_events(
    vehicle_id,idempotency_key,odometer_km,previous_odometer_km,
    source,note,recorded_by
  ) values (
    v_vehicle.id,v_event_key,v_target,v_vehicle.current_odometer_km,
    'manual','Óraállás szinkronizálása a tulajdonos SAJÁT GARAGE-adatából.',v_user_id
  )
  on conflict (vehicle_id,idempotency_key) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    raise exception 'A kilométeróra-szinkron idempotenciakulcsa ütközött.' using errcode = '22023';
  end if;

  update public.shared_vehicles
  set current_odometer_km=v_target,updated_at=pg_catalog.now()
  where id=v_vehicle.id;

  insert into public.shared_vehicle_audit_log(
    vehicle_id,actor_user_id,operation,details
  ) values (
    v_vehicle.id,v_user_id,'personal_odometer_synchronized',
    pg_catalog.jsonb_build_object(
      'previous_odometer_km',v_vehicle.current_odometer_km,
      'current_odometer_km',v_target,
      'source_local_vehicle_id',p_source_local_vehicle_id
    )
  );

  return query select v_target,true;
end;
$function$;

revoke all on function public.myshift_sync_personal_shared_vehicle_odometer(text,numeric)
  from public,anon;
grant execute on function public.myshift_sync_personal_shared_vehicle_odometer(text,numeric)
  to authenticated;

-- Azonos kulcs csak azonos felhasználótól és azonos kilométer-növekménnyel
-- fogadható el; eltérő payload esetén explicit hibát adunk.
create or replace function public.myshift_add_shared_vehicle_trip_distance(
  p_vehicle_id uuid,
  p_distance_km numeric,
  p_idempotency_key uuid,
  p_note text default null
)
returns table(event_id uuid,current_odometer_km numeric,duplicate boolean)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_vehicle public.shared_vehicles%rowtype;
  v_existing public.shared_vehicle_odometer_events%rowtype;
  v_event_id uuid;
  v_next_odometer numeric(12,1);
  v_distance numeric(12,1);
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

  v_distance := round(p_distance_km,1);
  select * into v_existing
  from public.shared_vehicle_odometer_events
  where vehicle_id=p_vehicle_id and idempotency_key=p_idempotency_key;

  if found then
    if v_existing.recorded_by is distinct from auth.uid()
       or v_existing.source <> 'drive_sync'
       or round(v_existing.odometer_km-v_existing.previous_odometer_km,1) <> v_distance then
      raise exception 'Az idempotenciakulcsot már eltérő kilométer-növekménnyel használták.'
        using errcode = '22023';
    end if;
    return query select v_existing.id,v_vehicle.current_odometer_km,true;
    return;
  end if;

  v_next_odometer := round(v_vehicle.current_odometer_km+v_distance,1);
  insert into public.shared_vehicle_odometer_events(
    vehicle_id,idempotency_key,odometer_km,previous_odometer_km,
    source,note,recorded_by
  ) values (
    p_vehicle_id,p_idempotency_key,v_next_odometer,v_vehicle.current_odometer_km,
    'drive_sync',nullif(left(coalesce(p_note,''),1000),''),auth.uid()
  )
  returning id into v_event_id;

  update public.shared_vehicles
  set current_odometer_km=v_next_odometer,updated_at=pg_catalog.now()
  where id=p_vehicle_id;

  insert into public.shared_vehicle_audit_log(
    vehicle_id,actor_user_id,operation,details
  ) values (
    p_vehicle_id,auth.uid(),'odometer_trip_incremented',
    pg_catalog.jsonb_build_object(
      'event_id',v_event_id,
      'distance_km',v_distance,
      'previous_odometer_km',v_vehicle.current_odometer_km,
      'current_odometer_km',v_next_odometer
    )
  );
  return query select v_event_id,v_next_odometer,false;
end;
$function$;

revoke all on function public.myshift_add_shared_vehicle_trip_distance(uuid,numeric,uuid,text)
  from public,anon;
grant execute on function public.myshift_add_shared_vehicle_trip_distance(uuid,numeric,uuid,text)
  to authenticated;
