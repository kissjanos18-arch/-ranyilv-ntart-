# MYSHIFT KÖZPONTI

Önálló platform-admin PWA külön `index.html` belépési ponttal, saját `central.js` alkalmazásmodullal, `central-access-policy.js` jogosultsági szabályréteggel, manifesttel és Service Workerrel. A központi felület a platform-felhasználók, vállalkozások, tagságok, meghívások és rendszeráttekintés kezelésére szolgál.

A platform-főadmin jogosultság külön marad a céges szerepköröktől, és minden érzékeny művelet szerveroldali ellenőrzést igényel. A külön belépési pont és cache-névtér a forráskód- és PWA-határt biztosítja; az azonos origin alatti útvonalak önmagukban nem jelentenek böngészőszintű localStorage/IndexedDB biztonsági izolációt. A teljes kiadási készültséghez még szükséges a dinamikus admin-munkafolyamatok böngészős, több szerepkörös elfogadási tesztje és a végső integrációs regresszió.

Részletes követelmények: `docs/MYSHIFT_HAROM_ONALLO_ALKALMAZAS_SZETVALASZTASI_TERV.md`.
## Külön platform-admin hozzáférési szabályréteg

A központi platform-admin felület kliensoldali belépési szabályai az `central-access-policy.js` fájlba kerültek. A `central.js` ezt használja:
- a közös runtime aktuális Auth-revíziója és felhasználóazonosítója alapján fogadja el a jogosultságellenőrzési választ;
- a `myshift_is_platform_admin` RPC esetén kizárólag a pontos `true` eredményt tekinti engedélyezőnek;
- a régi vagy elavult session eseményeket elutasítja.

A policy külön tesztmátrixa a `central-access-policy.test.js` fájlban található, és a három-PWA CI workflow futtatja. Ez kizárólag a központi felület kliensoldali kapuja: a platform-admin RPC és minden érzékeny szerveroldali művelet saját jogosultság-ellenőrzése változatlanul kötelező. Jogosultság hiányában a központi felület lezár, de a közös Auth-session nem kerül kijelentkeztetésre.

## Központi fiókkezelési szabályréteg

A platform-felhasználói kártyák felfüggesztés/visszaállítás műveletének megjelenítési döntése a `central-access-policy.js` modulba került. A platform-admin fiókok és a törölt fiókok nem kapnak kliensoldali műveleti gombot; a felfüggesztett fiók visszaállítási, az egyéb kezelhető fiók felfüggesztési műveletet kap.

Ez kizárólag a központi felület következetes megjelenítési szabálya. A `manage-platform-user-account` Edge Functionnek továbbra is önállóan kell ellenőriznie a hívó platform-admin jogosultságát, a célfiók állapotát és a tiltott célfiókokat; a kliensoldali gomb elrejtése nem biztonsági határ.

## Elkészült központi vállalkozáslista

- A vállalkozáskártyák külön megjelenítik a szervezeti azonosítót és az aktív tagsági állapotot.
- A lenyitható összesítő megmutatja az összes tagsági rekord, az aktív tagság és a függő meghívás számát.
- A kártya a `myshift_platform_organizations_overview` RPC meglévő mezőit használja; új adatbázismezőt vagy jogosultságot nem vezet be.
- Egyéni tagsági adatok továbbra is a felhasználói áttekintésből érhetők el.
- A részletes, teljes körű futásidejű teszt a közös regressziós tesztkörben történik.

## Központi meghívás-áttekintő

- Új Meghívások munkaterület került a központi navigációba.
- A nézet a meglévő `myshift_platform_users_overview` RPC felhasználói rekordjaiból gyűjti össze a meghívásokat.
- Szűrés állapot szerint: függőben, elfogadva, lejárt, visszavonva és ismeretlen.
- Keresés a megjelenített cégnév és e-mail alapján; a lista elemszámot és üres találati állapotot is jelez.
- A meghívásokat a kapcsolódó felhasználó és lejárati dátum mellett mutatja.
- Ez jelenleg csak áttekintő felület; meghívás-visszavonási vagy újraküldési műveletet nem tesz elérhetővé.
- A lekérés a meglévő admin session- és generációellenőrzéshez kötött; kijelentkezéskor a lista ürül és a függő lekérés érvénytelenedik.

