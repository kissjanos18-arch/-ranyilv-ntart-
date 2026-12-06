-- MYSHIFT_175_Tavollet_jovahagyas_kotelezo_altalanos_beallitasoktol_fuggetlenul.sql
-- A szabadság és betegszabadság minden esetben jóváhagyásra vár.
-- Az általános munkaidő-jóváhagyási beállítás ezt nem írhatja felül.

CREATE OR REPLACE FUNCTION public.myshift_guard_organization_work_entry_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_approval_required boolean;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NEW.user_id IS DISTINCT FROM auth.uid()
       OR NEW.created_by IS DISTINCT FROM auth.uid() THEN
      IF NOT public.myshift_is_organization_restore_context(NEW.organization_id) THEN
        RAISE EXCEPTION 'Csak saját munkaidő-bejegyzés rögzíthető.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  SELECT o.work_approval_required
  INTO v_approval_required
  FROM public.organizations AS o
  WHERE o.id = NEW.organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A munkaidő-bejegyzéshez tartozó vállalkozás nem található.'
      USING ERRCODE = '23503';
  END IF;

  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  -- Az általános beállítás csak a normál munkaidő-bejegyzésekre vonatkozik.
  IF NEW.category IN ('vacation', 'sick_leave') THEN
    NEW.approval_status := 'pending';
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
  ELSIF v_approval_required THEN
    NEW.approval_status := 'pending';
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
  ELSE
    NEW.approval_status := 'approved';
    NEW.approved_by := NULL;
    NEW.approved_at := now();
  END IF;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.myshift_guard_organization_work_entry_insert() IS
'Megőrzi a szabadság és betegszabadság kötelező, külön jóváhagyását az általános munkaidő-jóváhagyási beállítástól függetlenül.';
