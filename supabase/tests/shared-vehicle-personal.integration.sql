-- SAJÁT GARAGE shared-vehicle registration and exact plate lookup integration checks.
begin;
set local role authenticated;

do $$
declare
  v_owner uuid := '11111111-1111-4111-8111-111111111111';
  v_driver uuid := '22222222-2222-4222-8222-222222222222';
  v_vehicle_one uuid;
  v_vehicle_two uuid;
  v_repeat uuid;
  v_count integer;
  v_request uuid;
  v_request_repeat uuid;
  v_access uuid;
  v_event uuid;
  v_current numeric;
  v_duplicate boolean;
begin
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  v_vehicle_one := public.myshift_register_personal_shared_vehicle(
    'local-garage-vehicle-001','ZX-999','Toyota','Corolla','Saját autó',null,87500
  );
  v_repeat := public.myshift_register_personal_shared_vehicle(
    'local-garage-vehicle-001','ZX 999','Toyota','Corolla','Saját autó frissítve',null,99000
  );
  if v_repeat <> v_vehicle_one then
    raise exception 'Az idempotens megosztás ismétléskor új járművet hozott létre.';
  end if;
  if (select current_odometer_km from public.shared_vehicles where id=v_vehicle_one) <> 87500 then
    raise exception 'A regisztráció egy régebbi helyi kilométeróra-állással felülírta a közös értéket.';
  end if;
  if not exists(
    select 1 from public.shared_vehicle_odometer_events
    where vehicle_id=v_vehicle_one and odometer_km=87500 and previous_odometer_km=0
  ) then
    raise exception 'A SAJÁT GARAGE kezdeti kilométeróra-állása nem került eseményként rögzítésre.';
  end if;

  -- Azonos rendszámú második jármű külön rekord marad.
  v_vehicle_two := public.myshift_register_personal_shared_vehicle(
    'local-garage-vehicle-002','ZX999','Ford','Focus','Másik autó',null,42000
  );
  if v_vehicle_two = v_vehicle_one then
    raise exception 'Az azonos rendszámú külön járművek automatikusan összeolvadtak.';
  end if;

  -- A SAJÁT rendszámkereső személyes járművekre korlátozott; céges autót a CÉGES felület kezel.
  perform set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
  insert into public.shared_vehicles(
    plate,make,model,owner_user_id,owner_organization_id,current_odometer_km,created_by
  ) values (
    'ZX999','Company','Van',null,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',12000,
    '44444444-4444-4444-8444-444444444444'
  );

  perform set_config('request.jwt.claim.sub',v_driver::text,true);
  select count(*) into v_count
  from public.myshift_find_shared_vehicles_by_plate('zx 999');
  if v_count <> 2 then
    raise exception 'A pontos rendszámkeresés nem adta vissza mindkét külön rekordot: %',v_count;
  end if;

  select count(*) into v_count
  from public.myshift_find_shared_vehicles_by_plate('ZX%');
  if v_count <> 0 then
    raise exception 'A rendszámkeresés wildcardként kezelte a százalékjelet.';
  end if;

  v_request := public.myshift_request_shared_vehicle_access(v_vehicle_one,'user',null,'driver');
  v_request_repeat := public.myshift_request_shared_vehicle_access(v_vehicle_one,'user',null,'driver');
  if v_request_repeat <> v_request then
    raise exception 'Az ismételt függő kérelem duplikált rekordot hozott létre.';
  end if;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  if not public.myshift_review_shared_vehicle_request(v_request,'approved','SAJÁT GARAGE teszt jóváhagyás') then
    raise exception 'A tulajdonosi jóváhagyás nem működik a keresésből indított kérelemnél.';
  end if;
  perform set_config('request.jwt.claim.sub',v_driver::text,true);
  select count(*) into v_count
  from public.myshift_find_shared_vehicles_by_plate('ZX999');
  if v_count <> 1 then
    raise exception 'A kereső nem szűrte ki a már aktív hozzáféréssel rendelkező járművet.';
  end if;

  select event_id,current_odometer_km,duplicate
    into v_event,v_current,v_duplicate
  from public.myshift_add_shared_vehicle_trip_distance(
    v_vehicle_one,100,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','vezetői út'
  );
  if v_current <> 87600 or v_duplicate then
    raise exception 'Az első felhasználói kilométer-növekmény nem atomikusan frissült.';
  end if;
  select event_id,current_odometer_km,duplicate
    into v_event,v_current,v_duplicate
  from public.myshift_add_shared_vehicle_trip_distance(
    v_vehicle_one,100,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','vezetői út ismétlése'
  );
  if v_current <> 87600 or not v_duplicate then
    raise exception 'Az azonos idempotenciakulcsú út kétszer növelte a kilométerórát.';
  end if;

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  select event_id,current_odometer_km,duplicate
    into v_event,v_current,v_duplicate
  from public.myshift_add_shared_vehicle_trip_distance(
    v_vehicle_one,200,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','tulajdonosi út'
  );
  if v_current <> 87800 or v_duplicate then
    raise exception 'A második felhasználó útja nem adódott hozzá az előző növekményhez.';
  end if;
  if (select current_odometer_km from public.shared_vehicles where id=v_vehicle_one) <> 87800 then
    raise exception 'A közös kilométeróra nem tartalmazza mindkét felhasználó útját.';
  end if;

  -- A tulajdonos kézi óraállás-módosítása csak felfelé szinkronizálható.
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  select current_odometer_km into v_current
  from public.myshift_sync_personal_shared_vehicle_odometer('local-garage-vehicle-001',90000);
  if v_current <> 90000 then
    raise exception 'A tulajdonos kézi óraállás-módosítása nem szinkronizálódott.';
  end if;
  select current_odometer_km into v_current
  from public.myshift_sync_personal_shared_vehicle_odometer('local-garage-vehicle-001',88000);
  if v_current <> 90000 then
    raise exception 'A régebbi helyi óraállás visszaállította a közös kilométerórát.';
  end if;

  -- Ugyanazzal az út-idempotenciakulccsal eltérő növekmény nem fogadható el.
  perform set_config('request.jwt.claim.sub',v_driver::text,true);
  begin
    perform public.myshift_add_shared_vehicle_trip_distance(
      v_vehicle_one,101,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','eltérő tartalmú ismétlés'
    );
    raise exception 'Az eltérő kilométer-növekményt az idempotenciakulcs ellenére elfogadta.';
  exception when invalid_parameter_value then
    null;
  end;

  perform set_config('request.jwt.claim.sub',v_driver::text,true);
  begin
    perform public.myshift_request_shared_vehicle_access(v_vehicle_one,'user',null,'driver');
    raise exception 'Már aktív hozzáférés mellett új kérelmet engedélyezett a rendszer.';
  exception when unique_violation then
    null;
  end;

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  select id into v_access from public.shared_vehicle_access
  where vehicle_id=v_vehicle_one and user_id=v_driver and status='active';
  if not public.myshift_revoke_shared_vehicle_access(v_access,'teszt visszavonás') then
    raise exception 'A megosztott járműhozzáférés visszavonása sikertelen.';
  end if;
  if not exists(select 1 from public.shared_vehicle_requests where id=v_request and status='cancelled') then
    raise exception 'A visszavont hozzáférés kérelme nem vált cancelled állapotúvá.';
  end if;

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  select count(*) into v_count
  from public.myshift_find_shared_vehicles_by_plate('ZX999');
  if v_count <> 0 then
    raise exception 'A keresés a saját tulajdonosnak is visszaadta a saját járművét.';
  end if;

  if has_function_privilege('anon','public.myshift_find_shared_vehicles_by_plate(text)','EXECUTE') then
    raise exception 'Az anon szerepkör jogosulatlanul meghívhatja a rendszámkeresőt.';
  end if;
  if position('owner_user_id' in pg_get_function_result('public.myshift_find_shared_vehicles_by_plate(text)'::regprocedure)) > 0 then
    raise exception 'A kereső RPC visszatérési típusa tulajdonosi UUID-t fed fel.';
  end if;
end
$$;

rollback;
