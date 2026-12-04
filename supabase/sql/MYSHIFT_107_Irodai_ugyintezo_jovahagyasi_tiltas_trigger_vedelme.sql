-- MYSHIFT #107 – Irodai ügyintéző jóváhagyási tiltásának trigger-szintű védelme
-- Az RPC már kizárja az office_admin szerepkört, de közvetlen UPDATE útvonalon
-- a projektfelelősi jogosultság korábban megkerülhette ezt a tiltást.
-- Ez a trigger minden munkaidő-jóváhagyási átmenetnél szerveroldalon blokkolja
-- az aktív irodai ügyintézőt, a projektfelelősi hozzárendeléstől függetlenül.

CREATE OR REPLACE FUNCTION public.myshift_block_office_admin_work_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF OLD.approval_status = 'pending'
     AND NEW.approval_status IN ('approved', 'rejected')
     AND EXISTS (
       SELECT 1
       FROM public.organization_members AS m
       WHERE m.organization_id = OLD.organization_id
         AND m.user_id = (SELECT auth.uid())
         AND m.status = 'active'
         AND m.role = 'office_admin'
     )
  THEN
    RAISE EXCEPTION
      'Az Irodai ügyintéző megtekintheti a munkaidő-bejegyzéseket, de nem hagyhatja jóvá és nem utasíthatja el azokat.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_block_office_admin_work_approval() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.myshift_block_office_admin_work_approval() FROM anon;
GRANT EXECUTE ON FUNCTION public.myshift_block_office_admin_work_approval() TO authenticated;

DROP TRIGGER IF EXISTS myshift_block_office_admin_work_approval
  ON public.organization_work_entries;

CREATE TRIGGER myshift_block_office_admin_work_approval
BEFORE UPDATE OF approval_status
ON public.organization_work_entries
FOR EACH ROW
EXECUTE FUNCTION public.myshift_block_office_admin_work_approval();
