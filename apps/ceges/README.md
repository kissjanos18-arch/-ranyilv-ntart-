# MYSHIFT CÉGES

A különálló céges PWA fejlesztési állapota és architektúrája.

## Alkalmazásfájlok

- `index.html`: önálló belépési oldal, céges fejléc, szervezetválasztó, fő navigáció, közös Auth runtime indítása és a céges munkaterület betöltése.
- `company.css`: a céges megjelenési réteg, beleértve a leválasztott céges naptár- és munkaterületstílusokat.
- `company-workspace.html`: a céges munkaterület HTML-je. Az `index.html` a `#companyWorkspaceMount` elembe tölti be, mielőtt a JavaScript-modul elindul.
- `company.js`: a céges állapot és funkciók különálló, klasszikus JavaScript-modulja. A jelenlegi kivonat 174 céges függvényből és további segédfüggvényekből áll; a forráskomment a tényleges futásidejű függőségeket rögzíti.
- `manifest.webmanifest`: saját alkalmazásnév, ikon, scope és start URL.
- `service-worker.js`: külön `myshift-ceges-pwa-` cache-prefix.
- `myshift-icon.svg`, `myshift-logo.svg`, `myshift-loading.svg`: önálló arculati eszközök.

## Bekötött működési alapok

1. A céges belépési pont betölti a közös `apps/shared/runtime.js` és `apps/shared/dom.js` segédeket.
2. A `company-workspace.html` HTML-rész a céges JavaScript előtt kerül a DOM-ba, ezért az inline eseménykezelők elérik a céges függvényeket.
3. A céges hitelesítés külön felületen történik: bejelentkezés, fióklétrehozás és kijelentkezés.
4. Belépés után a rendszer lekéri az aktív `organization_members` tagságokat és a hozzájuk tartozó, RLS által látható `organizations` rekordokat.
5. Több céges tagság esetén a felső szervezetválasztó használható. A régi munkaterület HTML-részben található második szervezetválasztó a betöltéskor eltávolításra kerül, így egyetlen aktív vezérlő marad.
6. A platform-admin állapotot a `myshift_is_platform_admin` RPC ellenőrzi; a céges tagságot szervezetváltáskor ismét ellenőrzi a rendszer.
7. A céges meghívó elfogadása a `manage-company-invitation` Edge Functionön keresztül történik. A meghívó URL-tokenje csak a sikeres elfogadást követően törlődik az URL-ből.
8. A hozzáférés-ellenőrzés hibája vagy visszavont tagság esetén a céges adatnézet biztonsági okból lezárul.
9. A céges navigáció a különálló shell saját `.company-shell-nav` elemeit használja; a jogosultságfüggő jármű- és műszaki menüpontok is ehhez a navigációhoz kapcsolódnak.

## Külön céges jogosultsági szabályréteg

A szerepkör- és capability-döntések az `apps/ceges/company-permissions.js` fájlban találhatók. A modul tiszta, DOM- és Supabase-független szabályréteg; a `company.js` meglévő jogosultsági belépési pontjai ezt hívják, így a jelentések, jóváhagyások, munkatársak, munkacsoportok, műszakok és járművek nem tartanak fenn egymástól eltérő kliensoldali szerepkör-logikát.

- A havi bérkimutatás megtekintése és szerkesztése külön capability (`viewPayroll`, `managePayroll`).
- A Cégvezetői képesség nem következik a platform-főadmin állapotból.
- A platform-főadmin külön kontextusként csak a korábban is engedélyezett munkacsoport-áttekintést egészíti ki; nem ad céges adatkezelési vagy bérmódosítási jogot.
- A projektvezetői hozzáférés csak a munkaidő megtekintését és ellenőrzését bővíti.
- A felfüggesztett vagy hiányzó tagság minden céges capability-t letilt.

A mátrixtesztek a `company-permissions.test.js` fájlban vannak, és a három-PWA CI workflow külön futtatja őket. Ez kliensoldali felületvezérlés; az adatbiztonságot továbbra is az adatbázis RLS, a védett RPC-k és Edge Functionök adják.

