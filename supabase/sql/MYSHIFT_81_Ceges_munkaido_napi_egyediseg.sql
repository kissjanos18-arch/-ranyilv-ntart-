-- MYSHIFT #81 – Céges munkaidő-bejegyzések napi egyedisége
-- Egy dolgozó egy cégen belül egy naptári napra legfeljebb egy munkaidő-bejegyzést rögzíthet.
-- A migráció nem töröl és nem von össze meglévő adatot: duplikáció esetén biztonságosan leáll.

DO $$
DECLARE
  v_duplicate record;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.organization_work_entries
    WHERE organization_id IS NULL OR user_id IS NULL OR work_date IS NULL
  ) THEN
    RAISE EXCEPTION 'MYSHIFT #81: hiányzó szervezet-, dolgozó- vagy munkanap-azonosító található a céges munkaidő-bejegyzések között. Előbb rendezd a hibás rekordokat; adatot a migráció nem módosít.'
      USING ERRCODE = '23502';
  END IF;

  SELECT organization_id, user_id, work_date, count(*) AS entry_count
  INTO v_duplicate
  FROM public.organization_work_entries
  GROUP BY organization_id, user_id, work_date
  HAVING count(*) > 1
  ORDER BY work_date DESC
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION
      'MYSHIFT #81: már létezik több céges munkaidő-bejegyzés ugyanarra a dolgozóra és napra (organization_id=%, user_id=%, work_date=%, darab=%). Előbb ellenőrizd és kézzel rendezd a meglévő rekordokat; adatot a migráció nem töröl.',
      v_duplicate.organization_id,
      v_duplicate.user_id,
      v_duplicate.work_date,
      v_duplicate.entry_count
      USING ERRCODE = '23505';
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_organization_work_entries_one_per_user_day
  ON public.organization_work_entries (organization_id, user_id, work_date);

COMMENT ON INDEX public.uq_organization_work_entries_one_per_user_day IS
  'MYSHIFT: egy dolgozó egy szervezeten belül naponta legfeljebb egy céges munkaidő-bejegyzést rögzíthet.';
