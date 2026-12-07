-- MYSHIFT 202 – Céges vezetési bejegyzés törlésekor a becsült kilométeróra korrekciója
-- Supabase SQL Editor mentési név: MYSHIFT_202_Ceges_vezetes_torles_kilometerora_korrekcio
--
-- A jármű aktuális óraállása a megadott kezdő óraállás és a rögzített utak
-- kilométereinek összege. Saját vezetési rekord kézi törlésekor a rekord
-- kilométerét vissza kell vezetni, különben a becsült óraállás túl magas marad.
--
-- Nem korrigálunk fiók-/szervezet-törlésből eredő kaszkád törléskor,
-- illetve a platform-visszaállítás tranzakciós kontextusában.

CREATE OR REPLACE FUNCTION public.myshift_company_reverse_deleted_drive_km()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF OLD.vehicle_id IS NULL THEN
    RETURN OLD;
  END IF;

  -- A visszaállításkor visszatöltött adatok törlése ne okozzon mellékhatást.
  IF public.myshift_is_organization_restore_context(OLD.organization_id) THEN
    RETURN OLD;
  END IF;

  -- Csak a bejelentkezett tulajdonos saját, közvetlen törlését korrigáljuk.
  -- Kaszkád törlés (pl. fiók vagy szervezet törlése) nem változtathatja meg
  -- a jármű utolsó ismert óraállását.
  IF (SELECT auth.uid()) IS DISTINCT FROM OLD.user_id THEN
    RETURN OLD;
  END IF;

  UPDATE public.organization_vehicles
     SET current_odometer_km = GREATEST(
           0,
           COALESCE(current_odometer_km, 0) - ROUND(COALESCE(OLD.km, 0), 1)
         ),
         updated_at = pg_catalog.now()
   WHERE id = OLD.vehicle_id
     AND organization_id = OLD.organization_id;

  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION public.myshift_company_reverse_deleted_drive_km()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS organization_drives_reverse_deleted_km
  ON public.organization_drives;

CREATE TRIGGER organization_drives_reverse_deleted_km
AFTER DELETE ON public.organization_drives
FOR EACH ROW
EXECUTE FUNCTION public.myshift_company_reverse_deleted_drive_km();

COMMENT ON FUNCTION public.myshift_company_reverse_deleted_drive_km() IS
  'Saját, közvetlen céges vezetési rekord törlésekor visszavezeti annak kilométerét a kapcsolódó jármű becsült óraállásából; kaszkád törlést és visszaállítást kihagy.';
