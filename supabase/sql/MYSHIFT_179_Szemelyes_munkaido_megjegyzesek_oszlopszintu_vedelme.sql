-- MYSHIFT_179_Szemelyes_munkaido_megjegyzesek_oszlopszintu_vedelme.sql

-- A dolgozói megjegyzés közvetlenül ne legyen olvasható a céges Data API-n.
-- A teljes táblaszintű SELECT jog helyett csak a működéshez szükséges
-- nem érzékeny oszlopokat engedélyezzük.
REVOKE SELECT ON TABLE public.organization_work_entries FROM authenticated;
REVOKE SELECT (note) ON TABLE public.organization_work_entries FROM authenticated;

GRANT SELECT (
  id,
  organization_id,
  user_id,
  project_id,
  work_date,
  category,
  start_time,
  end_time,
  break_minutes,
  leave_hours,
  approval_status,
  created_by,
  approved_by,
  approved_at,
  created_at,
  updated_at
) ON TABLE public.organization_work_entries TO authenticated;

-- Saját bejegyzés megjegyzését kizárólag annak tulajdonosa kérheti le.
-- A szervezeti tagságot is ellenőrizzük; más dolgozó rekordjára a függvény
-- nem ad vissza adatot.
CREATE OR REPLACE FUNCTION public.myshift_get_own_work_entry_note(
  p_work_entry_id uuid
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_note text;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT e.note
    INTO v_note
  FROM public.organization_work_entries AS e
  WHERE e.id = p_work_entry_id
    AND e.user_id = (SELECT auth.uid())
    AND public.myshift_is_active_org_member(e.organization_id, e.user_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Work entry not found or access denied';
  END IF;

  RETURN v_note;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_get_own_work_entry_note(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.myshift_get_own_work_entry_note(uuid)
  TO authenticated;
