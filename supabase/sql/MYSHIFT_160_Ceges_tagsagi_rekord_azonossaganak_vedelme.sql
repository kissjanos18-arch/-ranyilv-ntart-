-- MYSHIFT_160_Ceges_tagsagi_rekord_azonossaganak_vedelme.sql
-- A céges adminisztrátori UPDATE nem ruházhat át tagsági rekordot másik
-- felhasználóra vagy másik szervezetre, és nem módosíthatja a rekordazonosítót.

CREATE OR REPLACE FUNCTION public.myshift_guard_org_member_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF public.myshift_is_organization_restore_context(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.organization_id IS DISTINCT FROM NEW.organization_id
     OR OLD.user_id IS DISTINCT FROM NEW.user_id
  THEN
    RAISE EXCEPTION
      'A céges tagság rekordazonosítója, szervezete és felhasználója nem módosítható.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.myshift_guard_org_member_identity()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_guard_org_member_identity
  ON public.organization_members;

CREATE TRIGGER myshift_guard_org_member_identity
BEFORE UPDATE OF id, organization_id, user_id
ON public.organization_members
FOR EACH ROW
EXECUTE FUNCTION public.myshift_guard_org_member_identity();
