-- MYSHIFT 210: a személyes munkaterület-hozzáférés elkülönített alapja.
-- A meglévő fiókok hozzáférését megőrizzük; az új fiók a bejelentkezés után
-- kizárólag a saját, szerveroldali aktiváló RPC-jével kaphat személyes hozzáférést.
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
