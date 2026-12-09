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

## Következő fejlesztési feladatok

- A céges oldalak, modalok, térképek és dinamikusan létrehozott DOM-elemek teljes lefedettségének ellenőrzése.
- A közös Auth session életciklusának és az alkalmazások közötti kijelentkezési elvárások véglegesítése.
- A céges CSS teljes átnézése, különösen a régi navigációból örökölt szabályok és a mobilnézet szempontjából.
- A KÖZPONTI PWA önálló belépési pontjának és platform-admin moduljának elkészítése.
- A céges forráskód eltávolítása a SAJÁT PWA-ból csak a külön céges alkalmazás ellenőrzése után.

## Ellenőrzési állapot

A források szintaktikai ellenőrzése a különálló céges belépési pont, a céges JavaScript és a közös runtime fájlokra lefutott. A HTML-ben található inline eseménykezelők mindegyikéhez van deklarált függvény, és a régi `nav.glass-nav` JavaScript-szelektorok helyett a céges shell navigációja van bekötve.

Ez a forrásszintű ellenőrzés nem böngészős futásidejű vagy adatbázis-regressziós teszt. A teljes tesztkör a három PWA elkészülte után következik.

A céges függőségi dokumentumok:
- `docs/MYSHIFT_CEGES_JS_LEVALASZTASI_TERV.md`
- `docs/MYSHIFT_CEGES_DOM_FUGGOSEGI_LELTAR.md`

## Hitelesítési események és elavult válaszok elleni védelem

- A közös runtime eseményenként növekvő `revision` értéket ad a feliratkozóknak.
- Az `initialize()` nem írhatja felül az időközben érkezett frissebb Auth-eseményt.
- A `signIn()` és `signOut()` csak akkor publikál tartalék állapotot, ha az Auth-listener nem publikált közben újabb állapotot.
- A céges bootstrap saját session-generációt és felhasználóazonosítót ellenőriz a hálózati lépések után; a régi felhasználóhoz tartozó válasz nem folytathatja az új munkamenet feldolgozását.
- A SAJÁT PWA hitelesítési kódja még a monolitikus példányban található; a közös runtime-ra történő teljes átállítás és a személyes adatok regressziós ellenőrzése külön, későbbi migrációs feladat.


## Céges és központi helyi tárhely audit (30.1.23)

A különálló céges PWA forrásában a felhasználó által választott szervezet azonosítója felhasználónkénti kulcson kerül a böngésző localStorage tárhelyére:

- `myshift_company_org_<auth-user-id>` – az utoljára kiválasztott szervezet azonosítója.

A céges kód a tagságok és az RLS által látható szervezetek újraellenőrzése után használja ezt az értéket; a mentett szervezet csak preferencia, nem jogosultsági bizonyíték. A szervezetváltáskor a kiválasztott azonosító frissül. A `company.js` fájlban nem találtunk IndexedDB-adatbázisnyitást vagy sessionStorage-kulcsot.

Javasolt jövőbeli névtér: `myshift_ceges_org_<auth-user-id>`. Átálláskor a régi kulcsot csak olvasni és másolni szabad, a tagság újbóli szerveroldali ellenőrzésével; régi kulcs törlése nem része az első migrációnak.

A KÖZPONTI PWA vizsgált `index.html` belépési fájljában nem találtunk közvetlen localStorage-, sessionStorage- vagy IndexedDB-használatot. Ez a vizsgált fájlra vonatkozó leltár, nem állítás minden később betöltött központi modulról.

A CÉGES és KÖZPONTI tárhelyprefixek önmagukban nem biztonsági határok. Azonos origin esetén az alkalmazások továbbra is hozzáférhetnek egymás böngészőtárhelyéhez; a valódi hozzáférési határt a szerveroldali RLS/RPC és külön origin adja.


## Önálló CÉGES DOM- és függvényhatár teszt (30.1.26)

Az `apps/ceges/company-boundary.test.js` automatizált, Node beépített tesztfuttatóval futó ellenőrzéseket tartalmaz:

1. A különálló céges munkaterület HTML inline eseménykezelőihez létezik céges modulfüggvény.
2. A céges JavaScript statikus `$("id")` hivatkozásai mind megtalálhatók a különálló céges belépési és munkaterület HTML-ben.
3. A SAJÁT monolitikus példányában még meglévő `myshiftCompany...` függvényeknek van megfelelőjük a különálló céges modulban.
4. A céges modul nem hivatkozik a már eltávolított személyes workspace switcherre.
5. A céges belépési oldal betölti a közös runtime-ot, a DOM segédet, a saját céges modult és feliratkozik a céges session-kezelőre.

A tesztek 5/5 eredménnyel lefutottak. A különálló JavaScript-fájlok és a CÉGES/KÖZPONTI HTML inline JavaScript-blokkjainak szintaktikai ellenőrzése szintén sikeres. A SAJÁT monolitikus HTML inline kódja továbbra sem része az egyszerű HTML-parseres ellenőrzésnek; ezt a workflow dokumentáltan kihagyja.

Ez forráskód- és statikus DOM-határ teszt, nem helyettesíti a böngészős futásidejű, Auth-szerepkörös, céges adatbázis- vagy mobilnézet-tesztet. A teljes regressziós kör továbbra is a három alkalmazás leválasztásának végére marad.


## Önálló céges bootstrap modul (30.1.29)

A céges belépési pont indítási, Auth-session feliratkozási, bejelentkezési és workspace-betöltési logikája külön `company-bootstrap.js` fájlba került. Az `index.html` a közös runtime és DOM segéd után tölti be. A céges üzleti funkciók továbbra is a `company.js` modulban maradnak. A bootstrap szintaxisa a közös GitHub Actions ellenőrzésben külön fut.


## Céges szervezetválasztó saját névtérbe helyezése (30.1.31)

A CÉGES PWA a kiválasztott szervezetet mostantól a `myshift_ceges_org_<user-id>` kulcsba menti. Első indításkor, ha az új kulcs hiányzik, a régi `myshift_company_org_<user-id>` kulcsból olvassa át az értéket, majd ellenőrzi az új kulcs visszaolvasását. A régi kulcsot nem törli. A szervezetválasztó mentése és visszaállítása így már a céges névtérhez kötődik. A SAJÁT alkalmazás régi kompatibilitási írása még megmaradt, ezért a teljes kódszintű leválasztás nem tekinthető befejezettnek.
\nA céges jogosultsági modul a meghívások állapotát (`myshiftCompanyGetInvitationState`) és a védett munkatársak kezelhetőségét (`myshiftCompanyCanManageMember`) is központilag számítja. Ezek kliensoldali felületi szabályok; a meghívó- és tagságmódosító Edge Function/RPC és az RLS szerveroldali ellenőrzései továbbra is kötelezők.\n
A jóváhagyási és projektfelelősi műveletek külön policy-függvényeket használnak. A projektfelelős csak dolgozót rendelhet hozzá vagy távolíthat el; projektfelelősi kinevezés és projektadminisztráció továbbra is adminisztrátori szintű. Az irodai adminisztrátor javítási kérelmeket láthat, de nem bírálhat el. A kliensoldali szabályok mellett az RLS és az RPC-k szerveroldali jogosultság-ellenőrzése változatlanul szükséges.

A munkacsoport-vezető munkaidő-jóváhagyási gombjai csak a `myshift_company_work_scope_members` szerveroldali, aktív munkacsoport-tagsági listája alapján jelennek meg. A scope lekérdezés hibája esetén a jóváhagyási lehetőség zárva marad; ugyanaz a lista szolgál a javítási kérelmek csoporthatárának ellenőrzésére is. A végső engedélyezést továbbra is az adatbázis `myshift_approve_organization_work_entry` RPC-je végzi.


A projekt-hozzárendelés eltávolításának felületi engedélyezése a `myshiftCompanyCanRemoveProjectAssignment` közös policy helperre támaszkodik. Ez a kliensoldali döntés az élő adatbázis `organization_project_members` RLS-szabályaival összhangban kezeli az aktív admin/tulajdonos és a saját projekt dolgozó-hozzárendelését törölni jogosult projektfelelős szerepét. A végső engedélyezést továbbra is az adatbázis RLS végzi.

