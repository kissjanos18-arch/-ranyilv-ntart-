# MYSHIFT JOB FILE repository/live-schema comparison – 2026-12-10

Kizárólag read-only összehasonlítás. Nem történt DDL, DML, policy-, grant-, Storage- vagy migration-history módosítás.

## Rövid eredmény

A repositoryban megtalálható a teljes JOB FILE migráció:

`supabase/migrations/20261206220000_myshift_201_company_job_file.sql`

A Supabase `list_migrations` eredményében ez a verzió és migrációnév nem szerepel. A live adatbázisban viszont a migráció fő objektumai ténylegesen léteznek. Ez **migration tracking driftre** utal: a sémaobjektumok telepítve vannak, de a Supabase migration history nem tartalmazza a megfelelő rekordot.

## Ellenőrzött egyezések

- `public.organization_job_files` és `public.organization_job_folders` táblák léteznek, RLS engedélyezett.
- A migrációban meghatározott FK-k, CHECK constraint-ek, storage_path formátum-ellenőrzés és indexek megtalálhatók a live sémában.
- A JOB FILE táblák négy-négy policy-ja és a Storage objektumok három policy-ja megtalálható.
- A `myshift-job-files` bucket privát (`public=false`), 25 MiB limitű, 13 engedélyezett MIME típussal.
- A `myshift_guard_job_file_identity` trigger aktív.
- A `myshift_seed_company_job_file_folders` trigger aktív az `organization_projects` táblán.
- A migráció által hozzáadott `organization_projects.default_hours` és `bonus_percent` oszlopok a live adatbázisban léteznek, numeric típussal és 8 / 0 alapértékkel.

## Korlátok és nyitott kérdések

A fő sémaelemek egyezése erős bizonyíték arra, hogy a migráció tartalma korábban alkalmazva lett, de a mostani összehasonlítás nem hasonlította össze minden függvénydefiníció teljes szövegét, az összes policy teljes kifejezését, a bucket MIME lista minden elemét és a kapcsolódó későbbi módosításokat.

A hiányzó migration-history bejegyzést nem szabad vakon `INSERT`-tel pótolni, és a migrációt nem szabad újra lefuttatni. Előbb teljes, verziózott schema-diff és annak megállapítása kell, hogy a live objektumokat pontosan mely SQL-források hozták létre, illetve volt-e azóta módosítás.

## Biztonsági megállapítások

- A privát bucket és a három UUID-szegmensű objektumútvonal-ellenőrzés megvan.
- A Storage SELECT csak olyan fájlmetaadathoz ad hozzáférést, amelynek projektjogosultságát a helper ellenőrzi.
- A feltöltési policy az aktuális felhasználóhoz köti az uploader mezőt és a fájlmetaadat storage_path értékét.
- A metaadat-identity trigger a fájlazonosítót, szervezetet, projektet, feltöltőt, útvonalat és fájljellemzőket védi; a tartalomjegyzet szerkesztését note típusra korlátozza.
- A repository/live összevetés során nem találtam bizonyított eltérést a fenti fő objektumok között. Ez nem helyettesíti a szerepkörös API-integrációs teszteket.

## Következő lépések

1. A JOB FILE migráció teljes definíciós diffje: policy-k, triggerfüggvények, bucket MIME lista, grants és későbbi ALTER-ek.
2. A tracking drift eredetének feltárása; semmilyen automatikus migration-history javítás.
3. Negatív tesztek különböző céges szerepkörökkel, projektváltással és lejárt/érvénytelen aláírt URL-ekkel.
4. Folytatás a SAJÁT alkalmazás tárhely-kulcsainak és dinamikus storage útvonalainak teljes leltárával.

## Auth beállítás

A felhasználó kérésére a leaked-password protection témát a további vizsgálatból kihagyjuk. A beállítás változatlanul kikapcsolt marad; nem ellenőriztem újra és nem módosítottam.
