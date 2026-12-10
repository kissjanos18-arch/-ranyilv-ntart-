# MYSHIFT – három PWA szétválasztásának összesített állapota

Dátum: 2026-12-10  
Fejlesztési ág: `architecture/three-app-separation-plan`  
Pull request: #549 – nyitott draft, nem merge-ölt  
Becsült teljes készültség: **68%**

> A százalék a teljes szétválasztási program előrehaladásának mérnöki becslése. Nem tesztlefedettség, nem kiadási készültség és nem azt jelenti, hogy az alkalmazások már biztonságosan élesíthetők.

## Vezetői összefoglaló

A három külön alkalmazáskönyvtár és belépési pont létrejött. Mindhárom PWA külön manifestet, Service Workert, cache-prefixet és alkalmazás-specifikus felületet használ. A közös Auth/DOM/runtime infrastruktúra külön rétegbe került. A CÉGES funkciók külön modulba kerültek, a KÖZPONTI platform-admin felület külön alkalmazáskeretet és jogosultsági policy-t kapott.

A teljes leválasztás azonban még nem kész:
- A SAJÁT monolitból a CÉGES futásidejű kódját jelentősen tovább választottam: a korábban megmaradt 115 `myshiftCompany...` függvénydeklarációt, 59 céges állapotváltozót és a céges JOB FILE bucket-konstanst eltávolítottam. A 115 függvény mindegyikének megvan a külön CÉGES `company.js` megfelelője. A 25 különböző céges inline eseménykezelő 32 előfordulása nem aktív SAJÁT markupban volt, hanem 9 régi céges függvény által előállított sablonban; ezek a függvények nem kaptak külső hívást a SAJÁT HTML-ből vagy a 16 betöltött helyi SAJÁT/shared modulból. A sablonokat előállító függvények eltávolítása után a SAJÁT HTML-ben 0 `myshiftCompany...` azonosító és 0 céges inline eseménykezelő maradt. A külön CÉGES modul és workspace érintetlen maradt. A maradék céges CSS-szelektorok, régi oldalazonosítók és egyéb platform-maradványok külön auditja még szükséges. A CÉGES oldalon a `company.js` 242 statikus `$()` DOM-azonosító-hivatkozását továbbra is összevetettük a `company-workspace.html` és az `index.html` elemeivel: mind a 242 feloldható a két HTML-réteg együttesében. A workspace HTML-t a `company-bootstrap.js` tölti be a `companyWorkspaceMount` elembe, majd ezt követően tölti be a `company.js` modult. Ez a betöltési sorrend külön célzott tesztet kapott. A DOM-ellenőrzés a literális ID-kre terjed ki; futásidőben generált elemeket, CSS-szelektorok teljes viselkedését és az összes aszinkron életciklust nem igazolja.
- A SAJÁT platform-admin maradványainak egy része már eltávolítva: kikerült a régi navigációs címke/oldalcsoport-hozzárendelés, az exportált jelentés admin-stíluslap hivatkozása és a stíluslap offline precache-bejegyzése (cache-verzió: v79). A SAJÁT app-lock blokkolja a régi platform-admin oldalhívásokat. A munkaterület-váltó korábbi felülírási hibája javítva: a CÉGES választás most a külön `../ceges/` PWA-ra irányít, a KÖZPONTI admin pedig továbbra sem érhető el a SAJÁT felületről. A külön CSS-fájl törlését repo-szintű hivatkozásvizsgálat után lehet biztonságosan elvégezni.
- A CÉGES felület dinamikus DOM-elemeinek, modaljainak, térképeinek és teljes mobil/asztali működésének böngészős ellenőrzése hátravan.
- A KÖZPONTI alkalmazás teljes modul- és dinamikus betöltési láncának ellenőrzése, valamint a platform-admin műveletek böngészős szerepkörös tesztje hátravan.
- A SAJÁT cloud-sync lifecycle és a másoló/restore engine közötti végleges, tényleges alkalmazásintegráció még nincs kész. A migráció nincs bekapcsolva.
- A három PWA jelenleg azonos origin alatti külön útvonalakon működik. A manifest- és cache-elkülönítés nem jelent böngészőszintű localStorage/IndexedDB biztonsági határt. A valódi origin-szintű izolációhoz külön domain/origin és külön költözési terv szükséges.
- A teljes böngészős, többfiókos, offline/cache és mobil Safari regressziós teszt még hátravan.

