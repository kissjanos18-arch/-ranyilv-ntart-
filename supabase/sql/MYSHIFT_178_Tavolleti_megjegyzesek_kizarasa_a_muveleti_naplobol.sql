-- MYSHIFT_178_Tavolleti_megjegyzesek_kizarasa_a_muveleti_naplobol.sql

CREATE OR REPLACE FUNCTION public.myshift_write_org_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_data jsonb;
  v_old_data jsonb;
  v_new_data jsonb;
  v_org_id uuid;
  v_record_id text;
  v_key text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_data := to_jsonb(OLD);
    v_old_data := v_data;
  ELSE
    v_data := to_jsonb(NEW);

    IF TG_OP = 'UPDATE' THEN
      v_old_data := to_jsonb(OLD);
    END IF;

    v_new_data := v_data;
  END IF;

  IF TG_TABLE_NAME = 'organizations' THEN
    v_org_id := (v_data ->> 'id')::uuid;
  ELSE
    v_org_id := (v_data ->> 'organization_id')::uuid;
  END IF;

  IF public.myshift_is_organization_restore_context(v_org_id) THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  v_record_id := COALESCE(
    v_data ->> 'id',
    concat_ws(':', v_data ->> 'project_id', v_data ->> 'user_id')
  );

  -- A szabadság/betegszabadság megjegyzése személyes adat:
  -- sem új, sem régi értékként nem kerülhet a műveleti naplóba.
  IF TG_TABLE_NAME = 'organization_work_entries' THEN
    IF v_old_data IS NOT NULL
       AND v_old_data ->> 'category' IN ('vacation', 'sick_leave') THEN
      v_old_data := v_old_data - 'note';
    END IF;

    IF v_new_data IS NOT NULL
       AND v_new_data ->> 'category' IN ('vacation', 'sick_leave') THEN
      v_new_data := v_new_data - 'note';
    END IF;
  END IF;

  IF v_old_data IS NOT NULL THEN
    FOR v_key IN SELECT jsonb_object_keys(v_old_data)
    LOOP
      IF v_key ILIKE '%token%'
         OR v_key ILIKE '%password%'
         OR v_key ILIKE '%secret%' THEN
        v_old_data := v_old_data - v_key;
      END IF;
    END LOOP;
  END IF;

  IF v_new_data IS NOT NULL THEN
    FOR v_key IN SELECT jsonb_object_keys(v_new_data)
    LOOP
      IF v_key ILIKE '%token%'
         OR v_key ILIKE '%password%'
         OR v_key ILIKE '%secret%' THEN
        v_new_data := v_new_data - v_key;
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.organization_audit_log (
    organization_id,
    actor_user_id,
    table_name,
    record_id,
    operation,
    old_data,
    new_data
  )
  VALUES (
    v_org_id,
    auth.uid(),
    TG_TABLE_NAME,
    v_record_id,
    TG_OP,
    v_old_data,
    v_new_data
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$function$;

-- A korábban naplózott szabadság- és betegszabadság-megjegyzések
-- utólagos eltávolítása. A többi auditmező és a munkaidő-megjegyzések
-- változatlanok maradnak.
UPDATE public.organization_audit_log
SET
  old_data = CASE
    WHEN old_data ->> 'category' IN ('vacation', 'sick_leave')
      THEN old_data - 'note'
    ELSE old_data
  END,
  new_data = CASE
    WHEN new_data ->> 'category' IN ('vacation', 'sick_leave')
      THEN new_data - 'note'
    ELSE new_data
  END
WHERE table_name = 'organization_work_entries'
  AND (
    (old_data ->> 'category' IN ('vacation', 'sick_leave') AND old_data ? 'note')
    OR
    (new_data ->> 'category' IN ('vacation', 'sick_leave') AND new_data ? 'note')
  );