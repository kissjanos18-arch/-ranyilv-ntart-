-- MYSHIFT 203 – GPS-munkamenet összesítőinek adatbázis-szintű szinkronizálása
-- SQL mentési név: MYSHIFT_203_GPS_munkamenet_osszesitok_atomikus_szinkronja
--
-- A GPS-pont mentése és a munkamenet km / pontszám frissítése egy tranzakcióban
-- történik. Egyéni GPS-pont törlést nem engedünk: a teljes munkamenet törlése
-- továbbra is kaszkád módon eltávolíthatja a hozzá tartozó pontokat.
--
-- A backfill a már rögzített pontokból újraszámolja a korábbi összesítőket.

CREATE OR REPLACE FUNCTION public.myshift_sync_drive_session_gps_totals()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_previous record;
  v_distance_m double precision := 0;
BEGIN
  SELECT p.latitude, p.longitude
    INTO v_previous
    FROM public.organization_drive_gps_points p
   WHERE p.session_id = NEW.session_id
     AND p.point_no < NEW.point_no
   ORDER BY p.point_no DESC
   LIMIT 1;

  IF FOUND THEN
    v_distance_m := 6371000 * 2 * pg_catalog.asin(
      pg_catalog.least(
        1,
        pg_catalog.sqrt(
          pg_catalog.power(pg_catalog.sin(pg_catalog.radians(NEW.latitude - v_previous.latitude) / 2), 2)
          + pg_catalog.cos(pg_catalog.radians(v_previous.latitude))
          * pg_catalog.cos(pg_catalog.radians(NEW.latitude))
          * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(NEW.longitude - v_previous.longitude) / 2), 2)
        )
      )
    );

    -- Ugyanaz a zajszűrés, amit a kliens a pontok elfogadásánál használ.
    IF v_distance_m < 3 OR v_distance_m >= 1000 THEN
      v_distance_m := 0;
    END IF;
  END IF;

  UPDATE public.organization_drive_sessions
     SET point_count = COALESCE(point_count, 0) + 1,
         km = pg_catalog.round(COALESCE(km, 0) + v_distance_m / 1000, 3),
         updated_at = pg_catalog.now()
   WHERE id = NEW.session_id
     AND organization_id = NEW.organization_id
     AND user_id = NEW.user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A GPS-ponthoz tartozó vezetési munkamenet nem található.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_sync_drive_session_gps_totals()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS organization_drive_gps_points_sync_session_totals
  ON public.organization_drive_gps_points;

CREATE TRIGGER organization_drive_gps_points_sync_session_totals
AFTER INSERT ON public.organization_drive_gps_points
FOR EACH ROW
EXECUTE FUNCTION public.myshift_sync_drive_session_gps_totals();

-- Az egyedi ponttörlés összesítő-eltérést okozna; teljes útvonal törlése
-- továbbra is a saját munkamenet törlésével, FK CASCADE útján történhet.
DROP POLICY IF EXISTS organization_drive_gps_points_delete_own
  ON public.organization_drive_gps_points;

-- Korábbi munkamenetek összesítőinek javítása a ténylegesen tárolt pontokból.
WITH ordered_points AS (
  SELECT
    p.session_id,
    p.latitude,
    p.longitude,
    pg_catalog.lag(p.latitude) OVER (PARTITION BY p.session_id ORDER BY p.point_no) AS previous_latitude,
    pg_catalog.lag(p.longitude) OVER (PARTITION BY p.session_id ORDER BY p.point_no) AS previous_longitude
  FROM public.organization_drive_gps_points p
),
distances AS (
  SELECT
    session_id,
    CASE
      WHEN previous_latitude IS NULL THEN 0
      ELSE
        CASE
          WHEN distance_m < 3 OR distance_m >= 1000 THEN 0
          ELSE distance_m / 1000
        END
    END AS distance_km
  FROM (
    SELECT
      session_id,
      previous_latitude,
      6371000 * 2 * pg_catalog.asin(
        pg_catalog.least(
          1,
          pg_catalog.sqrt(
            pg_catalog.power(pg_catalog.sin(pg_catalog.radians(latitude - previous_latitude) / 2), 2)
            + pg_catalog.cos(pg_catalog.radians(previous_latitude))
            * pg_catalog.cos(pg_catalog.radians(latitude))
            * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(longitude - previous_longitude) / 2), 2)
          )
        )
      ) AS distance_m
    FROM ordered_points
    WHERE previous_latitude IS NOT NULL
  ) calculated
),
aggregated AS (
  SELECT
    p.session_id,
    pg_catalog.count(*)::integer AS point_count,
    pg_catalog.round(COALESCE(pg_catalog.sum(d.distance_km), 0), 3) AS km
  FROM public.organization_drive_gps_points p
  LEFT JOIN distances d ON d.session_id = p.session_id
  GROUP BY p.session_id
)
UPDATE public.organization_drive_sessions s
   SET point_count = COALESCE(a.point_count, 0),
       km = COALESCE(a.km, 0),
       updated_at = pg_catalog.now()
  FROM (
    SELECT
      s2.id,
      COALESCE(a2.point_count, 0) AS point_count,
      COALESCE(a2.km, 0) AS km
    FROM public.organization_drive_sessions s2
    LEFT JOIN aggregated a2 ON a2.session_id = s2.id
  ) a
 WHERE s.id = a.id;

COMMENT ON FUNCTION public.myshift_sync_drive_session_gps_totals() IS
  'GPS-pont beszúrásakor tranzakciósan frissíti a vezetési munkamenet pontszámát és útvonal-kilométerét.';
