-- MYSHIFT Céges – engedélyezett, központi főadminisztrátori tranzakciós visszaállítás.
-- Supabase SQL Editor mentési név: MYSHIFT_126_Tranzakcios_ceges_visszaallitas_engedelyezese
-- A belső motor végzi a zárolást, validálást, preflightot, merge-only írást és utóellenőrzést.
-- A wrapper nem ad közvetlen kliensjogot a myshift_private motorhoz.

CREATE OR REPLACE FUNCTION public.myshift_platform_restore_organization_backup(
  p_organization_id uuid,
  p_backup jsonb,
  p_confirmation text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.myshift_is_platform_admin() THEN
    RAISE EXCEPTION 'A céges visszaállítás kizárólag a MYSHIFT platformfőadmin számára engedélyezett.'
      USING ERRCODE = '42501';
  END IF;

  IF p_organization_id IS NULL OR p_backup IS NULL OR p_confirmation IS NULL THEN
    RAISE EXCEPTION 'A vállalkozás, a mentés és a megerősítő kód megadása kötelező.'
      USING ERRCODE = '22023';
  END IF;

  RETURN myshift_private.execute_organization_restore_locked(
    p_organization_id,
    p_backup,
    p_confirmation
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_platform_restore_organization_backup(uuid, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_platform_restore_organization_backup(uuid, jsonb, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.myshift_platform_restore_organization_backup(uuid, jsonb, text) TO authenticated;

COMMENT ON FUNCTION public.myshift_platform_restore_organization_backup(uuid, jsonb, text) IS
'MYSHIFT: kizárólag platformfőadmin által hívható tranzakciós céges visszaállítás. A privát motor minden írás előtt újra validálja a mentést és a teljes előellenőrzést; bármely hiba az egész tranzakciót visszagörgeti.';
