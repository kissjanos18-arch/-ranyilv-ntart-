-- MYSHIFT Céges – kézi és GPS vezetési kilométerek automatikus hozzáadása a járműhöz
-- Supabase SQL Editor mentési név: MYSHIFT_96__Ceges_vezetes_km_jarmu_kilometerora
-- Minden új, céges járműhöz rendelt vezetési bejegyzés kilométerét hozzáadja
-- a jármű aktuális óraállásához. Kézi és GPS mentésre egyaránt érvényes.
-- A meglévő járművek korábbi óraállását nem írja felül.

alter table public.organization_vehicles
  alter column current_odometer_km type numeric(12,1)
  using current_odometer_km::numeric(12,1);

create or replace function public.myshift_company_add_drive_km_to_vehicle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.vehicle_id is not null then
    update public.organization_vehicles
       set current_odometer_km = coalesce(current_odometer_km, 0) + round(coalesce(new.km, 0), 1),
           updated_at = now()
     where id = new.vehicle_id
       and organization_id = new.organization_id;

    if not found then
      raise exception 'A kiválasztott jármű nem található a vezetési bejegyzés szervezetében.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists organization_drives_add_km_to_vehicle
  on public.organization_drives;

create trigger organization_drives_add_km_to_vehicle
after insert on public.organization_drives
for each row
execute function public.myshift_company_add_drive_km_to_vehicle();

comment on function public.myshift_company_add_drive_km_to_vehicle() is
  'A kézi és GPS céges vezetési bejegyzés kilométerét egyszer hozzáadja a hozzárendelt jármű aktuális kilométeróra-állásához.';
