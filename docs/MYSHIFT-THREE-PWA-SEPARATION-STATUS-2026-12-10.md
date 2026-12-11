# MYSHIFT – három PWA szétválasztásának összesített állapota

Dátum: 2026-12-10  
Fejlesztési ág: `architecture/three-app-separation-plan`  
Pull request: #549 – nyitott draft, nem merge-ölt  
Összesített kiadási készültség: **nem állapítható meg hitelesen a jelenlegi bizonyítékokból**

> A kódszintű lezárás, az automatizált tesztek és a valós eszközös/role acceptance külön mérendő. Nem adunk össze nem összehasonlítható részszázalékokat egy látszólag pontos összesített értékké.

## Legfrissebb ellenőrzött állapot – 2026-12-10 21:53 UTC

Ez a blokk felülírja a dokumentum korábbi, elavult CI- és böngészős tesztállapot-hivatkozásait.

- A PR #549 továbbra is nyitott Draft; a `main` és az éles PWA nem változott.
- A legutóbbi teljesen zöld, mobil és offline shell ellenőrzéseket is tartalmazó kódfej: `cebf3ee`.
- Ezen a fejen a tárolási/migrációs tesztcsomag **458/458**, benne a két független SAJÁT kliens stale-write utáni újraolvasási és háromutas merge szimulációja.
- A három-PWA böngészős smoke tesztcsomag **25/25**, a natív IndexedDB böngészős teszt **3/3**.
- A SAJÁT, CÉGES és KÖZPONTI PWA belépési felülete 390 px-es mobil viewporton nem okozott dokumentumszintű vízszintes túlcsordulást a `0805869` commiton.
- A `7408202` commiton a bejelentkezett CÉGES owner/worker munkaterület és a KÖZPONTI admin nézetek 390 px-es mobil ellenőrzése sikeres; a `cebf3ee` commiton mindhárom PWA offline reload után visszaállította a saját cache-elt app shelljét. Mind a négy CI-workflow zöld.
- A kétklienses teszt szimulált Supabase-adattáron igazolja a stale conditional write visszautasítását és a két eszköz egymástól független módosításainak merge-ét. Ez **nem** helyettesíti a két valódi eszközös, élő Auth/Supabase elfogadási próbát.
- Valós személyes adatmigráció nem történt, a migráció továbbra sincs automatikusan bekapcsolva. Éles adatot és Supabase-konfigurációt nem módosítottam.
## Vezetői összefoglaló

A három külön alkalmazáskönyvtár és belépési pont létrejött. Mindhárom PWA külön manifestet, Service Workert, cache-prefixet és alkalmazás-specifikus felületet használ. A közös Auth/DOM/runtime infrastruktúra külön rétegbe került. A CÉGES funkciók külön modulba kerültek, a KÖZPONTI platform-admin felület külön alkalmazáskeretet és jogosultsági policy-t kapott.

A teljes leválasztás azonban még nem kész:
- A SAJÁT monolitból a CÉGES futásidejű kódját jelentősen tovább választottam: a korábban megmaradt 115 `myshiftCompany...` függvénydeklarációt, 59 céges állapotváltozót és a céges JOB FILE bucket-konstanst eltávolítottam. A 115 függvény mindegyikének megvan a külön CÉGES `company.js` megfelelője. A 25 különböző céges inline eseménykezelő 32 előfordulása nem aktív SAJÁT markupban volt, hanem 9 régi céges függvény által előállított sablonban; ezek a függvények nem kaptak külső hívást a SAJÁT HTML-ből vagy a 16 betöltött helyi SAJÁT/shared modulból. A sablonokat előállító függvények eltávolítása után a SAJÁT HTML-ben 0 `myshiftCompany...` azonosító és 0 céges inline eseménykezelő maradt. A külön CÉGES modul és workspace érintetlen maradt. A külön CÉGES CSS-szelektorokat és orphan stílusfragmentumokat is eltávolítottam; a SAJÁT HTML-ben jelenleg nem maradt `#company...` vagy `.company-...` CSS-szelektor. A SAJÁT HTML-ből a régi platform-admin CSS is kikerült: 8 dedikált stílusblokkot és 7 platform-ikon/navigációs szabályt távolítottam el. A külön `personal-platform-admin.css` fájl repo-szintű ellenőrzés szerint már nem volt linkelve, importálva vagy precache-elve; ezért a 5 KB-os árva fájlt is töröltem. A célzott boundary teszt most ellenőrzi a fájl hiányát és azt, hogy platform-admin CSS-szelektor ne kerüljön vissza a SAJÁT belépési HTML-be. A KÖZPONTI PWA saját `central.css` stíluslapját és adminfelületét külön megtartottam; a SAJÁT app-lock és a boundary CSS kompatibilitási tiltása továbbra is szándékosan blokkolja a régi platform útvonalakat. A CÉGES oldalon a `company.js` 242 statikus `$()` DOM-azonosító-hivatkozását továbbra is összevetettük a `company-workspace.html` és az `index.html` elemeivel: mind a 242 feloldható a két HTML-réteg együttesében. A workspace HTML-t a `company-bootstrap.js` tölti be a `companyWorkspaceMount` elembe, majd ezt követően tölti be a `company.js` modult. Ez a betöltési sorrend külön célzott tesztet kapott. A DOM-ellenőrzés a literális ID-kre terjed ki; futásidőben generált elemeket, CSS-szelektorok teljes viselkedését és az összes aszinkron életciklust nem igazolja.
- A SAJÁT platform-admin maradványai közül kikerült a régi navigációs címke/oldalcsoport-hozzárendelés, az exportált jelentés admin-stíluslap hivatkozása és a stíluslap offline precache-bejegyzése (aktuális cache-verzió: v83). A korábbi platform-admin inline stílusblokkok és az árva `personal-platform-admin.css` is eltávolításra kerültek. A SAJÁT app-lock blokkolja a régi platform-admin oldalhívásokat; a `personal-app-boundary.css` `[id^="platform"]` és `.platform-admin` elrejtési szabályai szándékosan megmaradtak védelmi tartalékként. A SAJÁT app-lock kompatibilitási útvonala a CÉGES választást a külön `../ceges/` PWA-ra irányítja; a régi inline duplikált útvonalfüggvényt és a már nem használt workspace-persistence markert eltávolítottam. A KÖZPONTI admin nem érhető el a SAJÁT felületről.
- A CÉGES workspace szerepkörös böngészős ellenőrzése, a projekt-helyszín modal és a meglévő/új térképhelyszín mentése automatizált smoke tesztben lefedett. A bejelentkezett owner/worker mobilnézet 390 px-es ellenőrzése a jelenlegi PR-fejen fut; a teljes munkafolyamat valós fiókos, mobil Safari és asztali elfogadása továbbra is hátravan.
- A KÖZPONTI alkalmazás statikus markup/DOM térképe célzottan ellenőrizve: a `central.js` 29 statikus DOM-azonosító-hivatkozása mind megtalálható a 36 azonosítót tartalmazó `index.html`-ben. A központi admin dashboard, cégek, felhasználók, meghívások, védett account action és stale session válaszok Chromium smoke tesztben lefedettek. A 390 px-es aktív admin mobilnézet ellenőrzése a jelenlegi PR-fejen fut; a teljes valós platform-admin fiókos, mobil Safari és éles műveleti elfogadás továbbra is hátravan.
- A SAJÁT cloud-sync kódja és a stale conditional write / kétklienses merge szimuláció automatizált tesztje lefedett. Ez nem igazolja a két valódi eszközös, élő Supabase Auth/szinkron elfogadást, és nem tartalmazza a JOB FILE mellékletek Storage-szinkronját. A személyes adatok tényleges migrációja továbbra sincs bekapcsolva, és külön felhasználói jóváhagyást igényel.
- A jóváhagyott telepítési cél a GitHub Pages ugyanazon domainjén, három külön útvonalon elérhető és telepíthető PWA. Külön domain jelenleg nem követelmény. Az azonos origin miatt a localStorage és IndexedDB között nincs böngészőszintű biztonsági határ; ezt nem szabad teljes origin-izolációként feltüntetni.
- A 24 esetből álló Chromium smoke csomag és a 390 px-es PWA belépőnézeti ellenőrzés sikeres. A teljes többfiókos, offline/cache, valós eszközös és mobil Safari regresszió még hátravan.

