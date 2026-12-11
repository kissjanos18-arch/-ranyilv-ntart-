# MYSHIFT PostgREST pre-request hook és Auth konfiguráció – 2026-12-10

Ez a kiegészítés kizárólag read-only Supabase katalógus- és projekt-ellenőrzésekből készült. Nem módosított adatot, jogosultságot, Auth-beállítást vagy projektkonfigurációt.

## PostgREST db_pre_request

A korábbi ellenőrzésben az aktuális SQL-munkamenetben a `current_setting('pgrst.db_pre_request', true)` NULL értéket adott. Ez önmagában nem mutatja a PostgREST authenticator szerepkörének induláskori konfigurációját.

A `pg_db_role_setting` katalógus célzott lekérdezése a következőt találta:

- Hatókör: minden adatbázis (`ALL_DATABASES`)
- Szerepkör: `authenticator`
- Beállítás: `pgrst.db_pre_request=private.myshift_api_pre_request`

Következtetés: a PostgREST pre-request hook konfigurációja adatbázis-szinten az `authenticator` szerepkörre be van állítva. A korábbi NULL session-eredményt ezért nem szabad a hook hiányaként értelmezni.

A korábbi függvényvizsgálat alapján a `private.myshift_api_pre_request()` SECURITY DEFINER függvény, üres search_path beállítással; a private séma USAGE jogosultsága authenticated számára engedélyezett, anon számára nem. A függvény a hitelesített felhasználó fiókállapotát ellenőrzi, és hiányzó auth.uid() esetén korán visszatér. A hook pontos HTTP-végpontokon való futását és hibakezelési viselkedését még integrációs tesztben kell igazolni.

## Auth leaked-password védelem

A Supabase Security Advisor továbbra is ezt jelzi:

- `auth_leaked_password_protection`: warning
- Leírás: a kiszivárgott/jelszókompromittálódás elleni védelem jelenleg ki van kapcsolva.
- Ajánlott dokumentáció: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

Ez valós, fennmaradó konfigurációs hiányosság. A beállítást nem változtattam meg; az Auth konfiguráció módosítása előtt külön jóváhagyás szükséges.

## Biztonsági advisor – értelmezés

A Security Advisor továbbra is 47 authenticated SECURITY DEFINER RPC figyelmeztetést jelez. Ezeket a korábbi célzott audit külön-külön vizsgálta; a figyelmeztetés a hívhatóságot jelzi, nem önmagában bizonyított jogosultsági rést. Blanket REVOKE nem történt és nem javasolt.

## Állapot

- PostgREST pre-request hook: konfigurációs katalógus alapján beállítva az authenticator szerepkörre.
- Auth leaked-password protection: kikapcsolt, nyitott teendő.
- SECURITY DEFINER: 47 figyelmeztetés, célzott audit elkészült; negatív integrációs tesztek még szükségesek.
- Live Supabase: változatlan, kizárólag olvasás történt.
- Következő: a JOB FILE migration tracking és repository SQL források összevetése a live schema objektumaival; majd a SAJÁT tárhelynévterezés teljes kulcs- és migrációs auditja.
