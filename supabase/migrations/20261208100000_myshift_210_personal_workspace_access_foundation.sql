-- MYSHIFT 210: a személyes munkaterület-hozzáférés elkülönített alapja.
-- A meglévő fiókok hozzáférését megőrizzük; az új fiókok csak külön,
-- saját felhasználói aktiválással kaphatnak személyes munkaterületet.
-- A céges hozzáférés továbbra is az organization_members tagságon alapul.

CREATE TABLE IF NOT EXISTS myshift_private.myshift_personal_workspace_access (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  grant_source text NOT NULL DEFAULT 'self_activation',
  CONSTRAINT myshift_personal_workspace_access_source_check
    CHECK (grant_source IN ('legacy_backfill', 'self_activation', 'platform_admin'))
);

COMMENT ON TABLE myshift_private.myshift_personal_workspace_access IS
  'Saját MYSHIFT munkaterület-hozzáférések. A céges jogosultságot az organization_members kezeli.';

ALTER TABLE myshift_private.myshift_personal_workspace_access
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE myshift_private.myshift_personal_workspace_access
  FROM PUBLIC, anon, authenticated, service_role;

-- A migráció előtt létező fiókok személyes hozzáférése változatlanul megmarad.
INSERT INTO myshift_private.myshift_personal_workspace_access
  (user_id, granted_at, grant_source)
SELECT
  u.id,
  pg_catalog.now(),
  'legacy_backfill'
FROM auth.users AS u
ON CONFLICT (user_id) DO NOTHING;

-- Kizárólag a bejelentkezett felhasználó saját hozzáférési állapotát jelzi.
-- A privát táblához a kliensnek nincs közvetlen olvasási vagy írási joga.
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
  'A hívó saját Saját MYSHIFT-hozzáférését ellenőrzi; más felhasználó adatait nem fedi fel.';

-- A személyes munkaterület külön, explicit aktiválása.
-- A függvény nem fogad user_id paramétert, ezért másik fiók hozzáférése nem adható meg.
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
  'A bejelentkezett felhasználó kizárólag saját Saját MYSHIFT-hozzáférését aktiválja.';