## Részterületi készültség – bizonyíték szerinti állapot

| Terület | Kódszintű állapot | Automatizált bizonyíték | Valós elfogadási teszt |
|---|---:|---|---|
| Három külön PWA belépési pontja és moduláris szétválasztása | 100% | Manifest-, Service Worker-, boundary- és syntax ellenőrzések rendelkezésre állnak | Külön telepítés és session-viselkedés még ellenőrizendő |
| IndexedDB copy engine | 100% | A korábbi integrációs tesztkör lezárt | Valós személyes adaton nem futtatható külön jóváhagyás nélkül |
| Existing-target DB merge engine | 100% | Integrációs tesztek lezárva | Valós eszközös migráció és visszaellenőrzés hátravan |
| SAJÁT alkalmazásútvonal-integráció | 100% | Automatizált integrációs tesztek lezárva | Valós migrációs elfogadás hátravan |
| SAJÁT felhőszinkron | 100% kódszinten | Lifecycle- és integrációs tesztek rendelkezésre állnak | Két eszközös valós próba hátravan; JOB FILE Storage-mellékletek nem részei |
| CÉGES/KÖZPONTI forráskód-szintű leválasztás | 100% moduláris szinten | Boundary-, policy- és browser smoke tesztek | Valós worker/owner/platform-admin sessionekkel végzett próba hátravan |
| CÉGES dinamikus DOM, modal, térkép és teljes munkafolyamat | Nincs lezárva | Részleges Chromium smoke és policy tesztek | Teljes mobil/asztali acceptance hátravan |
| KÖZPONTI teljes admin munkafolyamat | Nincs lezárva | Mockolt admin workflow és negatív gate tesztek | Külön platform-admin fiókkal végzett acceptance hátravan |
| Valós személyes adatmigráció | Nincs végrehajtva | Másolómotor és előellenőrzési tesztek megvannak | Felhasználói jóváhagyás, valódi migráció és visszaellenőrzés szükséges |
| Végső kiadásra kész állapot | Nincs igazolva | A `cebf3ee` kódfejen 458 tárolási/migrációs, 25 Chromium smoke és 3 natív IndexedDB teszt sikeres; mind a négy CI-workflow zöld, az offline shell reload is lefedett | Valós fiókos, két eszközös, mobil Safari/iPhone, offline/cache és éles adatbiztonsági regresszió hátravan |

A négy 100%-os IndexedDB/migrációs részterület kódszintű lezárása nem jelenti a személyes adatok tényleges átvitelének vagy a teljes három-PWA kiadásnak a lezárását. A valós tesztek hiányát nem számítjuk vissza a már lezárt kódszintű feladatok százalékába.
 
## Elkészült fő elemek

- `apps/sajat/`, `apps/ceges/`, `apps/kozponti/` önálló belépési pontokkal.
- Három külön manifest és Service Worker, eltérő cache-névterekkel.
- Közös `apps/shared/runtime.js` és `apps/shared/dom.js`.
- CÉGES önálló workspace és `company.js` modul, külön jogosultsági és riportsegédekkel.
- KÖZPONTI külön `central.js` és `central-access-policy.js`.
- SAJÁT személyes shell-, adat-, naptár-, munkaidő-, dashboard- és idősegédek.
- Statikus boundary tesztek a DOM-hivatkozásokra, jogosultsági határokra, Service Worker cache-ekre, manifestekre, scriptbetöltési sorrendre és adattárolási hívásokra.
- SAJÁT munkaterület-váltási határteszt: a CÉGES választás a külön PWA-ba navigál, a platform-admin és beágyazott céges oldalak blokkoltak.
- SAJÁT-ban maradt legacy céges belépési pontok határtesztje: szervezetválasztás, műszaki értesítések és céges oldalváltás csak nem SAJÁT app-azonosító mellett futhat.
- SAJÁT helyi tárolóleltár, owner/session/cloud-sync védelem, migrációs coordinator/lifecycle, persistent journal és explicit IndexedDB copy/restore engine.

## SAJÁT legacy céges kód – kiterjesztett határaudit

Az eredeti SAJÁT `index.html` leltár 165 `myshiftCompany...` függvénydeklarációt talált. Az iteratív hivatkozás- és hívásigráf-audit után mind a 115 megmaradt céges függvénydeklarációt, a hozzájuk tartozó 59 céges állapotváltozót és a `MYSHIFT_COMPANY_JOBFILE_BUCKET` SAJÁT-példányát eltávolítottam. A külön CÉGES `company.js` saját függvényei és bucket-konfigurációja változatlanok. A SAJÁT HTML-ben jelenleg 0 `myshiftCompany` azonosító és 0 céges inline eseménykezelő-hivatkozás található.

A következő markup/CSS-függőségi ellenőrzés a SAJÁT HTML-ben nem talált céges workspace markupot vagy céges DOM-azonosítókat. A régi workspace-switch sor forrásmarkupja még megvan, de a `personal-app-boundary.css` elrejti; a `personal-app-lock.js` kompatibilitási útvonala a `workspace === "company"` választást kizárólag a külön `../ceges/` PWA-ra irányítja. A régi workspace-persistence marker és a duplikált inline útvonalfüggvény már kikerült. A meghívó- és tagsági segédek, valamint a személyes adapterük SAJÁT-ból kikerültek; a közös policy modulokat kizárólag a CÉGES PWA tölti be és cache-eli. A személyes app-lock kompatibilitási védelmei továbbra is blokkolják a régi céges/platform oldalhívásokat.

A SAJÁT inline CSS-ből eltávolítottam 223 teljes, céges-only szabályt, 11 vegyes szabályból pedig kizárólag a céges szelektorokat. Ez összesen 266 céges szelektor eltávolítását jelentette. A külön céges workspace-előnézet szabálya, a céges audit/elbírált kérelmek stílusai és az eltávolítás után árva CSS-kommentként maradt töredékek is kikerültek. Az utóellenőrzés a feldolgozott style blokkokban kiegyensúlyozott CSS-kommenteket és 0 céges szelektort talált. A SAJÁT HTML-ben a platform-admin stílusblokkok és platform-admin szelektorok száma 0. A régi workspace-switch markup a forrásban megmaradt, de nem látható; a külön boundary CSS régi céges/platform panelek elrejtésére szolgáló szabályai és az app-lock útvonalvédelme szándékosan megmaradt.

A CÉGES oldalon a `company.js` 242 statikus `$()` DOM-azonosító-hivatkozását újra összevetettem a `company-workspace.html` és a `index.html` elemeivel: mind a 242 feloldható. A CÉGES `company.css`, `company-base.css` és `company-shell.css` a külön belépési ponton töltődik be; ezekhez ebben a körben nem nyúltam. A dinamikusan létrehozott DOM-elemek, a teljes CSS-viselkedés és a böngészős futásidejű életciklus továbbra is külön ellenőrzést igényel.

