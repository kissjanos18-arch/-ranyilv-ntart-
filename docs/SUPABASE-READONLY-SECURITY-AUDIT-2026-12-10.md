# MYSHIFT Supabase jogosultsági ellenőrzés – read-only állapotfelvétel

Ellenőrzés dátuma: 2026-12-10  
Projekt: `xhyhubjhpcnhnolbeguj`  
Környezet: élő Supabase projekt, kizárólag SELECT/metadata lekérdezések; séma, policy, adat és jogosultság nem módosult.

## 1. SAJÁT felhasználói adatok

A `public.myshift_user_data` táblán RLS aktív. Négy policy található:

- SELECT: `auth.uid() = user_id`
- INSERT: `auth.uid() = user_id` a `WITH CHECK` feltételben
- UPDATE: a `USING` és `WITH CHECK` is `auth.uid() = user_id`
- DELETE: `auth.uid() = user_id`

Az `authenticated` szerepkörnek mind a négy művelethez van táblaszintű joga, de a sorhozzáférést a fenti RLS-feltételek korlátozzák. A vizsgált szabályok nem engednek másik felhasználó rekordjára átírni vagy hozzáférni.

## 2. Platformadmin táblák

A `myshift_platform_admins` és `myshift_platform_user_ids` táblákon RLS aktív, de nincs kliensoldali policy. Az `authenticated` szerepkörnek közvetlen SELECT/INSERT/UPDATE/DELETE táblajoga sincs. Ez összhangban van azzal a modellel, hogy a platformadmin jogosultságot ellenőrzött adatbázis-függvények kezelik, nem közvetlen kliensoldali táblaműveletek.

## 2/A. Platformadmin kapu – közvetlen live ellenőrzés

A platformadmin ellenőrzés központi helperét, a `public.myshift_is_platform_admin()` függvényt külön is lekérdeztem a live katalógusból:

- `SECURITY DEFINER`, explicit üres `search_path`;
- `anon EXECUTE = false`, `authenticated EXECUTE = true`;
- a függvény kizárólag azt ellenőrzi, hogy az aktuális `auth.uid()` szerepel-e a `public.myshift_platform_admins.user_id` mezőben;
- a `myshift_platform_admins` és `myshift_platform_user_ids` táblákon RLS aktív, nincs kliensoldali policy, és sem az `anon`, sem az `authenticated` szerepkörnek nincs közvetlen SELECT joga.

Ez a live adatbázis-szintű jogosultsági kaput és a közvetlen táblaolvasás tiltását igazolja. A platform-admin fiókkal végzett pozitív, illetve nem admin fiókkal végzett tényleges API 403/üres-hozzáférés negatív teszt ettől még hátravan; a read-only katalógusvizsgálat nem helyettesíti a két valós Auth-sessiont.

## 3. SECURITY DEFINER függvények – összesített leltár

A vizsgált `public` és `private` sémákban:

| Séma | SECURITY DEFINER | anon EXECUTE | authenticated EXECUTE | Explicit search_path |
|---|---:|---:|---:|---:|
| public | 82 | 0 | 47 | 81 |
| private | 7 | 1 | 4 | 7 |

A 81 publikus függvény explicit üres `search_path` beállítást használ. Az egyetlen eltérő publikus függvény a `public.rls_auto_enable()`, amely `search_path = pg_catalog` beállítással fut; ez szűkített, rendszerkatalógusra korlátozott útvonal, nem hiányzó védelem.

A 47 authenticated által hívható publikus SECURITY DEFINER függvényt nem szabad egyetlen általános szabállyal visszavonni. Egyenkénti funkcionális és jogosultsági felülvizsgálat szükséges. A már célzottan ellenőrzött platformadmin RPC-k a függvény elején `auth.uid()`/platformadmin kaput alkalmaznak, vagy a `myshift_is_platform_admin()` ellenőrzésre támaszkodnak.

A `private` séma esetében az `anon` szerepkörnek nincs USAGE joga, ezért az egy anon EXECUTE joggal rendelkező függvény nem válik anon számára közvetlenül elérhető privát API-végponttá. Ez a függvény a `private.myshift_api_pre_request()`: `auth.uid()` hiányában azonnal visszatér, hitelesített felhasználónál pedig a törölt/felfüggesztett fiókot blokkolja. A `private` sémán az authenticated szerepkörnek van USAGE joga; a négy authenticated által hívható privát SECURITY DEFINER függvény külön vizsgálata alapján:
- `myshift_can_access_shift_assignment`: aktív tagságot és célfelhasználó-csoportot/engedélyezett szerepkört ellenőriz;
- `myshift_is_group_leader_for_historical_member`: a bejelentkezett csoportvezető és a célfelhasználó közös, aktív szervezeti/csoportkapcsolatát ellenőrzi;
- `myshift_storage_account_active`: az aktuális `auth.uid()` fiókjának törölt/felfüggesztett állapotát ellenőrzi;
- `myshift_api_pre_request`: a hitelesített kérés fiókállapotát ellenőrzi.

