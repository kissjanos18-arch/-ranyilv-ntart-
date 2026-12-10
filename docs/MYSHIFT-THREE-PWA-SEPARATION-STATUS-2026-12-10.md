# MYSHIFT – három PWA szétválasztásának összesített állapota

Dátum: 2026-12-10  
Fejlesztési ág: `architecture/three-app-separation-plan`  
Pull request: #549 – nyitott draft, nem merge-ölt  
Becsült teljes készültség: **65%**

> A százalék a teljes szétválasztási program előrehaladásának mérnöki becslése. Nem tesztlefedettség, nem kiadási készültség és nem azt jelenti, hogy az alkalmazások már biztonságosan élesíthetők.

## Vezetői összefoglaló

A három külön alkalmazáskönyvtár és belépési pont létrejött. Mindhárom PWA külön manifestet, Service Workert, cache-prefixet és alkalmazás-specifikus felületet használ. A közös Auth/DOM/runtime infrastruktúra külön rétegbe került. A CÉGES funkciók külön modulba kerültek, a KÖZPONTI platform-admin felület külön alkalmazáskeretet és jogosultsági policy-t kapott.

A teljes leválasztás azonban még nem kész:
- A SAJÁT monolitikus HTML-ben még maradtak korábbi céges kódutak és kompatibilitási kezelők; a végleges eltávolítás csak a külön CÉGES alkalmazás teljes futásidejű ellenőrzése után biztonságos. A mostani függőségi audit megerősítette, hogy a régi céges logika jelentős része még mindig a SAJÁT `index.html` inline kódjában él (a CÉGES önálló `company.js` modulja kb. 307 KB, de a régi forrás ettől még nem törölhető vakon). A szervezetszintű kiválasztás, a műszaki értesítések és a céges oldalváltás SAJÁT-app-azonosító ellenőrzéssel fail-closed módon leáll. Ezekhez külön határteszt került. A teljes céges funkcióblokk kivágása csak az összes eseménykezelő, háttérfolyamat és DOM-függőség leképezése után következhet. A mostani pontosított névszintű audit 165 egyedi `myshiftCompany...` függvénydeklarációt talált a SAJÁT HTML-ben; mind a 165-nek van megfelelő deklarációja a külön CÉGES `company.js` modulban. A SAJÁT HTML-ben 26 különböző inline eseménykezelő hivatkozik ilyen céges függvényre, és ezek mindegyike feloldható a külön CÉGES modulban. Nincs duplikált céges függvénydeklaráció a vizsgált SAJÁT HTML-ben. Ezt a megfeleltetést új automatikus boundary teszt rögzíti. Ez erős jel arra, hogy a függvénylogika már átkerült, de nem bizonyítja a HTML/DOM, a dinamikusan összeállított hívások vagy az aszinkron háttérfolyamatok teljes függetlenségét; ezért a legacy kódot még nem távolítjuk el. A CÉGES oldalon a `company.js` 242 statikus `$()` DOM-azonosító-hivatkozását is összevetettem a `company-workspace.html` és az `index.html` elemeivel: mind a 242 feloldható a két HTML-réteg együttesében. A workspace HTML-t a `company-bootstrap.js` tölti be a `companyWorkspaceMount` elembe, majd ezt követően tölti be a `company.js` modult. Ez a dinamikus betöltési sorrend külön célzott tesztet kapott. A DOM-ellenőrzés a literális ID-kre terjed ki; futásidőben generált elemeket, CSS-szelektorok teljes viselkedését és az összes aszinkron életciklust nem igazolja. A SAJÁT monolitban külön időzítő- és böngészőoldali mellékhatás-audit is készült: a céges kódrészben 9 időzítőhívás (set/clear timeout és interval) található, köztük GPS-méréshez kapcsolódó interval és térkép-inicializálási késleltetések. A GPS indítását, a céges GPS-térkép inicializálását, a projekt-térkép renderelését és a projekt-helyszín modal megnyitását korábban SAJÁT appazonosító esetén korai visszatéréssel fail-closed módon lezártam. A kiegészítő audit a közvetlen RPC-k mellett további, közvetett Supabase-lekérdezéseket, hálózati kéréseket, GPS-műveleteket, időzítőket és DOM-eseményregisztrációkat végző legacy függvényeket is azonosított. Ezeket egy teljesebb, függvénytörzsekre épülő leltár alapján SAJÁT-módú korai visszatéréssel védtem le. Az új teszt már nem csupán egy kézzel felsorolt részhalmazt ellenőriz: végigvizsgálja az összes `myshiftCompany...` függvénydeklarációt, és hibát jelez, ha bármelyik közvetlen adatbázis-, hálózati, GPS-, időzítő- vagy eseménykezelő mellékhatást tartalmazó függvény nem állítja meg a SAJÁT módban a futást. A CÉGES PWA-ban ez a védelem nem aktiválódik, mert ott az appazonosító `company`. Ez statikus határteszt; futásidejű viselkedést nem bizonyít. Ez statikus határvédelem, nem bizonyítja az összes közvetett hívási útvonal futásidejű viselkedését. Az értesítési badge frissítője már korábban is ugyanilyen guardot tartalmazott, így a 30 másodperces céges értesítési polling nem indulhat SAJÁT módban. A GPS leállító/cleanup útvonalat szándékosan nem tiltottam le, hogy egy esetlegesen már aktív erőforrás lezárása lehetséges maradjon. A változtatásokat célzott boundary teszt rögzíti; tényleges futtatásuk továbbra sincs igazolva.
- A SAJÁT platform-admin maradványainak egy része már eltávolítva: kikerült a régi navigációs címke/oldalcsoport-hozzárendelés, az exportált jelentés admin-stíluslap hivatkozása és a stíluslap offline precache-bejegyzése (cache-verzió: v76). A SAJÁT app-lock blokkolja a régi platform-admin oldalhívásokat. A munkaterület-váltó korábbi felülírási hibája javítva: a CÉGES választás most a külön `../ceges/` PWA-ra irányít, a KÖZPONTI admin pedig továbbra sem érhető el a SAJÁT felületről. A külön CSS-fájl törlését repo-szintű hivatkozásvizsgálat után lehet biztonságosan elvégezni.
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
| SAJÁT alkalmazás kódleválasztása | 70% | Önálló shell és személyes modulok megvannak; régi céges kódmaradványok és végső kivágás nyitott |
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