Ez célzott, statikus függőségi és forráskód-ellenőrzés. Nem teljes AST-elemzés, nem böngészős bizonyíték, és nem helyettesíti a három PWA végére ütemezett teljes, többfiókos, mobil Safari, offline/cache és adatvesztés nélküli regressziós tesztet.


A migrációs readiness coordinator felhőszinkron-kapuja szigorodott: a quiesced állapot mellett már megköveteli a nulla aktív műveletet, írást, retry-t, pullt, apply-t, pollt és regisztrált timert; a `quiesceComplete`, `migrationAllowed`, `syncAllowed=false` és `failClosed` bizonyítékot is. A lifecycle tényleges snapshotja numerikus generációt ad, ezért a coordinator ezt is elfogadja, de a másolt terv generációjával pontosan egyeznie kell. A célzott teszt már a valódi `migration-lifecycle.js` és `cloud-sync-lifecycle.js` modulokat példányosítja, quiesce állapotba lépteti, és a kapott snapshotot adja a readiness policy-nak. Ez csak a tiszta policy-kapcsolatot tesztdefiníció szintjén rögzíti: a coordinator és a `storage-migration.js` továbbra sincs betöltve a SAJÁT alkalmazás indulásakor, a migráció nem aktiválódik és legacy adat nem íródik át vagy törlődik. A `cloud-sync-integration.test.js` külön boundary tesztje azt is rögzíti, hogy a readiness coordinator és a másoló helper nem kerülhet be az automatikus startupba. A teljes tesztfuttatás a fejlesztési szakasz végére marad.

## SAJÁT workspace kompatibilitási útvonal audit

A SAJÁT `myshift_sajat_last_workspace_v1` localStorage-kulcsot a bootstrap és az app-lock csak beírta; a repositoryban nem volt olvasója. A kulcs írását mindkét helyről eltávolítottam. A régi `myshift-company-active` és `myshift-platform-active` body-osztályoknak nem volt aktív beállító útvonaluk; a hozzájuk kötött, már elérhetetlen desktop céges navigációs ágat és az osztályokhoz kötött takarításokat eltávolítottam. A SAJÁT navigációs CSS most közvetlenül a `body.myshift-app-sajat` alkalmazásazonosságra támaszkodik.

A kompatibilitási lock továbbra is blokkolja a `company-workspace`, `companyPayrollSection`, `platform-admin` és `platform*` oldalak megnyitását a SAJÁT routerén keresztül. A CÉGES választás továbbra is a külön `../ceges/` PWA-ra navigál; a személyes visszatérés a saját kezdőlapra irányít. A SAJÁT `index.html` body eleme eleve `myshift-app-sajat` osztályt használ, így a navigációs stílus új scope-ja illeszkedik a tényleges markuphoz.

A célzott boundary teszt most tiltja a régi workspace-kulcs, body-osztályok és céges navigációs ág visszakerülését. A SAJÁT Service Worker cache-verziója v80-ról v81-re emelkedett az új bootstrap, lock és CSS állapot kliensoldali frissítéséhez; a következő lépésben a céges segédmodulok leválasztásakor v82-re emeltem. A külön SAJÁT adapterhez tartozó unit tesztet is töröltem, a közös meghívási és tagsági policy önálló tesztjei, valamint a CÉGES jogosultságtesztek megmaradtak. A CÉGES boundary teszt most a közös policy-k, a céges permission adapter és a bootstrap pontos betöltési sorrendjét is ellenőrzi. Ez statikus forrás- és tesztleltár; a teszteket ebben a körben még nem futtattam le, a teljes regressziós és böngészős teszt továbbra is a projekt végére marad.

## SAJÁT és CÉGES jogosultsági segédmodulok határa

A SAJÁT belépési HTML nem tartalmazott futó hivatkozást a `MYSHIFT_PERSONAL_COMPANY_UTILS` API-ra, a korábbi hivatkozásokat kizárólag régi boundary tesztek követelték meg. A SAJÁT csak betöltötte a közös meghívási és tagsági policy modulokat, valamint a személyes `personal-company-utils.js` adaptert; a Service Worker ezeket a SAJÁT cache-be is felvette. A SAJÁT-beli adapternek nem volt aktív fogyasztója, ezért töröltem. A két közös policy betöltését és precache-bejegyzését eltávolítottam a SAJÁT PWA-ból.

A CÉGES `index.html` továbbra is betölti a `company-invitation-utils.js` és `company-membership-policy.js` modulokat, a CÉGES Service Worker pedig mindkettőt precache-eli. A közös fájlokat nem töröltem, mert a külön CÉGES alkalmazás jogosultsági és meghívási logikája ezeket használja. A SAJÁT célzott boundary teszt most azt ellenőrzi, hogy ezek a céges segédmodulok ne kerüljenek vissza a SAJÁT belépési és offline cache-rétegbe, miközben a CÉGES betöltési határ megmarad.

A SAJÁT Service Worker cache-verziója v81-ről v82-re emelkedett. A `personal-company-utils.js` adapterhez tartozó unit tesztet és a CI-ben szereplő, immár árva futtatási lépéseket is eltávolítottam; a közös meghívási és tagsági policy külön tesztjei és a CÉGES jogosultságtesztek megmaradtak. A CÉGES boundary teszt most a shared policy modulok, a céges permission adapter és a bootstrap betöltési sorrendjét ellenőrzi. A tesztfájlokat még nem futtattam le, a teljes regressziós kör továbbra is a három PWA leválasztásának végére marad.

## KÖZPONTI markup/CSS függőségi audit

A KÖZPONTI `index.html` 36 statikus DOM-azonosítót tartalmaz; a `central.js` 29 különböző statikus `$("<id>")` hivatkozásából mind a 29 feloldható az entry markupban. A `[data-central-tab]` és `[data-central-pane]` navigációs szelektorok is megtalálhatók a markupban. A `central.js` által hívott 13 `MYSHIFT_CENTRAL_ACCESS` segédfüggvény mindegyike exportálva van a külön `central-access-policy.js` modulból; feloldatlan statikus policy-hivatkozást nem találtam. A dinamikusan előállított vállalkozás-, felhasználó- és meghíváskártyák osztályai a külön `central.css` stíluslapban vannak kezelve; az állapotjelölők a közös kártya/osztálystílusokra épülnek.

A betöltési sorrend: Supabase kliens → shared runtime → shared DOM → shared date → `central-access-policy.js` → `central.js` → PWA install modul. A `central.css` a belépési HTML-ben van linkelve, és a Service Worker v18 precache-listájában is szerepel. Ez statikus hivatkozási és sorrendellenőrzés; nem igazolja a hálózati hibák, sessionváltás, szerepkörváltás, dinamikus DOM-frissítés vagy érzékeny admin műveletek böngészős működését.

## Nyitott, sorrendben végrehajtandó feladatok

