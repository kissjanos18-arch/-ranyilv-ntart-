-- MYSHIFT 187: protect the final platform administrator against concurrent account deletion.
BEGIN;

CREATE OR REPLACE FUNCTION public.myshift_prevent_last_platform_admin_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  -- Serialize all platform-admin removals so concurrent deletes cannot
  -- each observe the other admin and remove the final two accounts.
  PERFORM pg_catalog.pg_advisory_xact_lock(187202612::bigint);

  IF NOT EXISTS (
    SELECT 1
    FROM public.myshift_platform_admins AS other_admin
    WHERE other_admin.user_id <> OLD.user_id
  ) THEN
    RAISE EXCEPTION 'A MYSHIFT egyetlen platformfőadmin-fiókja nem törölhető.'
      USING ERRCODE = '23514';
  END IF;

  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_prevent_last_platform_admin_delete()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS myshift_prevent_last_platform_admin_delete
  ON public.myshift_platform_admins;

CREATE TRIGGER myshift_prevent_last_platform_admin_delete
BEFORE DELETE ON public.myshift_platform_admins
FOR EACH ROW
EXECUTE FUNCTION public.myshift_prevent_last_platform_admin_delete();

COMMENT ON FUNCTION public.myshift_prevent_last_platform_admin_delete()
IS 'Prevents deletion of the final MYSHIFT platform administrator, including concurrent Auth account deletions.';

COMMIT;