A projekt-hozzárendelések élő adatbázis-auditja megerősítette a szerveroldali korlátokat: a `project_role` kizárólag `manager` vagy `worker` lehet; az összetett idegen kulcsok biztosítják, hogy a hozzárendelés cége, projektje és tagja összetartozzon; a `(project_id, user_id)` egyedi kulcs kizárja a duplikált hozzárendelést. A projektfelelősök projektlistája és dolgozóválasztója RLS/RPC által korlátozott, a projektadatok létrehozása, módosítása és törlése céges admin/tulajdonosi jogosultsághoz kötött. A felület csak admin/tulajdonos esetén kínál projektfelelősi szerepkörválasztót; a projektfelelős csak dolgozót rendelhet hozzá. Ezek a felületi tesztek nem helyettesítik az adatbázis RLS-ellenőrzését.


### JOB FILE SQL-jogosultságok
A JOB FILE mappák és fájlmetaadatok RLS-védelme mellett a 210-es migráció a táblaszintű jogosultságokat is szűkíti: az `anon`, a `PUBLIC` és a korábban széles default grantot kapó `authenticated` szerepkör összes korábbi táblajogosultságát visszavonja, majd az alkalmazásnak szükséges `SELECT/INSERT/UPDATE/DELETE` műveleteket kizárólag az `authenticated` szerepkörnek adja vissza. Így a RLS-t megkerülő `TRUNCATE`, valamint a szükségtelen `TRIGGER` és `REFERENCES` jogosultságok nem maradnak a kliensszerepkörnél. A migráció a service_role és a táblatulajdonos adminisztratív jogosultságait nem módosítja. A módosítás az adatbázisba csak a migráció telepítésekor kerül; a PR-ben egyelőre forrásként szerepel.


## Projekt- és JOB FILE-hozzáférés külön policy rétege

A JOB FILE felületi jogosultságai a `company-permissions.js` két tiszta függvényére támaszkodnak:

- `myshiftCompanyCanAccessProjectFiles`: aktív céges tagság mellett csak a felhasználóhoz rendelt projekthez ad hozzáférést; a céges adminisztrátorok és tulajdonosok szervezeti szinten hozzáférhetnek.
- `myshiftCompanyCanManageProjectFiles`: a mappák kezelését a céges admin/tulajdonos vagy az adott projekt aktív projektfelelőse végezheti.

A munkatárs másik projektjének hozzárendelése nem jogosít hozzáférésre, és a projektfelelősi jog sem terjed át más projektre. A UI policy önmagában nem biztonsági határ: a tényleges projekt- és fájlhozzáférést az élő adatbázis RLS és a privát Storage bucket szabályai ellenőrzik. A CÉGES boundary és permission tesztek külön fedik le a keresztprojekt-hozzáférés tiltását.

### Élő projekt- és fájlhozzáférési audit

Az aktív Supabase projektben ellenőrizve:
- az `organization_work_entries` SELECT policy a projektfelelős olvasását a `myshift_is_project_manager(project_id)` feltételhez köti;
- a `myshift_is_project_manager` és `myshift_is_project_member` függvény aktív céges tagságot és az adott projektben fennálló saját hozzárendelést ellenőriz;
- az `organization_job_files` és `organization_job_folders` SELECT policy csak céges admin vagy az adott projekt aktív tagja számára enged olvasást;
- a `myshift-job-files` Storage bucket privát, 25 MB korláttal, és a fájl objektumútvonalát a projektmetaadathoz köti.

A jelenlegi élő táblajogosultságok között a JOB FILE táblákon az `anon` és `authenticated` szerepkörnek a szükségesnél szélesebb jogosultságai is láthatók (köztük `TRUNCATE`, `TRIGGER`, `REFERENCES`). A 210-es migráció forrása már szűkíti ezeket, de a migrációt az élő adatbázison külön, jóváhagyott telepítési lépésben kell végrehajtani. Ebben a fejlesztési körben az élő adatbázist nem módosítottuk.


### Projekt-térkép munkaidő-lekérdezésének további szűkítése

