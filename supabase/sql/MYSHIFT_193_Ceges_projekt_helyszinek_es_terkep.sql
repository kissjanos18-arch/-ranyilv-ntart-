-- MYSHIFT_193_Ceges_projekt_helyszinek_es_terkep.sql
-- Opcionális címet és koordinátákat tárolunk a meglévő céges projektekhez.
-- A meglévő organization_projects RLS szabályai változatlanok maradnak.
ALTER TABLE public.organization_projects ADD COLUMN IF NOT EXISTS location_address text, ADD COLUMN IF NOT EXISTS latitude double precision, ADD COLUMN IF NOT EXISTS longitude double precision;
ALTER TABLE public.organization_projects DROP CONSTRAINT IF EXISTS organization_projects_location_coordinates_check;
ALTER TABLE public.organization_projects ADD CONSTRAINT organization_projects_location_coordinates_check CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180));
COMMENT ON COLUMN public.organization_projects.location_address IS 'Opcionális, céges projekthelyszín cím.';
COMMENT ON COLUMN public.organization_projects.latitude IS 'Opcionális WGS84 szélességi koordináta a projekttérképhez.';
COMMENT ON COLUMN public.organization_projects.longitude IS 'Opcionális WGS84 hosszúsági koordináta a projekttérképhez.';
