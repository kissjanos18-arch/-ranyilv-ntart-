-- MYSHIFT: enforce global account suspension for private company file storage.
-- Storage does not run the PostgREST db_pre_request hook, so the account gate
-- must be evaluated directly by Storage RLS policies.

CREATE OR REPLACE FUNCTION private.myshift_storage_account_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    (
      SELECT
        u.deleted_at IS NULL
        AND (
          u.banned_until IS NULL
          OR u.banned_until <= pg_catalog.now()
        )
      FROM auth.users AS u
      WHERE u.id = (SELECT auth.uid())
    ),
    false
  );
$function$;

REVOKE ALL ON FUNCTION private.myshift_storage_account_active() FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.myshift_storage_account_active() TO authenticated;

COMMENT ON FUNCTION private.myshift_storage_account_active() IS
  'Returns true only for the authenticated user when the Auth account exists, is not deleted, and is not currently banned. Used by Storage RLS because PostgREST db_pre_request does not cover Storage.';

ALTER POLICY "MYSHIFT JOB FILE: private object read"
ON storage.objects
USING (
  (
    bucket_id = 'myshift-job-files'
    AND array_length(string_to_array(name, '/'), 1) = 3
    AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND split_part(name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND EXISTS (
      SELECT 1
      FROM public.organization_job_files AS f
      WHERE f.storage_path = objects.name
        AND f.organization_id = split_part(objects.name, '/', 1)::uuid
        AND f.project_id = split_part(objects.name, '/', 2)::uuid
        AND (
          public.myshift_is_org_manager(f.organization_id)
          OR public.myshift_is_project_member(f.project_id)
        )
    )
  )
  AND (SELECT private.myshift_storage_account_active())
);

ALTER POLICY "MYSHIFT JOB FILE: private object upload"
ON storage.objects
WITH CHECK (
  (
    bucket_id = 'myshift-job-files'
    AND array_length(string_to_array(name, '/'), 1) = 3
    AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND split_part(name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND EXISTS (
      SELECT 1
      FROM public.organization_job_files AS f
      WHERE f.storage_path = objects.name
        AND f.organization_id = split_part(objects.name, '/', 1)::uuid
        AND f.project_id = split_part(objects.name, '/', 2)::uuid
        AND f.uploaded_by = (SELECT auth.uid())
        AND (
          public.myshift_is_org_manager(f.organization_id)
          OR public.myshift_is_project_member(f.project_id)
        )
    )
  )
  AND (SELECT private.myshift_storage_account_active())
);

ALTER POLICY "MYSHIFT JOB FILE: uploader or company admin delete object"
ON storage.objects
USING (
  (
    bucket_id = 'myshift-job-files'
    AND EXISTS (
      SELECT 1
      FROM public.organization_job_files AS f
      WHERE f.storage_path = objects.name
        AND (
          public.myshift_is_org_manager(f.organization_id)
          OR (
            f.uploaded_by = (SELECT auth.uid())
            AND public.myshift_is_project_member(f.project_id)
          )
          OR EXISTS (
            SELECT 1
            FROM public.organization_project_members AS pm
            JOIN public.organization_members AS om
              ON om.organization_id = pm.organization_id
             AND om.user_id = pm.user_id
            WHERE pm.organization_id = f.organization_id
              AND pm.project_id = f.project_id
              AND pm.user_id = (SELECT auth.uid())
              AND pm.project_role = 'manager'
              AND om.status = 'active'
          )
        )
    )
  )
  AND (SELECT private.myshift_storage_account_active())
);
