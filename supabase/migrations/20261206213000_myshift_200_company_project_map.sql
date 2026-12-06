-- MYSHIFT 200: céges projektek térképes helyszínadatai
ALTER TABLE public.organization_projects
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

ALTER TABLE public.organization_projects
  ADD CONSTRAINT organization_projects_coordinates_pair_check
  CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (
      latitude IS NOT NULL AND longitude IS NOT NULL
      AND latitude BETWEEN -90 AND 90
      AND longitude BETWEEN -180 AND 180
    )
  );

COMMENT ON COLUMN public.organization_projects.address IS 'A céges projekt térképen megjelenített címe.';
COMMENT ON COLUMN public.organization_projects.latitude IS 'A céges projekt WGS84 szélességi koordinátája.';
COMMENT ON COLUMN public.organization_projects.longitude IS 'A céges projekt WGS84 hosszúsági koordinátája.';