A kiterjesztett statikus audit eredeti leltára a SAJÁT `index.html` fájlban 165 `myshiftCompany...` függvénydeklarációt talált. A teljes SAJÁT HTML és az összes, abból betöltött helyi SAJÁT/shared JavaScript-modul hivatkozásvizsgálata 49 olyan deklarációt azonosított, amelyre a SAJÁT alkalmazásban sehol nem volt hivatkozás; mind a 38-nak megvan a külön CÉGES `company.js` megfelelője, és egyikre sem találtam külső SAJÁT-modul hivatkozást. Ezeket a 49 nem használt deklarációt eltávolítottam a SAJÁT monolitból. Jelenleg 116 céges függvénydeklaráció maradt. Ezek közül 64 tartalmaz közvetlen adatbázis-, hálózati, geolocation-, időzítő- vagy eseménykezelő mellékhatást; mind a 64 függvény elején megtalálható a SAJÁT appazonosítóra vonatkozó korai visszatérés. A további 52 függvényben a vizsgált mellékhatásminták nem fordulnak elő, de ezeket nem tekintjük automatikusan tiszta vagy eltávolítható kódnak: közöttük UI-renderelők, jogosultsági segédek és más függőségekkel rendelkező funkciók is vannak.

A SAJÁT HTML-ben 26 egyedi céges inline eseménykezelő-hivatkozás maradt. A 49 eltávolított függvény közül 23 közvetlen mellékhatást végzett, 26 pedig nem tartalmazta a vizsgált mellékhatásmintákat. Az eltávolítás iteratív hivatkozásvizsgálattal történt: az első 38 törlése után 8, majd további 3 csak az előző körökben megszüntetett hívások miatt vált árvává. Mind a 26 hivatkozott függvénynek van külön CÉGES `company.js` megfelelője. A régi céges markup még jelen van a SAJÁT HTML-ben, ezért az 52 további, mellékhatásmintát nem tartalmazó függvényt és a legacy markupot nem töröljük addig, amíg az elemek, közvetlen és közvetett hívók, valamint a dinamikusan létrehozott DOM-elemek teljes függőségi térképe nem bizonyítja, hogy eltávolításuk biztonságos. A törlés mostani elhalasztása szándékos adat- és funkcióvédelmi döntés, nem elfelejtett feladat.

A három manifest jelenlegi `start_url` és `scope` értéke egyaránt `./index.html` és `./`. Mivel a három alkalmazás ugyanazon GitHub Pages origin külön útvonalán található, a külön PWA-shell, Service Worker és IndexedDB-név önmagában nem jelent böngésző-origin biztonsági határt. A tényleges origin-elkülönítéshez külön hostnevek/aldomainek vagy külön domainek és külön telepítési célok szükségesek; a GitHub Pages útvonalak önmagukban ezt nem biztosítják. Az originváltás előtt külön, ellenőrzött és visszaállítható helyi adatköltöztetési terv kell, mert a localStorage és IndexedDB az originhez kötött.

A kiterjesztett boundary teszt dinamikusan vizsgálja a legacy céges függvénydeklarációkat, és hibát jelez, ha bármelyik mellékhatást végző függvényből hiányzik a SAJÁT-módú korai visszatérés. Az audit két korábban kimaradt előnézeti útvonalat is feltárt: `myshiftCompanyJobFilePreview` és `myshiftCompanyVaultPreview` közvetlen Supabase Storage signed URL műveletet végeztek; mindkettő megkapta a SAJÁT-módú korai visszatérést. A teszt függvénytörzs-olvasóját regexliterál- és kommenttudatosabbá tettem, mert a régi egyszerű kapcsoszárójel-számláló a `/"/g` mintát tartalmazó függvényeknél félreolvashatta a függvénytörzset. Ez továbbra is célzott statikus forráskód-ellenőrzés, nem teljes JavaScript AST elemzés; nem helyettesíti a böngészőben végzett futásidejű, multi-session és adatvesztés nélküli regressziós vizsgálatot.

## Nyitott, sorrendben végrehajtandó feladatok

1. A CÉGES PWA teljes dinamikus DOM- és futásidejű lefedettségének befejezése; a régi SAJÁT céges kód csak ezután távolítható el.
2. A KÖZPONTI PWA teljes admin munkafolyamatának és minden érzékeny műveletének ellenőrzése külön platform-admin sessionnel.
3. A SAJÁT monolit maradék céges/platform kódjának függőségi alapú eltávolítása. A 79 statikusan tiszta céges segédfüggvény és a régi céges markup csak a teljes hívó-/DOM-függőségi térkép után törölhető.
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

A **65%** azt jelenti, hogy a külön alkalmazáskeretek és a jelentős kódszétválasztási alapok elkészültek, de a teljes program legkockázatosabb záró részei – a maradék kód eltávolítása, az adat- és origin-izoláció, a migráció valós integrációja és a teljes futásidejű igazolás – még hátravannak. A projekt csak ezek lezárása után tekinthető késznek.
