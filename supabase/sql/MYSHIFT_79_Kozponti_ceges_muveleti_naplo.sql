-- MYSHIFT #79 – Központi főadmin céges műveleti napló
-- Csak eseménymetaadatokat ad vissza; a régi/új rekordtartalmat nem teszi elérhetővé.

CREATE OR REPLACE FUNCTION public.myshift_platform_organization_audit_overview(
  p_organization_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
  v_entries jsonb;
BEGIN
  v_user_id := auth.uid();

  IF v_user_id IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'Nincs jogosultság a központi céges napló megtekintéséhez.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM public.organizations o
       WHERE o.id = p_organization_id
     ) THEN
    RAISE EXCEPTION 'A megadott vállalkozás nem található.'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', a.id::text,
        'actor_user_id', a.actor_user_id::text,
        'actor_label', COALESCE(
          NULLIF(u.raw_user_meta_data ->> 'full_name', ''),
          NULLIF(u.raw_user_meta_data ->> 'name', ''),
          NULLIF(u.email, ''),
          CASE WHEN a.actor_user_id IS NULL THEN 'Rendszer' ELSE 'Felhasználó' END
        ),
        'table_name', a.table_name,
        'record_id', a.record_id::text,
        'operation', a.operation,
        'changed_at', a.changed_at,
        'changed_fields', ARRAY(
          SELECT keys.field_name
          FROM (
            SELECT field_name
            FROM jsonb_object_keys(
              CASE WHEN jsonb_typeof(a.old_data) = 'object'
                THEN a.old_data ELSE '{}'::jsonb END
            ) AS old_keys(field_name)
            UNION
            SELECT field_name
            FROM jsonb_object_keys(
              CASE WHEN jsonb_typeof(a.new_data) = 'object'
                THEN a.new_data ELSE '{}'::jsonb END
            ) AS new_keys(field_name)
          ) AS keys
          WHERE (a.old_data -> keys.field_name)
            IS DISTINCT FROM (a.new_data -> keys.field_name)
          ORDER BY keys.field_name
        )
      )
      ORDER BY a.changed_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_entries
  FROM (
    SELECT *
    FROM public.organization_audit_log
    WHERE organization_id = p_organization_id
    ORDER BY changed_at DESC
    LIMIT 100
  ) AS a
  LEFT JOIN auth.users AS u
    ON u.id = a.actor_user_id;

  RETURN jsonb_build_object(
    'organization_id', p_organization_id,
    'entries', v_entries,
    'generated_at', now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_organization_audit_overview(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_platform_organization_audit_overview(uuid)
  TO authenticated;
