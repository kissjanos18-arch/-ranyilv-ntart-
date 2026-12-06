-- MYSHIFT_172_Ceges_meghivok_oszlop_es_irasjogosultsagainak_szukuletese.sql
-- A token_hash nem kerülhet a böngészőből elérhető authenticated szerepkörhöz.
-- Meghívó létrehozása/elfogadása kizárólag a szerveroldali Edge Function + RPC útvonalon történik.
-- A meglévő SELECT RLS policy továbbra is csak az adott cég aktív adminjainak enged olvasást.
-- A DELETE jogosultság és policy változatlan marad.

REVOKE INSERT, UPDATE ON TABLE public.organization_invitations FROM authenticated;
REVOKE SELECT ON TABLE public.organization_invitations FROM authenticated;

GRANT SELECT (
  id,
  organization_id,
  email,
  role,
  invited_by,
  expires_at,
  accepted_at,
  revoked_at,
  created_at
) ON TABLE public.organization_invitations TO authenticated;
