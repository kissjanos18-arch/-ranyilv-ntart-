-- MYSHIFT_158_Ceges_meghivok_kozvetlen_irasanak_tiltasa.sql
-- A meghívók létrehozása és elfogadása kizárólag a szerveroldali, ellenőrzött RPC-folyamaton keresztül történhet.
-- A meglévő DELETE jogosultság megmarad, így a céges adminok továbbra is törölhetik/visszavonhatják a függő meghívókat.

DROP POLICY IF EXISTS "MYSHIFT: admin hozhat létre meghívást"
  ON public.organization_invitations;

DROP POLICY IF EXISTS "MYSHIFT: admin módosíthat meghívást"
  ON public.organization_invitations;