## Külön céges jelentésszámítási réteg

A bérkimutatás ismétlődő számításai a `company-report-utils.js` tiszta függvényébe kerültek. A havi képernyős bérkimutatás és a CSV-export ugyanazt a számítási magot használja, miközben az adatlekérdezés, a szervezeti szűrés és a hozzáférés-ellenőrzés a céges alkalmazásban marad. A képernyős becslés és a CSV korábbi bemeneti korlátozásai külön kapcsolóval megmaradnak.

A számítások külön tesztjei a `company-report-utils.test.js` fájlban vannak, a CI workflow futtatja őket. Ez nem változtat adatbázis-sémát vagy bérszabályt.

## Napi, éves és statisztikai jelentések közös számítási rétege

A `company-report-aggregates.js` végzi a CÉGES napi jelentés, éves jelentés és éves statisztika közös, tiszta aggregálását. A modul a munkaidő-kategóriákat, ledolgozott/szabadság/betegszabadság órákat, szüneteket, jóváhagyási állapotokat, havi bontást, munkatársankénti csoportosítást és projektmegoszlást számolja. A Supabase-lekérdezés, szervezeti szűrés, jogosultság és HTML-megjelenítés továbbra is a `company.js` feladata.

A havi statisztika a ledolgozott munkaidő havi sorozatát használja; az éves kimutatás havi megoszlása az összes bejegyzési kategóriát tartalmazza, az eddigi viselkedésnek megfelelően. A külön teszt a `company-report-aggregates.test.js` fájlban található, és a CI futtatja.

## Közös runtime szerződés

- `apps/shared/runtime.js`: Supabase kliens, hitelesített session, feliratkozás, bejelentkezés és kijelentkezés.
- `apps/shared/dom.js`: `$` DOM-azonosító szerinti lekérdezés és `myshiftFetchAllRows` lapozott adatlekérdezés.
- A céges PWA saját belépési pontja biztosítja a `myshiftSupabase`, `myshiftCloudUser`, `myshiftIsPlatformAdmin`, `myshiftCloudStatus` és navigációs segédfüggvényeket.
- A közös runtime nem tartalmaz személyes munkaidő-szinkront, helyi személyes mentést, céges tagságkezelést vagy platform-admin jogosultságot.

## Forráskód- és adatbiztonsági határ

A céges forráskód eredeti példánya a SAJÁT PWA-ban egyelőre megmarad. A leválasztott céges alkalmazás böngészős futásidejű ellenőrzése és a három PWA végső regressziós tesztje előtt nem törlünk belőle céges kódot. A személyes tárolókulcsok, IndexedDB-adatok és személyes szinkron nem kerülhetnek át a céges alkalmazásba.

A kliensoldali szerepkör-ellenőrzés nem helyettesíti a Supabase RLS- és RPC-védelmet. Céges rekordot és műveletet továbbra is a szerveroldali jogosultsági szabályoknak kell korlátozniuk.

## Lezárási határ és elfogadási kritériumok

A CÉGES forráskód- és alkalmazáshatár jelen PR-ben külön belépési ponttal, külön PWA manifesttel és Service Workerrel, saját céges DOM-mal, külön céges jogosultsági policyval és célzott határtesztekkel rendelkezik. A forráskód vizsgálata és a Node-alapú ellenőrzés önmagában nem igazolja a teljes böngészős működést.

A CÉGES leválasztás fejlesztési elfogadási feltételei:
- A CÉGES alkalmazás kizárólag aktív, szerveroldalon újraellenőrzött szervezeti tagság alapján nyithat meg céges adatot.
- A platform-főadmin állapot önmagában nem válhat céges vezetői vagy bérkezelési jogosultsággá.
- A személyes munkaidő-tárolás, személyes IndexedDB és SAJÁT felhőszinkron nem kerülhet a CÉGES alkalmazásba.
- A szervezetváltás, kijelentkezés, visszavont tagság és elavult Auth-válasz esetén a régi szervezet adatai és késői hálózati válaszai nem maradhatnak láthatók.
- A teljes CÉGES DOM, dinamikus modal, térkép, JOB FILE, Vault, GARAGE és mobil felület böngészős ellenőrzése a kiadás előtti elfogadási kapu része.
- Az azonos GitHub Pages origin alatti könyvtárak nem minősülnek böngészőszintű adatbiztonsági határnak. Erre külön origin/domain és ellenőrzött adatköltözés szükséges.