1. A CÉGES PWA teljes dinamikus DOM- és futásidejű lefedettségének befejezése, különösen a modalok, térképek és mobil/asztali munkafolyamatok.
2. A KÖZPONTI PWA teljes admin munkafolyamatának és minden érzékeny műveletének ellenőrzése külön platform-admin sessionnel.
3. A SAJÁT kompatibilitási útvonal-lock végső ellenőrzése, miközben a régi platform-admin és céges felületek továbbra sem nyithatók meg a SAJÁT PWA-ból.
4. A cloud-sync lifecycle valós műveleti számlálóinak, időzítőinek, retry/poll útvonalainak és a migrációs coordinator bizonyítékainak végleges összekötése a copy/restore engine-nel.
5. A localStorage, IndexedDB automatikus mentések és JOB FILE Blobok migrációjának csak explicit, visszaállítható és ellenőrzött előkészítése. A migráció bekapcsolása külön jóváhagyásig tilos.
6. A jóváhagyott GitHub Pageses, azonos domain alatti három útvonal telepítési és Auth/adattárolási acceptance tesztje; az azonos origin korlátait dokumentáltan meg kell tartani.
7. Sikeres CI futások, majd a fejlesztési sorozat végén teljes többfiókos, több szerepkörös, mobil Safari, asztali, offline/cache és adatbiztonsági regresszió.
8. Kiadási terv, PWA telepítési útvonalak, cache-frissítési és visszaállítási eljárás ellenőrzése.

## Tesztelési állapot

A fejlesztési ágon a három-PWA szintaxis- és boundary workflow most már push eseményre is fut, nem csak pull request eseményre. A legutóbbi ellenőrzött commit: `ff8e6279c4015c67c56559e2fc1b3f2cf5980903`.

- **MYSHIFT three PWA syntax checks:** sikeres.
- A workflow összesen **473 Node tesztesetet** futtatott: 473 sikeres, 0 hibás.
- A CÉGES `company-boundary.test.js` és a KÖZPONTI `central-boundary.test.js` is sikeresen lefutott.
- A külön SAJÁT storage-migration workflow ugyanazon a commiton szintén sikeres.
- A három PWA HTML belépési pontjainak inline JavaScript-ellenőrzése sikeres; a CÉGES workspace markup dinamikus betöltésű, ezért abban 0 inline script blokkot talált az ellenőrző.

Ez a zöld CI a statikus és Node-alapú ellenőrzéseket igazolja. **Nem helyettesíti a böngészős futásidejű, valódi platform-főadmin/céges tagsági, többfiókos, mobil Safari, offline/cache és több eszközös próbát.** A végső teljes regressziós teszt a fejlesztési sorozat végén marad, ahogy a projekt munkamenete előírja.

## Biztonsági és változtatási korlátok

- A `main` branch és az éles PWA nem módosítható ebben a fejlesztési körben.
- Éles Supabase séma, RLS-policy, RPC vagy adat nem módosítható külön jóváhagyás nélkül.
- Legacy localStorage és IndexedDB adatbázis nem törölhető és nem írható át migrációs próba címén.
- A migrációs motor nincs az alkalmazás indulásába bekötve és nem fut automatikusan.
- A kiszivárgott jelszavak vizsgálati funkciója kikapcsolva marad.
- A PR #549 nyitott draft marad; nem merge-öljük.

## A százalékok értelmezése

A dokumentum nem használ egyetlen összesített százalékot, mert a kódszintű lezárás, az automatizált tesztbizonyíték és a valós eszközös elfogadás külön mérőszám. A táblázat 100%-os értékei kizárólag a megnevezett kódszintű részfeladatokra vonatkoznak. A teljes program kiadáskészültsége csak a nyitott CÉGES/KÖZPONTI futásidejű, valós szerepkörös, GitHub Pages telepítési, mobil/offline és végső regressziós kapuk lezárása után mondható ki.

A három PWA jóváhagyott telepítési modellje azonos GitHub Pages origin alatti külön útvonal. Ez tudatos termékdöntés, nem külön origin-izoláció: a böngésző localStorage/IndexedDB területe közös originhez kötött. A külön origin technikailag erősebb izolációt adhatna, de jelenleg nem része a vállalt kiadási célnak.

## CÉGES belső függőségi audit – 2026-12-10

A CÉGES belépési pont, a company-bootstrap.js, a company.js, a jogosultsági modulok, a megosztott segédek és a Service Worker közötti függőségi láncot újra áttekintettem.

- A scriptbetöltési sorrend a függőségekhez illeszkedik: shared runtime → DOM → dátum → munkaidő-segédek → meghívási segédek → CÉGES domain-ellenőrző → tagsági policy → CÉGES jogosultságok → riportmodulok → bootstrap. A company.js csak a workspace HTML mountolása után, dinamikus klasszikus scriptként töltődik be.
- A company-permissions.js aktív CÉGES fogyasztó: a tagsági policy és meghívási segédek API-jaira épít, és külön kezeli a munkaidő-jóváhagyást, szerkesztési kérelmeket, projektfelelősi hozzárendeléseket és JOB FILE-hozzáférést. A modul megmarad; a kliensoldali képességvizsgálat nem helyettesíti a szerveroldali RLS/RPC védelmet.
- A company-domain-utils.js nem tartalmaz duplikált domainlogikát: induláskor fail-fast módon ellenőrzi, hogy a közös MYSHIFT_WORK_ENTRY_UTILS modul betöltődött-e. A CÉGES munkaidő-kategória-, perc- és dátumsegédek tényleges implementációja a közös modulban van. Az ellenőrző shimet megtartottam.
- A CÉGES Service Worker precache-listája tartalmazza a belépési pont és a bootstrap által használt CÉGES modulokat, valamint a szükséges shared runtime/policy fájlokat. A jelen audit nem módosított futásidejű PWA-erőforrást, ezért a CÉGES cache-verziót nem emeltem.
- A CÉGES boundary teszt korábbi SAJÁT céges függvényeknek legyen CÉGES megfelelője ellenőrzése a SAJÁT kódtisztítás után üres halmazon is átmehetett. Ezt lecseréltem egy szigorúbb ellenőrzésre, amely megköveteli a régi myshiftCompany... függvénydeklarációk és hívások hiányát a SAJÁT belépési HTML-ből.
- A célzott tesztet és a teljes regressziós csomagot ebben a körben nem futtattam. A forrás statikus ellenőrzése nem bizonyítja a böngészős futásidejű működést, a teljes jogosultsági izolációt vagy az összes aszinkron útvonal helyességét.

Ez a kör nem talált bizonyítottan eltávolítható CÉGES futásidejű modult. A jogosultsági és domainlogikát változatlanul hagytam; a következő lépés a KÖZPONTI belső függőségek, majd a migrációs coordinator és a cloud-sync lifecycle valós összekapcsolási pontjainak auditja.
## KÖZPONTI és IndexedDB/cloud-sync védelmi szerződés – 2026-12-10

A KÖZPONTI PWA statikus függőségi auditja során a central.js mind a 13 hivatkozott MYSHIFT_CENTRAL_ACCESS API-t megtalálta a külön central-access-policy.js modulban. A központi belépési pont a shared Auth/runtime, DOM és dátum segédeket a policy és az alkalmazásmodul előtt tölti be. A központi alkalmazás nem használ közvetlen localStorage/sessionStorage/IndexedDB hozzáférést; a platform-admin jogosultság ellenőrzése a myshift_is_platform_admin RPC után engedi a központi adatok betöltését. A KÖZPONTI Service Worker v18 cache-e tartalmazza a központi és shared runtime erőforrásokat. Ebben a körben a KÖZPONTI futásidejű fájlokhoz nem nyúltam.

A migrációs audit tényleges szerződéseltérést talált: a cloud-sync lifecycle belső snapshotja numerikus generációt és state mezőt adott, miközben az IndexedDB archiválási/másolási védelmi kapu status mezőt, tulajdonos-azonosítót és szöveges generációt követelt. A readiness coordinator korábban a numerikus generációt is elfogadta, de a másoló motor által visszaadott protectionGeneration szöveges tokennel való szigorú egyezés nem volt biztosítva.

