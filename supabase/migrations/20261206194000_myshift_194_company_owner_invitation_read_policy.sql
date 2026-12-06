-- MYSHIFT 194: A Cégvezető a meghívólistát is olvashatja.
-- A visszavonási RPC már ellenőrzi a Cégvezetői jogosultságot; az RLS SELECT
-- policy-t ehhez igazítjuk. A DELETE policy változatlanul manager-only marad,
-- mert a felület visszavonáshoz a védett RPC-t használja.

DROP POLICY IF EXISTS "MYSHIFT: admin olvashatja a meghívásokat"
ON public.organization_invitations;

CREATE POLICY "MYSHIFT: admin es cegvezeto olvashatja a meghivasokat"
ON public.organization_invitations
FOR SELECT
TO authenticated
USING (
  public.myshift_is_org_manager(organization_id)
  OR public.myshift_is_org_owner(organization_id)
);
