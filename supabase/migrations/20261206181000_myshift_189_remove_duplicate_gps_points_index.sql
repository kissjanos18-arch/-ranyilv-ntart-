-- MYSHIFT 189: remove duplicate GPS point index.
-- The unique constraint already provides a btree index on
-- (session_id, point_no), so the non-unique duplicate is unnecessary.
DROP INDEX IF EXISTS public.organization_drive_gps_points_session_idx;
