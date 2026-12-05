-- MYSHIFT #120 – Tranzakcióhoz kötött, belső visszaállítási kontextus
-- Supabase SQL Editor mentési név: MYSHIFT_120_Tranzakciohoz_kotott_visszaallitasi_kontextus
-- Előkészítő infrastruktúra: önmagában nem kapcsol ki triggert és nem állít vissza adatot.
-- A későbbi, platformfőadmin által védett visszaállító RPC ugyanabban a tranzakcióban
-- hozhat létre kontextusrekordot; a triggerek csak erre a backend + tranzakció +
-- szervezet + bejelentkezett főadmin kombinációra támaszkodhatnak.

CREATE SCHEMA IF NOT EXISTS myshift_private;

REVOKE ALL ON SCHEMA myshift_private FROM PUBLIC;
REVOKE ALL ON SCHEMA myshift_private FROM anon;
REVOKE ALL ON SCHEMA myshift_private FROM authenticated;

CREATE TABLE IF NOT EXISTS myshift_private.organization_restore_context (
  backend_pid integer NOT NULL,
  transaction_id bigint NOT NULL,
  organization_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (backend_pid, transaction_id, organization_id)
);

ALTER TABLE myshift_private.organization_restore_context ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE myshift_private.organization_restore_context FROM PUBLIC;
REVOKE ALL ON TABLE myshift_private.organization_restore_context FROM anon;
REVOKE ALL ON TABLE myshift_private.organization_restore_context FROM authenticated;

CREATE OR REPLACE FUNCTION public.myshift_is_organization_restore_context(
  p_organization_id uuid
)
RETURNS boolean
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    auth.uid() IS NOT NULL
    AND public.myshift_is_platform_admin()
    AND EXISTS (
      SELECT 1
      FROM myshift_private.organization_restore_context AS context
      WHERE context.backend_pid = pg_catalog.pg_backend_pid()
        AND context.transaction_id = pg_catalog.txid_current()
        AND context.organization_id = p_organization_id
        AND context.actor_user_id = auth.uid()
    );
$function$;

REVOKE ALL ON FUNCTION public.myshift_is_organization_restore_context(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_is_organization_restore_context(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.myshift_is_organization_restore_context(uuid) FROM authenticated;

COMMENT ON SCHEMA myshift_private IS
'MYSHIFT belső, közvetlen kliens-hozzáférés nélküli adatbázis-infrastruktúra.';

COMMENT ON TABLE myshift_private.organization_restore_context IS
'Tranzakcióhoz és adatbázis-kapcsolathoz kötött belső visszaállítási jelölő. Kizárólag későbbi, SECURITY DEFINER platformfőadmin RPC írhatja; közvetlen kliens-hozzáférés nincs.';

COMMENT ON FUNCTION public.myshift_is_organization_restore_context(uuid) IS
'Igaz értéket kizárólag az aktuális adatbázis-kapcsolat és tranzakció, az adott szervezet, valamint az aktuális platformfőadmin számára létrehozott belső kontextus esetén ad. Nem kapcsol ki triggert és nem végez visszaállítást.';