## Központi PWA önálló telepítési és gyorsítótár-rétege

- A központi alkalmazás saját `service-worker.js` fájlt és `myshift-kozponti-pwa-` cache-prefixet használ.
- A Service Worker az alkalmazás saját shelljét, a közös Supabase runtime-ot és a CDN-függőségeket kezeli; a Supabase API-forgalmat nem gyorsítótárazza.
- A cache-frissítés kizárólag a központi prefix korábbi verzióit törli, a SAJÁT és CÉGES PWA cache-eihez nem nyúl.
- A shell precache-listája csak a ténylegesen létező központi fájlokat tartalmazza.
- A központi fejléc saját MYSHIFT logót és ikont használ.
- A PWA manifest saját start URL-lel és scope-pal rendelkezik.
- Ez a telepítési/gyorsítótár-réteg nem bizonyítja önmagában a teljes alkalmazáskód vagy az adatbázis teljes izolációját; a böngészős offline és telepítési teszt még hátravan.

## Központi hitelesítési újraellenőrzés

- A közös runtime Auth-eseménynevet és növekvő session-revíziót továbbít a feliratkozóknak.
- A központi alkalmazás az új bejelentkezési, tokenfrissítési és felhasználófrissítési eseményeknél ismét meghívja a `myshift_is_platform_admin` ellenőrzést.
- Az új ellenőrzés érvényteleníti a korábban indult központi adatlekéréseket és jogosultságellenőrzéseket.
- Ez kliensoldali védelem; a platform RPC-k és az érzékeny műveletek szerveroldali jogosultsági ellenőrzése továbbra is kötelező.


## Helyi böngészőtárhely audit (30.1.23)

A központi PWA vizsgált `index.html` belépési fájljában nem találtunk közvetlen `localStorage`, `sessionStorage` vagy `indexedDB.open()` használatot. A központi felület platform-admin jogosultságát a szerveroldali `myshift_is_platform_admin` ellenőrzésre alapozza; helyi böngészőkulcs nem tekinthető jogosultsági forrásnak.

A teljes központi modul- és dinamikus betöltési lánc auditja még szükséges, mielőtt végleges kijelentést teszünk az alkalmazás teljes tárhelyhasználatáról. Ha később helyi preferencia vagy cache kerül be, annak cél-névtere `myshift_kozponti_*` legyen.

A böngészőtárhely-névterek nem jelentenek biztonsági izolációt azonos originen futó PWA-k között. A platform-admin műveleteket továbbra is szerveroldali jogosultság-ellenőrzésnek kell védenie.


## Központi jogosultság megtagadása és a közös Auth-session (30.1.25)

A központi PWA korábban a `myshift_is_platform_admin` RPC `false` eredménye esetén meghívta a közös runtime `signOut()` metódusát. Mivel a három PWA ugyanazt a Supabase Auth-sessiont használja, ez a SAJÁT és CÉGES PWA-ból is kijelentkeztethette a felhasználót.

Javítás: a központi felület jogosultság hiányában csak a saját admin paneljét rejti el, kiüríti a központi listák állapotát és visszaállítja a központi bejelentkezési nézetet. A közös Auth-session változatlan marad. A központi adatlekérések továbbra is csak sikeres platform-admin RPC-ellenőrzés után indulnak.

Ez a módosítás nem ad központi jogosultságot, nem módosít szerveroldali szerepkört, RLS-t, RPC-t vagy adatbázist. A platform-admin műveletek szerveroldali védelme változatlanul kötelező.

A központi HTML szintaktikai ellenőrzése és a SAJÁT tárhelymigrációs tesztek az előző, közvetlenül megelőző kódcommiton sikeresek voltak; a jelenlegi dokumentációs/kódfrissítés utáni workflow-eredmény külön ellenőrzendő.


## Központi alkalmazáshatár automatizált ellenőrzése (30.1.27)

