-- MYSHIFT #197 – A céges jóváhagyási beállítás közvetlen UPDATE útjának lezárása
--
-- A work_approval_required mezőt kizárólag a
-- myshift_set_org_work_approval_required() SECURITY DEFINER RPC módosíthatja.
-- A Cégvezető jogosultságát ez a függvény ellenőrzi.
--
-- A szervezeti név módosítása szintén külön, platformadmin-ellenőrzött
-- SECURITY DEFINER RPC-n keresztül történik; a kliens nem használ közvetlen
-- UPDATE műveletet az organizations táblán.

DROP POLICY IF EXISTS "MYSHIFT: csak admin módosíthatja a céget"
  ON public.organizations;

-- A táblaszintű és a korábban kiosztott oszlopszintű UPDATE-jogot is
-- visszavonjuk. A táblaszintű REVOKE önmagában nem törli az explicit
-- oszlopszintű jogosultságokat.
REVOKE UPDATE ON TABLE public.organizations
  FROM PUBLIC, anon, authenticated;

REVOKE UPDATE (
  id,
  organization_id,
  created_at,
  created_by,
  name,
  slug,
  updated_at,
  work_approval_required
) ON TABLE public.organizations
  FROM PUBLIC, anon, authenticated;