A cloud-sync lifecycle most külön migrationProtectionSnapshot() adaptert ad. A kimenet a tényleges lifecycle állapotból származtatja a state/status mezőket, az ownerUserId-t, a szöveges generációt, az összes műveletszámlálót és az időzítőszámot; nem indít migrációt és nem nyúl adattárhoz. A readiness coordinator most szöveges generációt követel meg, amelynek pontosan egyeznie kell az IndexedDB copy plan protectionGeneration mezőjével.

Az IndexedDB archiválási elővizsgálat és a másoló motor védelmi kapuja most egységesen követeli a quiesced állapotot, a nulla aktív write/retry/pull/apply/poll műveletet, a nulla regisztrált időzítőt, a quiesceComplete és migrationAllowed igazolást, a syncAllowed=false és failClosed=true állapotot, valamint az egyező session/owner azonosítót és generációt. A kapcsolódó tesztfixture-eket frissítettem; a tesztek futtatása még hátravan.

A migrációs coordinator, az IndexedDB másoló motor és a copy/restore folyamat továbbra sincs betöltve vagy automatikusan meghívva a SAJÁT alkalmazásban. A SAJÁT indulási útvonal csak a lifecycle adaptert és a meglévő cloud-sync motort tölti be. A migráció nem aktiválódott, legacy localStorage/IndexedDB/JOB FILE adat nem lett átírva vagy törölve.

A cloud-sync-lifecycle.js az alkalmazás offline cache-ében szerepel, ezért a SAJÁT Service Worker cache-verzióját v82-ről v83-ra emeltem. A teljes regressziós és böngészős teszt továbbra is a projekt végére marad.
## Owner-bound localStorage réteg – aktuális integrációs állapot

A korábbi dokumentáció azon megállapítása, hogy az owner-alapú tárhelyútvonalnak nincs aktív hívója, elavult volt. A jelenlegi SAJÁT `index.html` már ténylegesen használja a `MYSHIFT_SAJAT_CLOUD_ROUTING.resolve()` útvonalat és a tulajdonoshoz kötött storage adaptert:

- A `myshiftCloudHydrateLegacyForOwner()` először a hitelesített tulajdonos névterében keresi a `personal_snapshot_v1` pillanatképet; csak annak hiányában, az owner-marker és a munkamenet ellenőrzése után olvassa a legacy kulcsokat.
- A legacy adatok beolvasása stabil, kétszeri forrásolvasással és tulajdonos-ellenőrzéssel történik; az első owner snapshot visszaolvasás-ellenőrzéssel készül.
- A `myshiftCloudApply()` és a központi `persist()` mentési útvonal az owner namespace-be ír, és a session/revision kötést ellenőrzi.
- Az eredeti legacy kulcsok automatikus törlése és általános visszaírása nincs bekapcsolva. A legacy adatokat az átmeneti kompatibilitási útvonal még olvashatja, ezért ez nem tekinthető teljes localStorage-migrációnak vagy origin-szintű izolációnak.
- Az owner-storage bridge külön, explicit capture API-ja továbbra sem része az automatikus indulásnak; az automatikus capture-t nem aktiváltam.

## IndexedDB és cloud-sync migráció – pontosított végrehajtási határ

A SAJÁT belépési pont betölti a `migration-lifecycle.js`, `cloud-sync-lifecycle.js`, `cloud-sync-engine.js` és `indexeddb-migration.js` fájlokat. A `indexeddb-migration.js` olvasási leltárt, rekord- és Blob-összehasonlítást, tulajdonoshoz kötött archívumkészítést és `buildIndexedDBCopyPlan()` elővizsgálati tervet biztosít. A copy plan csak read-only terv: nem hoz létre céladatbázist, nem másol rekordokat és nem töröl forrást.

A `migration-coordinator.js` és `storage-migration.js` nincs betöltve a SAJÁT alkalmazás indulásakor. A coordinator tesztje továbbra is izolált policy-teszt, de most már betölti a tényleges `indexeddb-migration.js` modult is: annak valódi `buildIndexedDBCopyPlan()` függvényéből kér egy fail-closed eredményt, és ellenőrzi, hogy ezt a readiness coordinator `indexeddb-copy-plan-not-verified` okkal elutasítja. Ez a teszt a két modul közötti hibás/hiányos terv átadását védi; nem bizonyít sikeres böngészős adatmásolást, és nem aktiválja a migrációt.

A fiókváltási archiválási útvonal quiesce-olja a cloud-sync lifecycle-t, megvárja az aktív műveletek és időzítők lezárását, majd tulajdonosi archívumot készít és visszaellenőrzi azt. Ha a két régi adatbázis jelen van, a folyamat szándékosan megáll az archívum után: a legacy adatbázisok közös neve miatt nem engedi a fiókváltás folytatását. A régi IndexedDB-adatbázisok törlése vagy átnevezése ebben a migrációs útvonalban nem történik meg.

A teljes adatátvitelhez még szükséges a valódi, tulajdonoshoz kötött céladatbázisok létrehozása, az összes rekord és JOB FILE Blob másolása, a forrás/cél tartalom és séma ellenőrzése, a journal-állapotok összekötése, a visszaállítási ág véglegesítése, majd csak külön jóváhagyással a legacy adat eltávolítása. Ezt a végrehajtást nem aktiváltam.

## KÖZPONTI belső függőségi audit – 2026-12-10

A KÖZPONTI belépési pont betöltési sorrendje: Supabase kliens → shared runtime → shared DOM → shared date → `central-access-policy.js` → `central.js` → PWA install modul. A `central.js` 13 különböző `MYSHIFT_CENTRAL_ACCESS` API-t használ; mind a 13 megtalálható a policy-modul exportjában. A korábbi DOM-leltár 29 statikus DOM-hivatkozásból 29-et feloldhatónak talált a belépési markupban. A központi Service Worker v18 cache-e tartalmazza a belépési, policy-, runtime- és stílusfájlokat.

A `central.js` nem tartalmaz közvetlen localStorage-, sessionStorage- vagy IndexedDB-hozzáférést. A platform-admin adatok betöltése előtt a `myshift_is_platform_admin` RPC eredményét ellenőrzi; a kliensoldali policy csak felületi kapu, a szerveroldali RPC/RLS-védelem továbbra is kötelező. Ebben a körben a KÖZPONTI futásidejű kódját nem módosítottam, mert nem találtam bizonyítottan árva modult vagy hibás betöltési sorrendet. A szerepkörös böngészős admin-munkafolyamat és a dinamikus műveletek végső tesztje hátravan.

## CÉGES bootstrap tisztítás – 2026-12-10

A `company-bootstrap.js` fájlból eltávolítottam a korábbi workspace-switcher után maradt, üres és hivatkozás nélküli `myshiftCloseWorkspaceSwitcher()` függvényt. A CÉGES boundary teszt most tiltja a visszakerülését. A `company.js` fejlécéből kikerült az elavult állítás, amely szerint az eredeti CÉGES kód még a SAJÁT PWA-ban marad. A CÉGES Service Worker cache-verziója v27-ről v28-ra emelkedett. A jogosultsági és domainlogika változatlan.

A célzott tesztfájlokat ebben a körben sem futtattam le; a teljes regressziós és böngészős teszt továbbra is a három alkalmazás leválasztásának végére marad.