- A `central-boundary.test.js` ellenőrzi a központi HTML statikus DOM-hivatkozásait.
- Ellenőrzi, hogy a központi PWA a közös runtime-ot használja, és nem hoz létre külön Supabase klienst.
- Ellenőrzi, hogy a platform-admin RPC jogosultságvizsgálata megelőzi a központi adatok betöltését.
- Ellenőrzi, hogy a jogosultság hiánya nem hív globális kijelentkeztetést.
- Ellenőrzi, hogy a központi belépési fájl nem használ közvetlen böngészőtárhelyet jogosultság vagy alkalmazásállapot tárolására.
- Ellenőrzi a központi Service Worker jelenlétét és a személyes/céges modulok közvetlen importjának hiányát.
- Ezek statikus határtesztek; nem helyettesítik a többfiókos, böngészős és szerveroldali jogosultsági regressziós teszteket.


## Önálló központi alkalmazásmodul (30.1.28)

A központi felület üzleti és munkamenet-kezelő JavaScriptje külön `central.js` fájlba került. Az `index.html` a közös Supabase-runtime után tölti be ezt a modult. A központi belépési logika így külön szintaktikai ellenőrzést kap; a Service Worker-regisztráció továbbra is az HTML-ben maradt. A jogosultsági RPC és a meglévő központi működés változatlan.


## Központi jogosultságellenőrzés Auth-revízióhoz kötése

- A központi alkalmazás eltárolja a legutóbb feldolgozott közös Auth-session revision értékét.
- Régebbi vagy hibás revíziójú esemény nem indíthat új jogosultságellenőrzést.
- A myshift_is_platform_admin RPC válaszát csak akkor fogadja el, ha a kérés generációja, a felhasználóazonosító és a közös runtime aktuális revíziója a válasz megérkezésekor is egyezik.
- Ha a munkamenet időközben változott, a régi jogosultságellenőrzés eredménye nem nyithatja meg a központi vezérlőpultot.
- A central-boundary.test.js ellenőrzi a régi revíziók elutasítását és a válasz utáni aktuális-session feltételt.

Ez kliensoldali elavult-válasz elleni védelem. A platform-admin RPC-k és minden érzékeny művelet szerveroldali jogosultság-ellenőrzése továbbra is kötelező.

A KÖZPONTI dashboard és vállalkozáslista RPC-válaszainak kliensoldali normalizálása a `central-access-policy.js` modulba került. A statisztikai számlálók nemnegatív egész értékként jelennek meg; hibás vagy hiányzó értékek nullára normalizálódnak. Ez megjelenítési adatvédelem és robusztusság, nem helyettesíti a platform RPC-k szerveroldali jogosultság-ellenőrzését.

A platformfiókok státuszfeliratai, vizuális kategóriái és magyarázatai is a központi policy-modulból érkeznek. Az ismeretlen állapot semleges megjelenítést kap; a felület nem próbál belőle jogosultságot vagy fiókállapotot kikövetkeztetni.


## Központi felhasználói adatválaszok normalizálása

A platformfelhasználók és a hozzájuk tartozó céges tagságok/meghívások feldolgozása a `central-access-policy.js` `normalizePlatformUserOverview` függvényébe került. A függvény csak objektumként értelmezhető felhasználói sorokat tart meg, a hiányzó vagy hibás azonosító-/név-/e-mail mezőket biztonságos üres értékre állítja, a tagság- és meghíváslistákat pedig kizárólag érvényes objektumokra szűri. A felhasználói és a külön meghívási nézet ugyanazt a normalizált adatot használja.

Ez a kliensoldali adatminőség-védelem nem változtatja meg az RPC jogosultságát, nem ad hozzáférést új rekordokhoz, és nem helyettesíti a szerveroldali platform-admin ellenőrzést.


## Központi tagsági szerepkör- és meghíváslista-számítás

A `central-access-policy.js` végzi a platformfelhasználók egyedi céges szerepköreinek összegyűjtését és magyar nyelvi rendezését (`getPlatformUserRoleOptions`), továbbá a felhasználói rekordok meghívásainak kilapítását, felhasználóhoz rendelését és állapot szerinti rendezését (`normalizePlatformInvitationOverview`). A meghívás-szűrő állapotkulcsa szintén közös helperből származik (`getInvitationStatusKey`), az ismeretlen értékek külön semleges kategóriába kerülnek.

