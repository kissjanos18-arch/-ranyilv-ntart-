-- MYSHIFT #111 – Függő céges meghívók duplikációvédelme
-- Supabase SQL Editor mentési név: MYSHIFT_111_Fuggoben_levo_ceges_meghivok_duplikacio_vedelme
--
-- Egy cégen belül ugyanahhoz az e-mail-címhez egyszerre csak egy érvényes,
-- függő meghívó tartozhat. A trigger tranzakciós advisory lockkal védi a
-- párhuzamos meghíváskéréseket is. A korábban létrejött sorokat nem módosítja.

CREATE OR REPLACE FUNCTION public.myshift_prevent_duplicate_pending_company_invitation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text;
BEGIN
  v_email := pg_catalog.lower(pg_catalog.btrim(NEW.email));

  -- Azonos cég + normalizált e-mail cím ugyanazt a tranzakciós zárat kapja.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      NEW.organization_id::text || ':' || v_email,
      0
    )
  );

  IF EXISTS (
    SELECT 1
    FROM public.organization_invitations i
    WHERE i.organization_id = NEW.organization_id
      AND pg_catalog.lower(pg_catalog.btrim(i.email)) = v_email
      AND i.accepted_at IS NULL
      AND i.revoked_at IS NULL
      AND i.expires_at > pg_catalog.now()
  ) THEN
    RAISE EXCEPTION
      'Ehhez az e-mail-címhez már van érvényes, függő meghívó ebben a cégben.'
      USING
        ERRCODE = '23505',
        CONSTRAINT = 'myshift_one_pending_company_invitation_per_email';
  END IF;

  NEW.email := v_email;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_prevent_duplicate_pending_company_invitation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS myshift_prevent_duplicate_pending_company_invitation
  ON public.organization_invitations;

CREATE TRIGGER myshift_prevent_duplicate_pending_company_invitation
BEFORE INSERT ON public.organization_invitations
FOR EACH ROW
EXECUTE FUNCTION public.myshift_prevent_duplicate_pending_company_invitation();

COMMENT ON FUNCTION public.myshift_prevent_duplicate_pending_company_invitation() IS
'MYSHIFT: egy cégen belül egy e-mail-címhez egyszerre csak egy nem lejárt, el nem fogadott és vissza nem vont meghívás tartozhat; párhuzamos beszúrás ellen tranzakciós advisory lock védi.';
