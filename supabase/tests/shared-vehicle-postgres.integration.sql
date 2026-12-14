-- End-to-end RLS/RPC checks under the authenticated role.
begin;
set local role authenticated;

do $$
declare
  v_owner uuid := '11111111-1111-4111-8111-111111111111';
  v_driver uuid := '22222222-2222-4222-8222-222222222222';
  v_platform_admin uuid := '33333333-3333-4333-8333-333333333333';
  v_company_a uuid := '44444444-4444-4444-8444-444444444444';
  v_company_b uuid := '55555555-5555-4555-8555-555555555555';
  v_personal_vehicle uuid;
  v_company_vehicle uuid;
  v_user_request uuid;
  v_org_request uuid;
  v_event uuid;
  v_current numeric;
  v_duplicate boolean;
begin
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if auth.uid() is distinct from v_owner then
    raise exception 'A PostgreSQL teszt auth.uid() beállítása hibás: %', auth.uid();
  end if;
  insert into public.shared_vehicles(plate,make,model,owner_user_id,created_by)
  values ('ABC-123','Teszt','Személyautó',v_owner,v_owner)
  returning id into v_personal_vehicle;

  if not exists (
    select 1 from public.shared_vehicles
    where id = v_personal_vehicle and normalized_plate = 'ABC123'
  ) then
    raise exception 'A rendszám normalizálása hibás.';
  end if;

  perform set_config('request.jwt.claim.sub', v_driver::text, true);
  v_user_request := public.myshift_request_shared_vehicle_access(v_personal_vehicle,'user',null,'driver');

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if not public.myshift_review_shared_vehicle_request(v_user_request,'approved','teszt jóváhagyás') then
    raise exception 'A tulajdonosi jóváhagyás nem történt meg.';
  end if;

  perform set_config('request.jwt.claim.sub', v_driver::text, true);
  if not exists (select 1 from public.shared_vehicles where id = v_personal_vehicle) then
    raise exception 'A jóváhagyott felhasználó nem látja a közös járművet.';
  end if;

  select r.event_id, r.current_odometer_km, r.duplicate
    into v_event, v_current, v_duplicate
  from public.myshift_record_shared_vehicle_odometer(
    v_personal_vehicle,145200.66,
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','manual','első rögzítés'
  ) r;
  if v_current <> 145200.7 or v_duplicate then
    raise exception 'A kilométeróra kerekítése vagy első mentése hibás.';
  end if;

  select r.event_id, r.current_odometer_km, r.duplicate
    into v_event, v_current, v_duplicate
  from public.myshift_record_shared_vehicle_odometer(
    v_personal_vehicle,145999,
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','manual','ismételt kérés'
  ) r;
  if not v_duplicate or v_current <> 145200.7 then
    raise exception 'Az idempotens ismétlés duplikált eseményt hozott létre vagy felülírta az óraállást.';
  end if;

  begin
    perform * from public.myshift_record_shared_vehicle_odometer(
      v_personal_vehicle,145000,
      'ffffffff-ffff-4fff-8fff-ffffffffffff','manual','szándékosan csökkenő érték'
    );
    raise exception 'A csökkenő óraállás tévesen elfogadásra került.';
  exception when check_violation then
    null;
  end;

  begin
    insert into public.shared_vehicle_access(vehicle_id,user_id,access_role,granted_by)
    values (v_personal_vehicle,v_driver,'driver',v_driver);
    raise exception 'A közvetlen hozzáférés-beszúrás tévesen engedélyezett.';
  exception when insufficient_privilege then
    null;
  end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if not public.myshift_revoke_shared_vehicle_access(
    (select id from public.shared_vehicle_access where vehicle_id = v_personal_vehicle and user_id = v_driver and status = 'active'),
    'teszt visszavonás'
  ) then
    raise exception 'A tulajdonosi hozzáférés-visszavonás nem történt meg.';
  end if;

  perform set_config('request.jwt.claim.sub', v_driver::text, true);
  if exists (select 1 from public.shared_vehicles where id = v_personal_vehicle) then
    raise exception 'A visszavont felhasználó továbbra is látja a járművet.';
  end if;

  perform set_config('request.jwt.claim.sub', v_company_a::text, true);
  insert into public.shared_vehicles(plate,make,owner_organization_id,created_by)
  values ('ABC 123','Teszt flotta','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',v_company_a)
  returning id into v_company_vehicle;

  perform set_config('request.jwt.claim.sub', v_company_b::text, true);
  v_org_request := public.myshift_request_shared_vehicle_access(
    v_company_vehicle,'organization','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','driver'
  );

  perform set_config('request.jwt.claim.sub', v_company_a::text, true);
  begin
    perform public.myshift_review_shared_vehicle_request(v_org_request,'approved','nem platform admin');
    raise exception 'A cégek közötti megosztás tévesen nem platform-admin által jóváhagyható.';
  exception when insufficient_privilege then
    null;
  end;

  perform set_config('request.jwt.claim.sub', v_platform_admin::text, true);
  if not public.myshift_review_shared_vehicle_request(v_org_request,'approved','platform jóváhagyás') then
    raise exception 'A platform-főadmin jóváhagyása nem történt meg.';
  end if;

  perform set_config('request.jwt.claim.sub', v_company_b::text, true);
  if not exists (select 1 from public.shared_vehicles where id = v_company_vehicle) then
    raise exception 'A jóváhagyott másik cég nem látja a közös járművet.';
  end if;

  select r.current_odometer_km into v_current
  from public.myshift_record_shared_vehicle_odometer(
    v_company_vehicle,88000,
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd','manual','céges közös óraállás'
  ) r;
  if v_current <> 88000 then
    raise exception 'A céges közös óraállás mentése sikertelen.';
  end if;

  perform set_config('request.jwt.claim.sub', v_platform_admin::text, true);
  if not exists (
    select 1 from public.shared_vehicle_audit_log
    where vehicle_id = v_company_vehicle and operation = 'access_approved'
  ) then
    raise exception 'A hozzáférés jóváhagyása nem került az auditnaplóba.';
  end if;
end
$$;

rollback;