Ezek kizárólag megjelenítési és adatnormalizálási szabályok. A meghívások tényleges státuszát és az adminisztratív műveletek jogosultságát továbbra is a szerveroldali RPC/RLS és Edge Function ellenőrzi.


## Központi dashboard- és tagsági szerepkör-megjelenítés

A `central-access-policy.js` tartalmazza a felhasználói tagságok egyedi, rendezett szerepköreinek előállítását (`getPlatformUserMembershipRoles`), valamint a dashboard számlálócsempéi és RPC mezői közötti egységes megfeleltetést (`getDashboardStatDefinitions`). A felület ezekre a helper-ekre delegál, így a szerepkörlista és a dashboard mezők külön unit tesztekkel ellenőrizhetők.

A jelenlegi KÖZPONTI felületen auditnapló-számláló szerepel a dashboardon; külön auditnapló-lista/szűrő UI jelenleg nincs. Ezért ebben a körben nem készült nem létező auditlista-funkciót feltételező refaktor. Az auditadatok tényleges elérésének szerveroldali jogosultsági határa változatlanul RPC/RLS feladat.


A központi platform-admin RPC válaszának elfogadása a közös runtime `isCurrentRevision` ellenőrzését és az aktuális runtime-felhasználó azonosítóját használja. A külön központi revízió-validátor megszűnt, így az Auth-revízió szabálya a három PWA között egységes.


## Közös DOM segédréteg

A KÖZPONTI PWA a `../shared/dom.js` modult a saját alkalmazáskód előtt tölti be. A központi felület korábbi DOM-elemlekérő aliasa a `MYSHIFT_DOM.getElementById` közös segédfüggvényre delegál. A modul a KÖZPONTI Service Worker app shell-jében is szerepel; a cache v16-ra frissült. Ez kizárólag technikai DOM-segéd közösítés, nem változtat platform-admin jogosultságon vagy szerveroldali hozzáférésen.


A KÖZPONTI alkalmazás több elemet visszaadó CSS-szelektoros DOM-lekérdezései is a közös `MYSHIFT_DOM.querySelectorAll` API-ra delegálnak. A helper a natív `NodeList` eredményt változtatás nélkül adja vissza; a shell cache v17.


## Lezárási határ és elfogadási kritériumok

A KÖZPONTI alkalmazás külön belépési pontja és futtatási lánca: Supabase kliens → közös Auth runtime → közös DOM/date segéd → központi hozzáférési policy → `central.js` → PWA-install modul. A központi alkalmazás külön manifestet és `myshift-kozponti-pwa-*` cache-prefixet használ, és nem importál SAJÁT vagy CÉGES üzleti modult.

A KÖZPONTI elfogadási kritériumai:
- A platform-admin adatok csak a `myshift_is_platform_admin` RPC pontos `true` eredménye után tölthetők be.
- A jogosultság megtagadása a központi felületet zárja le, de nem jelent globális Supabase kijelentkeztetést a SAJÁT/CÉGES alkalmazásokból.
- Elavult Auth-revízió vagy fiókváltás utáni RPC-válasz nem tölthet be és nem módosíthat központi adatot.
- A dashboard, vállalkozáslista, felhasználólista, meghíváslista és fiókműveletek hálózati válaszai a jelenlegi admin sessionhöz kötöttek.
- A központi felület nem használ böngészőtárhelyet jogosultság vagy adatállapot bizonyítékaként.
- Minden érzékeny művelet szerveroldali ellenőrzése kötelező; a felületbeli gombok elrejtése nem biztonsági határ.
- A teljes böngészős, valódi jogosultságú/felhasználói teszt, offline/cache és mobil Safari ellenőrzés a kiadás előtti elfogadási kapu része.

## Lezárási állapot

- Külön központi belépési pont, PWA manifest és Service Worker: elkészült.
- Külön központi JavaScript és platform-admin policy: elkészült.
- Statikus DOM- és session-boundary tesztek: elkészültek.
- Valódi böngészős platform-admin és nem-admin fiókokkal végzett E2E, offline/cache és mobil Safari teszt: kiadás előtt igazolandó.
- Az alkalmazások azonos origin alatti útvonalakon vannak; ez nem böngészőszintű tárolóizoláció.
