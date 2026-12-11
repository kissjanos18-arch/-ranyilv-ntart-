-- MYSHIFT 211: a Saját MYSHIFT hozzáférés szerveroldali ellenőrzése.
-- Előfeltétel: MYSHIFT 210 létrehozta a privát hozzáférési táblát.

CREATE OR REPLACE FUNCTION public.myshift_has_personal_workspace_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM myshift_private.myshift_personal_workspace_access AS access
      WHERE access.user_id = auth.uid()
    );
$function$;

REVOKE ALL ON FUNCTION public.myshift_has_personal_workspace_access()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_has_personal_workspace_access()
  TO authenticated;

COMMENT ON FUNCTION public.myshift_has_personal_workspace_access() IS
  'A hívó saját Saját MYSHIFT-hozzáférését ellenőrzi.';

CREATE OR REPLACE FUNCTION public.myshift_activate_personal_workspace()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_inserted integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'A személyes munkaterület aktiválásához bejelentkezés szükséges.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO myshift_private.myshift_personal_workspace_access
    (user_id, granted_at, grant_source)
  VALUES
    (v_user_id, pg_catalog.now(), 'self_activation')
  ON CONFLICT (user_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'already_granted', v_inserted = 0
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_activate_personal_workspace()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.myshift_activate_personal_workspace()
  TO authenticated;

COMMENT ON FUNCTION public.myshift_activate_personal_workspace() IS
  'Kizárólag a bejelentkezett felhasználó saját Saját MYSHIFT-hozzáférését aktiválja.';

DROP POLICY IF EXISTS "MYSHIFT: saját adatok olvasása" ON public.myshift_user_data;
DROP POLICY IF EXISTS "MYSHIFT: saját adatok létrehozása" ON public.myshift_user_data;
DROP POLICY IF EXISTS "MYSHIFT: saját adatok módosítása" ON public.myshift_user_data;
DROP POLICY IF EXISTS "MYSHIFT: saját adatok törlése" ON public.myshift_user_data;

CREATE POLICY "MYSHIFT: saját adatok olvasása"
ON public.myshift_user_data
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) AND public.myshift_has_personal_workspace_access());

CREATE POLICY "MYSHIFT: saját adatok létrehozása"
ON public.myshift_user_data
FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND public.myshift_has_personal_workspace_access());

CREATE POLICY "MYSHIFT: saját adatok módosítása"
ON public.myshift_user_data
FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()) AND public.myshift_has_personal_workspace_access())
WITH CHECK (user_id = (SELECT auth.uid()) AND public.myshift_has_personal_workspace_access());

CREATE POLICY "MYSHIFT: saját adatok törlése"
ON public.myshift_user_data
FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()) AND public.myshift_has_personal_workspace_access());
