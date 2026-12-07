-- MYSHIFT 204 – GPS-út és vezetési naplóbejegyzés atomikus, ismételhető lezárása
-- SQL mentési név: MYSHIFT_204_GPS_vezetesinaplo_atomikus_lezarasa
--
-- A lezárt GPS-munkamenethez egyedi vezetési naplórekordot kapcsol.
-- A pending jelző és a naplórekord egy tranzakcióban frissül, így hiba esetén
-- a következő próbálkozás duplikáció nélkül folytatható.

ALTER TABLE public.organization_drives
  ADD COLUMN IF NOT EXISTS gps_session_id uuid;

ALTER TABLE public.organization_drive_sessions
  ADD COLUMN IF NOT EXISTS drive_record_pending boolean NOT NULL DEFAULT false;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.organization_drives'::regclass
      AND conname = 'organization_drives_gps_session_id_fkey'
  ) THEN
    ALTER TABLE public.organization_drives
      ADD CONSTRAINT organization_drives_gps_session_id_fkey
      FOREIGN KEY (gps_session_id)
      REFERENCES public.organization_drive_sessions(id)
      ON DELETE SET NULL;
  END IF;
END;
$migration$;

CREATE UNIQUE INDEX IF NOT EXISTS organization_drives_gps_session_id_uidx
  ON public.organization_drives (gps_session_id)
  WHERE gps_session_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.myshift_company_finalize_gps_drive(
  p_session_id uuid,
  p_departure_time time,
  p_arrival_time time
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_session public.organization_drive_sessions%ROWTYPE;
  v_drive_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Bejelentkezés szükséges a GPS-út lezárásához.'
      USING ERRCODE = '42501';
  END IF;

  IF p_departure_time IS NULL OR p_arrival_time IS NULL THEN
    RAISE EXCEPTION 'Az indulási és érkezési idő megadása kötelező.'
      USING ERRCODE = '22004';
  END IF;

  SELECT s.*
    INTO v_session
    FROM public.organization_drive_sessions s
   WHERE s.id = p_session_id
     AND s.user_id = auth.uid()
     AND s.status = 'completed'
     AND s.drive_record_pending = true
     AND s.ended_at IS NOT NULL
     AND s.point_count > 0
     AND EXISTS (
       SELECT 1
       FROM public.organization_members m
       WHERE m.organization_id = s.organization_id
         AND m.user_id = auth.uid()
         AND m.status = 'active'
     )
   FOR UPDATE;

  IF NOT FOUND THEN
    -- Idempotens ismétlés: ha az előző kérés már sikerült, a kapcsolt rekord
    -- azonosítóját adjuk vissza, új rekord és kilométeróra-növelés nélkül.
    SELECT d.id
      INTO v_drive_id
      FROM public.organization_drives d
     WHERE d.gps_session_id = p_session_id
       AND d.user_id = auth.uid();

    IF v_drive_id IS NOT NULL THEN
      RETURN v_drive_id;
    END IF;

    RAISE EXCEPTION 'A GPS-munkamenet nem található, nem lezárt, vagy nem áll készen naplózásra.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.organization_drives (
    organization_id,
    user_id,
    created_by,
    drive_date,
    km,
    departure_time,
    arrival_time,
    vehicle_name,
    vehicle_id,
    project_id,
    project_name,
    route_note,
    gps_session_id
  )
  VALUES (
    v_session.organization_id,
    v_session.user_id,
    auth.uid(),
    v_session.drive_date,
    pg_catalog.round(v_session.km, 1),
    p_departure_time,
    p_arrival_time,
    v_session.vehicle_name,
    v_session.vehicle_id,
    v_session.project_id,
    v_session.project_name,
    'GPS útvonal · ' || v_session.point_count::text || ' GPS-pont',
    v_session.id
  )
  ON CONFLICT (gps_session_id) WHERE gps_session_id IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_drive_id;

  IF v_drive_id IS NULL THEN
    SELECT d.id
      INTO v_drive_id
      FROM public.organization_drives d
     WHERE d.gps_session_id = v_session.id
       AND d.user_id = auth.uid();
  END IF;

  IF v_drive_id IS NULL THEN
    RAISE EXCEPTION 'A GPS-vezetési naplóbejegyzés nem hozható létre.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.organization_drive_sessions
     SET drive_record_pending = false,
         updated_at = pg_catalog.now()
   WHERE id = v_session.id
     AND user_id = auth.uid()
     AND drive_record_pending = true;

  RETURN v_drive_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_company_finalize_gps_drive(uuid, time, time)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.myshift_company_finalize_gps_drive(uuid, time, time)
  TO authenticated;

COMMENT ON FUNCTION public.myshift_company_finalize_gps_drive(uuid, time, time) IS
  'Idempotensen létrehozza a lezárt GPS-munkamenet céges vezetési naplórekordját; a jármű kilométeróra-triggerét csak az első INSERT aktiválja.';
