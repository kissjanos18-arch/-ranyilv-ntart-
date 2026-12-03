-- MYSHIFT Céges – műszaki vizsga lejáratának nyilvántartása és figyelmeztetése
-- Supabase SQL Editor mentési név: MYSHIFT_97__Ceges_jarmu_muszaki_lejarat_figyelmeztetes
-- A korábbi next_service_date mezőt szándékosan nem másoljuk át:
-- az szervizdátum volt, nem igazolt műszaki vizsga lejárati dátum.

alter table public.organization_vehicles
  add column if not exists inspection_expiry_date date;

comment on column public.organization_vehicles.inspection_expiry_date is
  'A céges jármű műszaki vizsgájának lejárati dátuma; a rendszer 14 nappal előtte figyelmeztet.';