A mostani kiegészítés a `migration-coordinator.test.js` fájlban történt. A tényleges IndexedDB copy-plan modul fail-closed ágát és a coordinator elutasítását összekapcsoló tesztet hozzáadtam, de nem futtattam le; a teljes regressziós teszt a projekt szétválasztásának végére marad. A sikeres másolási útvonalhoz továbbra is külön, böngészős fake/teszt IndexedDB integrációs teszt, majd a copy engine és a journal/restore folyamat biztonságos összekötése szükséges.


## CÉGES/KÖZPONTI leválasztási lezárási összesítés

A PR jelenlegi fején a CÉGES és KÖZPONTI kód külön alkalmazáskönyvtárban és külön belépési ponttal szerepel. A céges alkalmazás tartalmazza a külön céges munkaterület HTML-t, céges üzleti JavaScriptet, szervezet-tagságon alapuló hozzáférés-ellenőrzést, elkülönített jogosultsági szabályréteget és céges jelentésszámítási modulokat. A központi alkalmazás tartalmazza a külön platform-admin belépési pontot, a központi admin modult és a platform-admin policyt. Mindkét PWA saját manifestet és cache-prefixet használ, a közös Auth runtime és tiszta általános segédfüggvények az `apps/shared` alatt maradnak.

A határtesztek forrásszinten ellenőrzik a DOM-azonosítókat, a modulbetöltési sorrendet, a közös session revízióhoz kötött válaszkezelést, a jogosultsági kapukat, a nem engedélyezett modulok hiányát és a Service Worker-regisztrációt. Ezek statikus/Node-alapú tesztek, nem valódi böngészős E2E vizsgálatok.

**Fontos biztonsági korlát:** a SAJÁT, CÉGES és KÖZPONTI jelenleg ugyanazon GitHub Pages origin alatti útvonalakon van. A külön könyvtár, manifest, scope és cache-prefix a funkciókat szétválasztja, de nem akadályozza meg, hogy ugyanazon origin scriptjei hozzáférjenek a másik alkalmazás localStorage/IndexedDB területéhez. Ezt valódi biztonsági izolációnak csak külön origin/domain és ellenőrzött, tulajdonoshoz kötött adatköltözés után lehet nevezni.

**A CÉGES/KÖZPONTI forráskód-szétválasztás fejlesztési státusza:** a külön belépési pontok, saját modulok, hozzáférési policyk és automatikus határtesztek elkészültek. A teljes rendszer kiadásra kész állapota ettől külön kezelendő: a böngészős, többfiókos, offline/cache, mobil Safari és ténylegesen több eszközös integrációs ellenőrzés még kiadás előtti kötelező kapu.

A legutóbbi feljegyzett teljes Node CI 473/473 tesztet jelzett a `ff8e6279c4015c67c56559e2fc1b3f2cf5980903` commiton. Ezt nem szabad automatikusan a jelenlegi PR-fejre kiterjeszteni; a fej aktuális CI-állapotát külön kell lekérni és naprakészen rögzíteni.


## Frissített ellenőrzési kiegészítés – root Service Worker leválasztása

A korábbi, 21:53 UTC időbélyegű CI-pillanatkép elavult; a következő adatokat külön, újabb kódfejre kell alkalmazni.