A végleges, többfiókos és mobil Safari regresszió továbbra is közös, kiadás előtti tesztkapu; ezt nem helyettesíti a statikus boundary teszt.

## Lezárási állapot

- Forrás- és DOM-határ: külön alkalmazásként felépítve.
- Jogosultsági policy és célzott automatikus tesztek: külön modulban.
- CÉGES Auth és szervezetváltási aszinkron életciklus: generáció- és session-revízióval védve.
- Böngészős, többfiókos, offline/cache és mobil regresszió: kiadás előtt még igazolandó.


## Jóváhagyott CÉGES tiszta indulás

A felhasználó jóváhagyta a régi céges munkaidő-, projekt- és JOB FILE-adatok elengedését. A `supabase/functions/reset-company-workspace` Edge Function az első hitelesített céges munkaterület-választáskor, aktív `admin`, `company_admin`, `company_owner` vagy `permissions.company_owner=true` tagsággal végzi el a szervezetenként egyszeri resetet. A platform-admin állapot önmagában nem ad ehhez céges jogosultságot.

A törlési kör:
- `organization_work_entry_edit_requests` és az összes `organization_work_entries` rekord;
- minden céges JOB FILE bináris objektum az adott szervezet saját `myshift-job-files` Storage-prefixe alatt, kizárólag a Storage API `remove` műveletével;
- minden `organization_job_files` metaadat és JOB FILE-mappa;
- minden nem-Műhely `organization_projects` rekord. A projekthez tartozó `organization_project_members` sorok a meglévő FK cascade szabály szerint törlődnek.

**A Műhely alapprojekt megmarad**, mert a jelenlegi adatbázis-trigger kifejezetten tiltja a törlését, és a dolgozók alap projektjeként szolgál. A hozzá tartozó régi JOB FILE-tartalom törlődik, majd a négy üres alapmappa (Fotók, Munkalapok, Ajánlatok, Egyéb dokumentumok) újra létrejön. A Műhely projekt-hozzárendelései megmaradnak.

Változatlanul megmarad: a `organizations` rekord, az összes céges tagság és szerepkör, meghívások, munkacsoportok, bérbeállítások és havi korrekciók, céges járművek, vezetési és GPS-előzmények, műszakbeosztások, értesítések, Auth-fiókok és a platformadmin jogosultságok. A vezetési rekordok projektazonosítója a meglévő FK `ON DELETE SET NULL` szabályával nullázódhat, maga a vezetési előzmény nem törlődik.

A régi, munkaidő/projekt/JOB FILE tartalmú auditbejegyzések is törlődnek; egyetlen technikai clean-start auditjelölő marad a visszaellenőrzött eredménnyel. A reset a storage objektumok eltávolítása, a célrekordok törlése és az üres állapot ellenőrzése után jelöli késznek. Hiba esetén a munkaterület lezárva marad; a művelet a vezetői fiókkal újrapróbálható.

A reset marker a meglévő `organization_audit_log` táblában determinisztikus, szervezethez kötött UUID-val tárolódik; új adatbázisséma vagy új tábla nem szükséges. A CÉGES Service Worker cache-verziója `v29`.

**Telepítési sorrend:** a PR-ben lévő Edge Function fájljait (`index.ts` és `core.js`) előbb kell telepíteni Supabase-be, majd a GitHub Pages appot merge/deploy útján publikálni. A jelenlegi PR-ág egyik lépést sem hajtotta végre élesben; a main, a Supabase DB, a tagságok és a fiókok változatlanok.