## Részterületi készültség – becslés

| Terület | Becsült készültség | Megjegyzés |
|---|---:|---|
| Három alkalmazás célstruktúrája és külön belépési pontjai | 100% | SAJÁT, CÉGES, KÖZPONTI könyvtár és HTML belépési pont megvan |
| Manifest, Service Worker, cache és telepítési határok | 95% | Statikus boundary tesztek megvannak; valódi eszközös telepítési/offline teszt kell |
| Közös Auth/DOM/runtime réteg | 85% | Közös infrastruktúra megvan; teljes, három alkalmazáson átívelő futásidejű ellenőrzés szükséges |
| SAJÁT alkalmazás kódleválasztása | 82% | A céges függvények és állapotváltozók kikerültek; maradék CSS-, oldalazonosító- és futásidejű határok auditja nyitott |
| CÉGES alkalmazás leválasztása | 75% | Önálló shell, workspace, 174 függvényes modul, jogosultsági és riportmodulok megvannak; teljes DOM/futásidejű lefedés nyitott |
| KÖZPONTI alkalmazás leválasztása | 70% | Önálló shell, admin policy és külön modul megvan; teljes admin munkafolyamat és dinamikus függőségek ellenőrzése nyitott |
| Személyes tárhely- és cloud-sync migráció | 45% | Leltár, lifecycle, owner binding, journal, copy/restore motor és célzott tesztek elkészültek; alkalmazásintegráció és végrehajtás nincs |
| Valódi böngésző/origin szintű adatizoláció | 15% | A korlátozás és a cél ismert; külön origin/domain még nincs bevezetve |
| Végső integráció, E2E és kiadásra kész állapot | 25% | Statikus boundary tesztek és workflow-k megvannak; sikeres CI és teljes böngészős regresszió nincs igazolva |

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

Az eredeti SAJÁT `index.html` leltár 165 `myshiftCompany...` függvénydeklarációt talált. Az első iteratív tisztítás 49 nem hivatkozott függvényt távolított el (38 + 8 + 3), majd a céges járműfigyelő modal SAJÁT-ban maradt példányával együtt a kizárólagos modal-kezelő is kikerült. A következő hívásigráf-audit a maradék 115 függvény mindegyikéhez talált külön CÉGES `company.js` megfelelő implementációt, de a korábbi elemzés a függvények által előállított HTML-sablonokban lévő eseménykezelőket tévesen aktív SAJÁT belépési pontnak tekintette.

A pontosított audit a 25 különböző céges eseménykezelő 32 előfordulását 9 legacy függvény sablonjához kötötte. Mind a 115 függvénydeklaráció a SAJÁT HTML-ben volt, és egyikre sem találtam deklarációkon kívüli hivatkozást. A 16 betöltött helyi SAJÁT/shared JavaScript-modulban sem volt hivatkozás ezekre a 115 függvénynévre; a `shared/work-entry-utils.js` öt kompatibilitási aliasa külön helperneveket exportál, nem ezeket a törölt deklarációkat. A külön CÉGES `company.js` mind a 115 megfelelő függvényét megtartottam.

Ennek alapján a SAJÁT `index.html` fájlból eltávolítottam mind a 115 céges függvénydeklarációt (összesen körülbelül 205 KB kódot), majd a kizárólag ezekhez tartozó 59 céges állapotváltozót és a `MYSHIFT_COMPANY_JOBFILE_BUCKET` konfigurációs konstans SAJÁT-példányát is. A CÉGES `company.js` saját bucket-konfigurációja és függvényei változatlanok. A törlések után a SAJÁT HTML-ben 0 `myshiftCompany...` azonosító, 0 céges függvénydeklaráció és 0 céges inline eseménykezelő maradt.

