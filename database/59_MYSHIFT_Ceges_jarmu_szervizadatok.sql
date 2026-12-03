-- MYSHIFT Céges – járművek kilométeróra- és szervizadatai
-- Supabase SQL Editor mentési név: MYSHIFT_95__Ceges_jarmu_szervizadatok
-- Meglévő járműrekordokat nem módosít; az új mezők kezdetben üresek.

alter table public.organization_vehicles
  add column if not exists current_odometer_km integer
    check (current_odometer_km is null or current_odometer_km >= 0),
  add column if not exists next_service_odometer_km integer
    check (next_service_odometer_km is null or next_service_odometer_km >= 0),
  add column if not exists next_service_date date;

comment on column public.organization_vehicles.current_odometer_km is
  'A jármű legutóbb rögzített kilométeróra-állása.';
comment on column public.organization_vehicles.next_service_odometer_km is
  'A következő szerviz tervezett kilométeróra-állása.';
comment on column public.organization_vehicles.next_service_date is
  'A következő szerviz tervezett dátuma.';