- Ellenőrzött kódfej: `db814d0` (PR #549, Draft).
- A gyökér `service-worker.js` most kihagyja az önálló SAJÁT, CÉGES és KÖZPONTI PWA útvonalait, így nem foghatja el és nem cache-elheti az új alkalmazások navigációit vagy erőforrásait.
- Új `apps/root-service-worker-boundary.test.js` teszt ellenőrzi a három útvonal kizárását, a gyökér PWA működésének megőrzését és az útvonal-alapú deploy prefixet.
- A teszt bekerült a `.github/workflows/sajat-indexeddb-browser-test.yml` Chromium CI-jobjába.
- A `db814d0` kódfejen: Chromium IndexedDB integráció sikeres; root Service Worker boundary teszt sikeres; mindhárom PWA Chromium smoke tesztje sikeres; SAJÁT storage migration tesztek sikeresek; három PWA és inline JavaScript szintaxisellenőrzés sikeres.
- A WebKit/Safari job ugyanazon kódfejen még a böngésző telepítésénél tartott az utolsó ellenőrzéskor; WebKit smoke eredmény még nincs, ezért Safari-kompatibilitás nem tekinthető igazoltnak.
- A Supabase/Auth audit pontosította, hogy a közös runtime külön Auth-tárolókulcsot ad a CÉGES (`myshift-company-auth-token`) és KÖZPONTI (`myshift-central-auth-token`) alkalmazásnak; a SAJÁT a korábbi alapértelmezett kulcsot tartja meg. A runtime boundary teszt ezt a szétválasztást és a hibás app-identitás fail-closed működését ellenőrzi.
- A telepítési/cache audit dokumentációját a tényleges forráskódhoz igazítottam. A root gateway/legacy PWA teljes kivezetése továbbra sincs végrehajtva.

A fenti CI-bizonyíték a `db814d0` kódfejhez tartozik. Az ezt követő dokumentációs commitok nem módosítottak futásidejű kódot. A PR Draft marad; a `main`, az éles PWA, az élő Supabase adatbázis és konfiguráció változatlan.


## 2026-12-11 – meghívó RPC jogosultságának további szűkítése

A PR #549 fejlesztési ágában a `myshift_accept_company_invitation(uuid, uuid, text)` SECURITY DEFINER RPC explicit EXECUTE-jogosultságot kapott kizárólag a `service_role` szerepkörnek. A `PUBLIC`, `anon` és `authenticated` végrehajtási jogosultságát a migráció visszavonja. A függvényen belüli `auth.role() = service_role` ellenőrzés változatlanul megmaradt, így két egymástól független kapu védi a műveletet. A CÉGES Edge Function forráskódja igazolja, hogy az elfogadási RPC-t a szerveroldali service-role kliens hívja.

Új Node teszt ellenőrzi a 209-es meghíváselfogadási és a 210-es JOB FILE jogosultsági migrációk legkisebb jogosultságú GRANT/REVOKE szabályait. A tárolási/migrációs GitHub Actions workflow most a `supabase/migrations/**` fájlokra is elindul, és lefuttatja ezt a tesztet.

A 2026-12-11-i PR-fejen a syntax workflow, inline JavaScript workflow, valamint a teljes SAJÁT/CÉGES/KÖZPONTI/shared és storage-migration regression workflow sikeres. A Chromium IndexedDB és böngészős smoke, valamint a WebKit natív IndexedDB lépés is sikeres; a WebKit smoke workflow a pillanatkép készítésekor még futott.

Ez a módosítás kizárólag a PR migrációs forrását és tesztjeit változtatja. **Nem alkalmaz migrációt az éles Supabase-projekten.** A két valós eszközös élő Supabase próba, a valós Auth-szerepkörös acceptance, az iPhone Safari/telepített PWA teszt és a személyes adatok jóváhagyott migrációja továbbra is kiadási kapu. A PR ezért Draft marad.


## 2026-12-11 – valós fiókos hozzáférési próba (éles GitHub Pages)

A felhasználó által végrehajtott kézi ellenőrzés a jelenleg publikált, `main` ágról kiszolgált GitHub Pages alkalmazásban történt, nem a PR #549 kódján:

- Normál fiók: bejelentkezés sikeres; a SAJÁT és CÉGES felület megnyílt; a KÖZPONTI felület nem jelent meg és nem volt elérhető.
- Platformfőadmin fiók: bejelentkezés sikeres; a KÖZPONTI felület megnyílt.
- A próba kizárólag bejelentkezésre és felületek megnyitására korlátozódott; nem történt adat-, beállítás-, tagság-, szerepkör- vagy fiókmódosítás.

Ez a kézi próba a jelenlegi éles alkalmazás felületi hozzáférését igazolja, de nem bizonyítja a PR #549 még nem telepített kódjának valós Auth/Supabase elfogadási tesztjét, és nem helyettesíti a közvetlen API/RPC negatív jogosultságteszteket. A főadmin-fiók védelmére szolgáló műveleteket nem indítottuk el.

A PR #549 `8fbcc35b61791cad614702af52bb05e28edf26c0` kódfejéhez tartozó négy GitHub Actions workflow mind sikeres; a WebKit smoke, a Chromium/IndexedDB, a storage-migration és a syntax/inline-JavaScript jobok is befejeződtek. Ez automatizált, PR-kódon futó bizonyíték, nem élő Supabase-integrációs próba.

A PR Draft marad. A `main`, az éles PWA, az éles Supabase-séma, a felhasználói fiókok és a platformadmin-jogosultságok nem változtak. A külön originű és izolált tesztkörnyezet hiányában az éles adatbázist célzó PR-előnézetet nem szabad használni.


## 2026-12-11 – friss CI és SAJÁT migrációs kiadási kapu

A dokumentációs kiegészítést tartalmazó `1c76b4f5708210e8b0b58871662b261f1835339e` commitra külön, új GitHub Actions kör futott. Mind a négy workflow sikeresen befejeződött:

- Syntax: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48720022771 – standalone és inline JavaScript ellenőrzés sikeres.
- Inline JavaScript: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48720022803 – sikeres.
- SAJÁT IndexedDB böngészőteszt: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48720022791 – Chromium IndexedDB, root Service Worker határ, mindhárom PWA Chromium smoke, WebKit smoke és WebKit natív IndexedDB job sikeres.
- SAJÁT/CÉGES/KÖZPONTI + storage migration: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48720022846 – mind az öt job sikeres, beleértve a 209/210 migrációs jogosultságteszteket és az alkalmazásonkénti regressziókat.

Ez a négy zöld workflow a fenti pontos commitra vonatkozik. A WebKit automatizált tesztjei sikeresek; ez továbbra sem egyenértékű a valódi iPhone/Safari telepített PWA tesztjével.

### SAJÁT adatmigráció – bizonyított fail-closed kiadási akadály

A PR forráskódjának célzott ellenőrzése során az `apps/sajat/index.html` `executePreparedCopy()` útvonalában ezt találtam:

- a másolás előtt ellenőrzi a két cél IndexedDB nevét és a quiesced cloud-sync állapotot;
- ezután megköveteli a `window.MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(userId)` visszaigazolt eredményét;
- a kötelező útvonalak: works, drives, projects, settings, garageVehicles, cloudBaseline, ownerMarker, autoBackups, jobFiles, driveActiveSession, reminders, milestones és legacyArchiveCapture;
- hiányzó vagy nem teljes readiness esetén `owner-data-paths-not-ready` hibával leáll, és nem indítja el az IndexedDB másolást.

A PR összehasonlított 135 fájljának listájában nincs olyan modul, amely ezt a `MYSHIFT_SAJAT_OWNER_DATA_PATHS` szolgáltatást implementálná; a fő HTML-ben csak a fenti ellenőrzés hivatkozik rá. A meglévő regressziós teszt kifejezetten igazolja, hogy a readiness hiányában a másolás nem indul el, a felhasználó számára pedig a biztonságos megszakítás marad elérhető.

**Következmény:** ez jelenleg szándékosan fail-closed és adatvesztés ellen véd, de azt is jelenti, hogy a SAJÁT IndexedDB-adatmigráció nem végrehajtható. A három PWA szétválasztása és a CI zöld állapota önmagában nem jelenti a teljes adatszétválasztás befejezését. A következő fejlesztési egység a fenti 13 útvonal teljes owner-bound bekötése, integrációs tesztelése, majd a readiness modul létrehozása és csak ezután a migráció engedélyezése lehet. A legacy adatok törlése vagy a cutover addig tiltott.

### Biztonsági határok és nem végzett műveletek

- A közös GitHub Pages origin miatt a három útvonal nem böngészőszintű biztonsági izoláció; ezt a kód és a felhasználói jogosultságok nem változtatják meg.
- A valós normál/főadmin hozzáférési próba a jelenlegi éles `main` alkalmazásban történt; nem a PR kódján.
- Nem történt élő Supabase migráció, séma-/policy-/grant módosítás, fiók- vagy szerepkörváltoztatás, személyes adatmásolás vagy éles deploy.
- A PR Draft marad, amíg az owner-bound üzleti adattárolási útvonalak és a mobil/többeszközös acceptance tesztek nincsenek bizonyítva.


## 2026-12-11 – pontosítás a SAJÁT owner-data readiness megvalósításáról

A korábbi bejegyzés azon megállapítása, hogy a `MYSHIFT_SAJAT_OWNER_DATA_PATHS` modul hiányzik a PR-ből, téves volt; ezt a kódfelülvizsgálat során javítjuk. A szolgáltatás ténylegesen implementálva van az `apps/sajat/index.html` fájlban, és a `getReadiness(ownerId)` a 13 kötelező útvonalat ellenőrzi. A függvény többek között ellenőrzi az aktuális Auth/session tulajdonost, a mentett és élő személyes snapshot egyezését, a cloud baseline-t, a drive sessiont, az emlékeztetőket és mérföldköveket, valamint az előkészített, tulajdonoshoz kötött Auto Backup és JOB FILE céladatbázisokat.

A tényleges másolási végrehajtó (`executePreparedCopy`) továbbra is fail-closed: csak előkészített, aktuális tulajdonoshoz kötött és quiesced lifecycle mellett fut; a két IndexedDB céladatbázis másolását/összevezetését, visszaellenőrzését, majd aktiválását végzi. A felülvizsgálat alapján tehát nem a readiness modul hiánya az akadály. A további megvalósítási és tesztelési feladat az, hogy a teljes, 13 útvonalas ellenőrzés valós, izolált böngészőtesztben is lefusson, és az alkalmazás teljes működési útvonalai (nem csak a két IndexedDB) bizonyítottan az owner namespace-t használják.

**A felhasználó tényleges böngészőjében tárolt adatokat GitHubon keresztül nem lehet végrehajtani vagy átmásolni.** A kód és automatizált tesztek előkészíthetők a PR-ben, de a konkrét helyi migrációt a felhasználó saját, bejelentkezett böngészőjében kell elindítani, miután az előnézeti környezet és a forrás/cél leltár biztonságosan ellenőrizhető. A régi adatok törlése továbbra is tiltott, amíg külön integritás- és visszaállítási igazolás nincs.


## 2026-12-11 – SAJÁT tiszta indulás

A felhasználó kifejezetten jóváhagyta, hogy a régi SAJÁT személyes bejegyzések és a régi felhőállapot elengedhető; az új SAJÁT üres adatokkal indulhat. Ennek megfelelően a `apps/sajat/index.html` első, hitelesített tulajdonosi szinkronja előtt új, tulajdonoshoz kötött tiszta adattárat készít:

- a régi owner namespace kulcsait csak az adott bejelentkezett tulajdonos névteréből üríti, és readbackkel ellenőrzi;
- a munkaidő, vezetés, projektek, GARAGE, beállítások, reminder/milestone és aktív GPS állapot üres alkalmazásállapotból indul;
- a tulajdonoshoz kötött Auto Backup `snapshots` és JOB FILE `files` IndexedDB célstore-jait kiüríti és ellenőrzi;
- a régi globális localStorage és legacy IndexedDB forrásokat nem törli, de sentinel jelöléssel kizárja a normál indulási útvonalból;
- a korábbi személyes felhőrekordot csak aktuális `updated_at` feltételes írással cseréli üres snapshotra; ütközés vagy hálózati hiba esetén nem jelöli késznek a friss indulást;
- a `fresh_start_v1=complete` jelölés csak a helyi adattár, a két IndexedDB store és a felhőírás ellenőrzése után kerül be;
- a korábbi IndexedDB migrációs panel előkészítési és másolási útvonala a tiszta indulás után blokkolt, így régi backup/JOB FILE rekordok nem kerülhetnek vissza.

A tiszta indulás nem törli az Auth-fiókot, nem módosít szerepkört, tagságot, platformadmin jogosultságot vagy Supabase sémát. A `main` és a Pages éles deploy változatlan; a kód csak a PR branch-en van. A CÉGES szervezeti adatok/tagságok törlése nincs ebben a módosításban, mert azok külön szervezeti rekordok és jogosultsági viszonyok; azokat nem szabad a személyes reset részeként automatikusan törölni.

A reset első végrehajtása csak a PR jóváhagyott és telepített verziójában, az adott felhasználó saját böngészőjében történik meg. A GitHub Actions csak a kódot és a szimulált/izolált teszteket ellenőrzi; valódi felhasználói felhőadatot nem módosít.


### Tiszta indulás – aktuális CI

A `22446c7fce2e1b6344e991a3b8cd42db080f09aa` kódállapothoz tartozó ellenőrzések:
- SAJÁT teljes Node regresszió: **494/494 sikeres**, benne a clean-start sorrend, a legacy IndexedDB visszamigrálás tiltása és a legacy localStorage fallback tiltása.
- Storage workflow: minden job sikeres; SAJÁT, CÉGES, KÖZPONTI és shared/root határtesztek.
- Három PWA szintaxis: sikeres.
- Inline JavaScript szintaxis: sikeres.
- Chromium natív IndexedDB: **4/4**, root Service Worker határ: **3/3**.
- Chromium három-PWA böngészős smoke: **25/25**.
- A WebKit natív IndexedDB és WebKit PWA smoke futása az utolsó ellenőrzéskor még folyamatban volt.

CI runok: [storage](https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48722099419) · [inline syntax](https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48722099497) · [three-PWA syntax](https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48722099505) · [Chromium/WebKit IndexedDB and smoke](https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48722099438).


### Tiszta indulás – teljes CI

A clean-start kódhoz a SAJÁT Service Worker cache-verziója `v102`-re emelkedett, így a telepített PWA az új app shellt tölti be. A `bba2a1916e650e83d9352571247713622914a572` kódállapoton mind a négy workflow zöld:
- SAJÁT teljes regresszió: **494/494**.
- CÉGES, KÖZPONTI, shared/root regressziós suite-ok: mind sikeresek.
- Storage/migration workflow: sikeres.
- Három PWA szintaxis és inline JavaScript szintaxis: sikeres.
- Chromium IndexedDB: **4/4**; WebKit IndexedDB: **4/4**.
- Chromium root Service Worker határteszt: **3/3**.
- Chromium PWA smoke: **25/25**; WebKit PWA smoke: **25/25**.

CI: [storage](https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48722408207) · [PWA syntax](https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48722408199) · [inline syntax](https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48722408271) · [Chromium/WebKit browser tests](https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48722408275).

Ezek automatizált, izolált tesztek; nem hajtottak végre valódi felhasználói felhőadat-módosítást. A clean-start tényleges első futása csak a PR merge/deploy után, a felhasználó saját hitelesített böngészőjében történik.


## 2026-12-11 – CÉGES tiszta indulás

A felhasználó jóváhagyta a régi CÉGES munkaidő-, projekt- és JOB FILE-bejegyzések elengedését. A PR-ág új `reset-company-workspace` Edge Functionje szervezetenként egyszer, az első aktív céges vezetői/adminisztrátori belépéskor fut. A platform-admin állapot önmagában nem jogosít céges adattörlésre.

Törlési kör:
- az összes `organization_work_entries` és a hozzájuk tartozó módosítási kérelmek;
- a céges JOB FILE bucket adott szervezethez tartozó összes bináris objektuma (Storage API-n keresztül), valamint a fájlmetaadatok és mappák;
- minden nem-Műhely céges projekt. Ezekhez tartozó projekt-hozzárendelések a meglévő cascade szabály szerint törlődnek.

Kötelezően megmarad a védett `Műhely` alapprojekt és annak projekt-hozzárendelései; a négy alap JOB FILE mappa üresen újralétrejön. A szervezet, tagságok, szerepkörök, meghívások, munkacsoportok, bérbeállítások, havi bérkorrekciók, járművek, vezetési/GPS-előzmények, műszakok, értesítések, Auth-fiókok és a platformadmin jogosultságok nem törlődnek. A törölt projektekre mutató vezetési rekordok `project_id` mezőjét a meglévő FK `ON DELETE SET NULL` szabály nullázza; a vezetési rekordok megmaradnak.

A korábbi munkaidő/projekt/JOB FILE auditadatok törlődnek, egy szervezethez kötött, determinisztikus clean-start auditjelölő marad. A művelet a storage ürítése, DB-rekordok törlése és visszaellenőrzése után lesz késznek jelölve; hiba esetén a CÉGES adatnézet lezárva marad. A normál dolgozó csak a reset sikeres befejezése után látja újra a munkaterületet; ha ő lép be először, a rendszer aktív Cégvezetői/Céges rendszergazdai belépést kér.

Nem kell új adatbázistábla vagy séma-migráció: a marker a meglévő `organization_audit_log` táblában tárolódik. A CÉGES Service Worker cache-verzió `v29`. A Supabase Edge Functiont (`index.ts` és `core.js`) a Pages alkalmazás publikálása előtt kell telepíteni. Eddig csak PR-ág kódmódosítás történt; éles DB, Auth, tagság, szerepkör, platformadmin-jogosultság és Pages deploy változatlan.

A kódhoz tartozó ellenőrzés a `65b4b8324249026d5b2ba77921316c32c4b880c9` commiton: a három PWA szintaxis- és inline-JS workflow sikeres, a teljes CÉGES, SAJÁT, KÖZPONTI, shared/root és storage regressziós suite sikeres; a Deno Edge Function típusellenőrzése és a 11 clean-start helper/boundary teszt sikeres. A későbbi commitok a tesztassertionöket pontosították; a legfrissebb futás eredményét külön ellenőrizzük.


### CÉGES clean-start CI – 2026-12-11

A CÉGES clean-start kódhoz tartozó legfrissebb ellenőrzés a `849aa2995b4f8c917e909a83746ac439183b3049` kódcommiton:
- Deno típusellenőrzés a `reset-company-workspace/index.ts` Edge Functionre: sikeres.
- A clean-start helper/boundary tesztek: **11/11** sikeres.
- A teljes CÉGES regressziós suite: **191/191** sikeres.
- A három PWA szintaxisellenőrzés és inline JavaScript ellenőrzés: sikeres.
- KÖZPONTI és shared/root regressziós suite: sikeres.
- A SAJÁT teljes regressziós és natív IndexedDB futások a CI-ben még futásban voltak a dokumentáció frissítésekor; a CÉGES clean-start elfogadását nem érintik.