A projekt-térkép a munkaidő-bejegyzéseket már nem pusztán szervezeti azonosító alapján kéri le. Előbb a szerver RLS-szabályaival szűrt, a felhasználó számára látható projektlistából állítja össze az engedélyezett projektazonosítókat, majd a munkaidő-lekérdezést ezekre a `project_id` értékekre korlátozza. Üres projektlista esetén nem indít széles lekérdezést, és az eredményeket kliensoldalon is ugyanennek a listának megfelelően szűri. Ez védelmi mélységet ad; a valódi hozzáférési határ továbbra is az adatbázis RLS.


A céges munkaterület-válaszok elfogadásakor a generáció- és szervezetazonosító mellett a közös runtime `isCurrentRevision` függvénye és az aktuális runtime-felhasználó azonosítója is ellenőrzésre kerül. Ez egységesíti a session-váltás utáni érvénytelenítést a SAJÁT és KÖZPONTI alkalmazással.


A céges munkaterület létrehozásának aszinkron RPC-válasza is a közös runtime `isCurrentRevision` ellenőrzésével és a runtime felhasználóazonosítójával kerül elfogadásra. Fiókváltás vagy elavult válasz esetén a régi művelet nem módosíthatja az új munkamenet felületét.


A céges bootstrap Auth-hibakezelése és a tagság-/szervezetbetöltés utáni érvényességi kapu is a közös runtime `isCurrentRevision` szabályát használja. A bootstrap emellett minden hálózati lépés után ellenőrzi a runtime aktuális felhasználóazonosítóját és saját session-generációját. Ez egységesíti a bejelentkezési hibák és a késleltetett tagsági válaszok stale-session védelmét.


## Egységes céges bootstrap Auth-revízió kapu

A céges tagsági bootstrap minden hálózati válaszát a közös runtime `isCurrentRevision` API-jával ellenőrzi. A tagsági, platform-admin és szervezeti lekérdezések után már nem használ külön nyers revízió-egyenlőségvizsgálatot; a regisztrációs hibaág is ugyanazt a közös ellenőrzést alkalmazza. A workspace/session generáció és a runtime felhasználóazonosító ellenőrzése változatlanul megmarad. Ez az elavult válaszok kliensoldali elutasítása, nem helyettesíti az RLS/RPC jogosultsági ellenőrzést.


## Közös DOM és lapozott lekérdezési segédek

A CÉGES alkalmazás az `apps/shared/dom.js` közös modult tölti be a saját bootstrap előtt. A `$` DOM-azonosító lekérő és a `myshiftFetchAllRows` PostgREST-lapozó helper kizárólag technikai segédfunkció: nem kezel tagságot, jogosultságot vagy platform-admin állapotot. A lapozó most már előre elutasítja a hibás lekérdezésgyárat, illetve a nem pozitív vagy nem biztonságos egész oldalméretet, így például nulla oldalmérettel nem indulhat végtelen ciklus. A működés külön Node unit tesztet kapott, a CÉGES boundary teszt ellenőrzi a betöltési sorrendet és a service worker precache-t.


A közös DOM modul névütközésmentes `window.MYSHIFT_DOM` névteret exportál. A CÉGES belépőoldal a modult a bootstrap előtt tölti be, a `company.js` pedig helyi aliasokon keresztül használja a DOM- és lapozósegédet. A modul nem definiál általános globális `$` vagy `myshiftFetchAllRows` változót.


## Közös céges meghívásállapot-szabály

A CÉGES alkalmazás meghívásállapotát az apps/shared/company-invitation-utils.js közös modul számítja. A myshiftCompanyGetInvitationState meglévő globális API változatlan maradt, csak a belső számítás delegál a közös modulra. A közös script a jogosultsági modul előtt töltődik be és a Service Worker app shell része; a cache v22. A működést közös unit teszt és CÉGES boundary teszt védi.


A védett céges tagság felismerése a közös company-invitation-utils modulból történik. A céges adminisztrátorok, cégvezetők és company_owner jogosultsági flaggel rendelkező tagok védelmi szabálya közös, külön unit teszttel.


A CÉGES alkalmazás DOM-elem ID lekérése és PostgREST lapozása mellett a több elemet visszaadó CSS-szelektoros lekérdezések is az `apps/shared/dom.js` közös `MYSHIFT_DOM.querySelectorAll` API-ján keresztül futnak. A wrapper változatlanul a natív `NodeList` eredményt adja vissza; a shell cache v24.
