-- MYSHIFT: separate personal workspace entitlement from company membership.
-- Existing Auth accounts retain their already-existing personal workspace.
-- New invite-created accounts do not receive personal access implicitly.

CREATE TABLE public.myshift_user_workspace_access (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_type text NOT NULL CHECK (workspace_type = 'personal'),
  grant_source text NOT NULL CHECK (grant_source IN ('legacy_existing', 'self_signup', 'self_activation')),
  granted_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT myshift_user_workspace_access_pkey PRIMARY KEY (user_id, workspace_type)
);

ALTER TABLE public.myshift_user_workspace_access ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.myshift_user_workspace_access FROM PUBLIC, anon, authenticated;

INSERT INTO public.myshift_user_workspace_access (user_id, workspace_type, grant_source)
SELECT u.id, 'personal', 'legacy_existing'
FROM auth.users AS u
ON CONFLICT (user_id, workspace_type) DO NOTHING;

CREATE OR REPLACE FUNCTION public.myshift_has_personal_workspace_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.myshift_user_workspace_access AS access
    WHERE access.user_id = (SELECT auth.uid())
      AND access.workspace_type = 'personal'
  );
$function$;

REVOKE ALL ON FUNCTION public.myshift_has_personal_workspace_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_has_personal_workspace_access() TO authenticated;

CREATE OR REPLACE FUNCTION public.myshift_enable_personal_workspace()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.myshift_user_workspace_access (
    user_id,
    workspace_type,
    grant_source
  )
  VALUES (v_user_id, 'personal', 'self_activation')
  ON CONFLICT (user_id, workspace_type) DO NOTHING;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_enable_personal_workspace() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_enable_personal_workspace() TO authenticated;

DROP POLICY IF EXISTS "MYSHIFT: saját adatok olvasása" ON public.myshift_user_data;
DROP POLICY IF EXISTS "MYSHIFT: saját adatok létrehozása" ON public.myshift_user_data;
DROP POLICY IF EXISTS "MYSHIFT: saját adatok módosítása" ON public.myshift_user_data;
DROP POLICY IF EXISTS "MYSHIFT: saját adatok törlése" ON public.myshift_user_data;

CREATE POLICY "MYSHIFT: saját adatok olvasása"
ON public.myshift_user_data
FOR SELECT
TO authenticated
USING (
  (SELECT auth.uid()) = user_id
  AND public.myshift_has_personal_workspace_access()
);

CREATE POLICY "MYSHIFT: saját adatok létrehozása"
ON public.myshift_user_data
FOR INSERT
TO authenticated
WITH CHECK (
  (SELECT auth.uid()) = user_id
  AND public.myshift_has_personal_workspace_access()
);

CREATE POLICY "MYSHIFT: saját adatok módosítása"
ON public.myshift_user_data
FOR UPDATE
TO authenticated
USING (
  (SELECT auth.uid()) = user_id
  AND public.myshift_has_personal_workspace_access()
)
WITH CHECK (
  (SELECT auth.uid()) = user_id
  AND public.myshift_has_personal_workspace_access()
);

CREATE POLICY "MYSHIFT: saját adatok törlése"
ON public.myshift_user_data
FOR DELETE
TO authenticated
USING (
  (SELECT auth.uid()) = user_id
  AND public.myshift_has_personal_workspace_access()
);

COMMENT ON TABLE public.myshift_user_workspace_access IS
  'Explicit user-level workspace grants. Company access remains controlled independently by active organization membership.';
COMMENT ON FUNCTION public.myshift_has_personal_workspace_access() IS
  'Checks whether the authenticated user has an explicit personal MYSHIFT workspace grant.';
COMMENT ON FUNCTION public.myshift_enable_personal_workspace() IS
  'Self-service activation of the caller own personal MYSHIFT workspace; company invitation acceptance does not call this function.';