A takarítás során 15 magában álló `async` token és egy hibás `async let` állapotsor is előkerült az aktív scriptben; ezek nem tartoztak működő függvényhez, ezért eltávolítottam őket. A célzott boundary teszt most azt ellenőrzi, hogy a SAJÁT shell nem tartalmaz céges függvényeket, állapotazonosítókat, inline eseménykezelőket vagy orphan `async` sorokat, miközben a külön CÉGES modul megtartja a saját routerét, munkatárs-folyamatát és JOB FILE bucket-konfigurációját.

A SAJÁT HTML-ben még 7 régi céges oldal-/panelazonosító szerepel CSS-szelektorokban, továbbá több céges stílusblokk maradt. Ezek nem aktív markup-elemek, de a CSS-réteg teljes eltávolítása előtt a szelektorok és a közös stílusok határát még ellenőrizni kell. Ez a statikus audit nem helyettesíti a böngészős futásidejű, többfiókos és adatvesztés nélküli regressziós vizsgálatot.


## Nyitott, sorrendben végrehajtandó feladatok

1. A CÉGES PWA teljes dinamikus DOM- és futásidejű lefedettségének befejezése, különösen a modalok, térképek és mobil/asztali munkafolyamatok.
2. A KÖZPONTI PWA teljes admin munkafolyamatának és minden érzékeny műveletének ellenőrzése külön platform-admin sessionnel.
3. A SAJÁT maradék céges CSS-szelektorainak, panelazonosítóinak és platform-admin örökségének függőségi alapú eltávolítása; a közös stílusokat és személyes felületeket változatlanul kell megőrizni.
4. A cloud-sync lifecycle valós műveleti számlálóinak, időzítőinek, retry/poll útvonalainak és a migrációs coordinator bizonyítékainak végleges összekötése a copy/restore engine-nel.
5. A localStorage, IndexedDB automatikus mentések és JOB FILE Blobok migrációjának csak explicit, visszaállítható és ellenőrzött előkészítése. A migráció bekapcsolása külön jóváhagyásig tilos.
6. A külön origin/domain célarchitektúra megvalósítása külön hostnevekkel, majd a böngésző-originhez kötött helyi adatok ellenőrzött, visszaállítható költöztetése.
7. Sikeres CI futások, majd a fejlesztési sorozat végén teljes többfiókos, több szerepkörös, mobil Safari, asztali, offline/cache és adatbiztonsági regresszió.
8. Kiadási terv, PWA telepítési útvonalak, cache-frissítési és visszaállítási eljárás ellenőrzése.

## Tesztelési állapot

A repositoryban több tucat célzott Node teszt és két GitHub Actions workflow található. A statikus tesztek létezése nem bizonyítja, hogy a teljes tesztcsomag sikeresen lefutott. A legutóbbi ellenőrzéskor a PR aktuális commitjához nem jelent meg workflow run vagy combined status; ezért zöld CI-t nem állítunk.

A 49 IndexedDB copy-engine teszteset a tesztfájlban szereplő tesztdefiníciók száma; a tényleges Node-futtatás nincs igazolva. A teljes regressziós tesztet a fejlesztések végére hagyjuk, ahogy a projekt munkamenete előírja.

## Biztonsági és változtatási korlátok

- A `main` branch és az éles PWA nem módosítható ebben a fejlesztési körben.
- Éles Supabase séma, RLS-policy, RPC vagy adat nem módosítható külön jóváhagyás nélkül.
- Legacy localStorage és IndexedDB adatbázis nem törölhető és nem írható át migrációs próba címén.
- A migrációs motor nincs az alkalmazás indulásába bekötve és nem fut automatikusan.
- A kiszivárgott jelszavak vizsgálati funkciója kikapcsolva marad.
- A PR #549 nyitott draft marad; nem merge-öljük.

## A százalék értelmezése

A **68%** azt jelenti, hogy a SAJÁT alkalmazásból a régi céges függvény- és állapotkód kikerült, és a három külön alkalmazás alapjai rendelkezésre állnak. A teljes program záró kockázatai – a maradék CSS- és platform-határok, a CÉGES/KÖZPONTI futásidejű igazolása, az adat- és origin-izoláció, a migráció valós integrációja és a teljes regressziós teszt – még hátravannak. A projekt csak ezek lezárása után tekinthető késznek.
