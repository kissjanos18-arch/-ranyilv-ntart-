-- MYSHIFT 198: platform-level account suspension enforced on every PostgREST request.
-- Supabase Auth ban blocks sign-in/refresh; this pre-request gate also rejects already-issued JWTs.
-- Realtime and Storage are not enabled for this project; they require separate policy gates if enabled later.

CREATE OR REPLACE FUNCTION private.myshift_api_pre_request()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_jwt_role text := COALESCE(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    current_setting('request.jwt.claim.role', true)
  );
  v_banned_until timestamptz;
  v_deleted_at timestamptz;
BEGIN
  -- Anonymous requests and trusted server-side service-role calls are not end-user sessions.
  IF v_user_id IS NULL OR v_jwt_role = 'service_role' THEN
    RETURN;
  END IF;

  SELECT u.banned_until, u.deleted_at
    INTO v_banned_until, v_deleted_at
  FROM auth.users AS u
  WHERE u.id = v_user_id;

  IF NOT FOUND OR v_deleted_at IS NOT NULL OR v_banned_until > pg_catalog.now() THEN
    RAISE SQLSTATE 'PGRST'
      USING
        MESSAGE = pg_catalog.json_build_object(
          'code', 'MYSHIFT_ACCOUNT_SUSPENDED',
          'message', 'A MYSHIFT-fiók felfüggesztett vagy nem aktív.'
        )::text,
        DETAIL = pg_catalog.json_build_object('status', 403)::text;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION private.myshift_api_pre_request() FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.myshift_api_pre_request() TO anon, authenticated, service_role;

-- Read-only inspection before this migration confirmed no existing database-level pre-request hook.
ALTER ROLE authenticator SET pgrst.db_pre_request = 'private.myshift_api_pre_request';
NOTIFY pgrst, 'reload config';

COMMENT ON FUNCTION private.myshift_api_pre_request() IS
  'Rejects every PostgREST request from a banned or deleted end-user account, including requests carrying an unexpired access JWT. Trusted service_role and anonymous requests pass this account-specific check.';