A PostgREST `db_pre_request` beállítását most külön, read-only katalóguslekérdezéssel is ellenőriztem. A `pg_db_role_setting` szerint az `authenticator` szerepkör globális beállítása: `pgrst.db_pre_request=private.myshift_api_pre_request` (`setdatabase=0`). A függvény tényleges definíciója is ellenőrzött: `SECURITY DEFINER`, üres `search_path`, `auth.uid()` alapján keresi az Auth-fiókot, és a hiányzó, törölt vagy aktívan tiltott fiókot `PGRST` 403 hibával elutasítja; az anon és service-role kéréseket külön kezeli. Tehát a hook adatbázis-szerepkör szintű konfigurációja igazolt. A különböző valós JWT-kkel végzett végponttól végpontig tartó negatív teszt ettől még hátravan.

## 4. JOB FILE migration tracking drift

A live adatbázisban korábban ellenőrzött JOB FILE táblák és Storage policyk léteznek, de a `supabase_migrations.schema_migrations` listában nincs `company_job_file` nevű migration, és a `20261206220000%` verziótartományban sincs bejegyzés. A jelenlegi migration lista utolsó elemei között sem található ilyen nevű migration.

Ez migration tracking driftre utalhat: a live objektumok létrejöhettek SQL Editorból vagy más, nem a migration trackinget frissítő úton. Ez önmagában nem bizonyítja, hogy az objektumok hibásak vagy hiányoznak. A driftet külön, kontrollált schema-diff és migration-rekonstrukció nélkül nem szabad automatikusan „kijavítani”, és a live sémához nem szabad vakon újra lefuttatni a migrationt.

## 5. Következő ellenőrzések

1. A PostgREST pre-request hook `authenticator` szerepkörön beállított konfigurációja read-only adatbázis-lekérdezéssel igazolt; a valós JWT-s negatív integrációs teszt még hátravan.
2. A 47 authenticated által hívható publikus SECURITY DEFINER függvény célzott csoportos áttekintése, különösen a platformadmin, backup/restore és szervezeti adat-hozzáférési függvények.
3. A JOB FILE live objektumok és a repository SQL-forrás közötti schema-diff elkészítése; csak ezután lehet biztonságos migration tracking-helyreállítást tervezni.
4. A jelszókompromittáltság elleni védelem korábbi figyelmeztetésének külön Auth-beállítási ellenőrzése.

**Változtatás nem történt.** Ez a dokumentum megfigyelési pillanatkép, nem telepítési migration, és nem jogosultság-módosítás.


## 2/B. CÉGES jogosultságok – runtime fogyasztás ellenőrzése

A kliensoldali policy-modulok betöltését és tényleges fogyasztását is ellenőriztem:

- `apps/ceges/index.html` a közös `company-membership-policy.js` modult a `company-permissions.js` előtt tölti be.
- A `company-permissions.js` a közös tagsági policy aktív tagságot vizsgáló függvényeit ténylegesen használja a munkaidő-jóváhagyási, módosításkérelem- és projektjogosultsági döntéseknél.
- A CÉGES munkaterület szervezetváltásakor a `myshiftCompanyVerifyActiveAccess()` külön, szerveroldali tagsági rekordból ellenőrzi az `active` státuszt; nem aktív tagság esetén lezárja a munkaterületet.
- A módosítási napló panel megjelenítését a runtime az admin/owner szerepkörhöz köti, de ezt a szervezet kiválasztása előtt lefutó aktív-tagság ellenőrzés előzi meg.

A közös policy UI-gating; a tényleges adatvédelmet továbbra is az adatbázis RLS/RPC/Edge Function szabályai adják. Ezért a kód- és policytesztek zöld eredménye nem helyettesíti a valós worker, company owner és platform-admin Auth-sessionnel végzett pozitív/negatív acceptance tesztet.


## 2/C. CÉGES RLS helper függvények – live katalógusellenőrzés

Read-only lekérdezéssel ellenőriztem a céges RLS által használt jogosultsági helper függvények definícióit is:

- `myshift_is_org_manager`: csak aktív tagsággal rendelkező `admin`, `company_admin`, `company_owner` vagy kifejezetten `company_owner=true` jogosultságú tagot fogad el.
- `myshift_is_org_owner`: csak aktív `company_owner` szerepkört vagy explicit owner jogosultságot fogad el.
- `myshift_is_org_admin`: csak aktív `admin` szerepkört fogad el.
- `myshift_is_active_org_member`: a célfelhasználónak aktív tagsággal kell rendelkeznie a szervezetben; a hívó vagy saját tagként, vagy aktív szervezeti managerként igazolhatja a lekérdezést.
- `myshift_is_group_leader_for_work_entry`: az aktív csoportvezetőt és az aktív, azonos szervezet/csoport tagját is ellenőrzi, és nem engedi a saját bejegyzés jóváhagyását.
- `myshift_is_project_manager`: aktív szervezeti tagságot és konkrét projekt-manager hozzárendelést követel.

Mind a hat függvény `SECURITY DEFINER` és explicit üres `search_path` beállítással fut. A live RLS policy-leltárban a szervezeti auditnapló olvasása aktív manager/owner helperhez, a munkaidő-bejegyzések olvasása pedig saját aktív tagsághoz vagy a megfelelő aktív manager/owner/admin/accountant/projektvezető helperhez kötött.

Ez a live adatbázisban tárolt definíciók és policy-k statikus ellenőrzése; nem hajtottam végre INSERT/UPDATE/DELETE műveletet, és nem teszteltem valós JWT-ket. A tényleges szerepkörös acceptance tesztek továbbra is nyitott kiadási kapuk.


## 2/D. Dolgozói privát megjegyzés – oszlopszintű védelem és saját RPC

A `organization_work_entries` táblán az `authenticated` szerepkörnek nincs teljes táblaszintű SELECT joga; az olvasható oszlopokat külön, oszlopszintű GRANT határozza meg. A live katalógusban 18 oszlopból 17 olvasható, a `note` oszlop szándékosan nem.

A CÉGES runtime lekérdezéseit is ellenőriztem: a munkaidő-lista, naptár, kimutatások és dolgozói nézetek explicit oszloplistát kérnek, nem használnak `select("*")`-t a táblán. A saját bejegyzés szerkesztése a megjegyzést külön RPC-n kéri le.

A live `public.myshift_get_own_work_entry_note(uuid)` függvény:
- `SECURITY DEFINER`, explicit üres `search_path`;
- `anon EXECUTE = false`, `authenticated EXECUTE = true`;
- csak hitelesített hívót fogad;
- kizárólag a hívó saját `user_id`-jához tartozó bejegyzést olvassa;
- az aktív szervezeti tagságot is ellenőrzi;
- más felhasználó bejegyzésénél „not found or access denied” hibát ad.

Ez a live oszlopszintű adatvédelmet és a saját megjegyzés RPC-útvonalát támasztja alá. Nem módosítottam jogosultságot vagy adatot. A valós JWT-s szerepkörteszt ettől még hátravan.


## 2/E. KÖZPONTI platform-RPC teljes név szerinti kapuellenőrzés

A live adatbázisban név szerint lekérdeztem az összes `public.myshift_platform_%` függvényt. A találat 13 publikus RPC volt:

- dashboard statisztika;
- szervezeti áttekintés és tagsági áttekintés;
- felhasználói áttekintés;
- szervezeti audit-áttekintés;
- céges backup export, validálás, ütközéselemzés és restore-előellenőrzés;
- céges backup visszaállítása;
- cégnév módosítása;
- céges tagsági szerepkör módosítása e-mail vagy user ID alapján.

Mind a 13 függvény:
- `SECURITY DEFINER`;
- explicit üres `search_path`;
- `anon EXECUTE = false`;
- `authenticated EXECUTE = true`;
- a függvénydefinícióban hivatkozik a `myshift_is_platform_admin()` kapura.

Ahol adatot olvasó vagy módosító művelet történik, a platformadmin-ellenőrzés a művelet előtt fut. A restore/export/analyze útvonalakon az explicit `auth.uid() IS NULL` ellenőrzés is szerepel; a többi függvény a `myshift_is_platform_admin()` helperre támaszkodik, amely az aktuális Auth-felhasználó platformadmin-tagságát ellenőrzi.

Ez a 13 RPC teljes, név szerinti live katalógusleltára és statikus definícióvizsgálata. Nem futtattam őket éles adaton, nem módosítottam céges rekordot, szerepkört, backupot vagy konfigurációt. A nem admin JWT-vel elvárt 403, illetve platformadmin JWT-vel végzett engedélyezett olvasási/műveleti acceptance próba továbbra is külön kiadási kapu.
