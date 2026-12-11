# MYSHIFT SAJÁT – felhőszinkron belépési pontok és integrációs szerződés

Állapot: 30.1.104 – a tényleges sync call graph feltérképezése  
Célág: `architecture/three-app-separation-plan`

## Miért szükséges ez a lépés?

A 30.1.103 állapotgép már képes az új műveletek tiltására és a megkezdett műveletek lezárásának követésére, de jelenleg nincs bekötve a futó PWA-ba. Az integrációt nem szabad egyetlen felső szintű függvény köré tenni, mert a jelenlegi kód több közvetlen belépési ponttal és egymásba ágyazott async művelettel rendelkezik.

## Feltérképezett műveleti útvonalak

| Belépési pont | Indítja / érinti | Migrációs kockázat |
|---|---|---|
| `initializeMyshiftCloud()` | Auth session inicializálás, induló `myshiftCloudSyncNow()`, focus/visibility listener | A PWA indulásakor automatikusan szinkron indulhat |
| `myshiftCloudSyncNow()` | owner ellenőrzés, remote read, remote apply, upload, polling | Több await és egymásba ágyazott művelet |
| `myshiftCloudUpload()` | remote read, merge, remote write, conflict read, owner/baseline írás | Közvetlen helyi és felhőírás |
| `myshiftCloudUploadWithRetry()` | retry ciklus, várakozási időzítők, upload, végső remote check | Már megkezdett retry a quiesce után is folytatódhat |
| `myshiftCloudCheckRemote()` | remote pull, apply, merge, upload retry indítása | Polling/focus/visibility útvonalon is elindul |
| `myshiftCloudSchedule()` | 1200 ms késleltetett mentés | Függő timer migráció közben később feltöltést indíthat |
| `myshiftCloudStartPolling()` | 20 másodperces polling timer | A migráció alatt le kell állítani és nem szabad újraindítani |
| `myshiftCloudResolve()` | felhasználói konfliktusfeloldás, remote read vagy upload | Felhasználói művelet közben is változhat az adattár |
| `myshiftCloudClaimLegacy()` | owner kulcs írása, azonnali sync | Tulajdonosi állapotot módosít |
| `myshiftCloudArchiveAndSwitch()` | archívum írás, több régi kulcs törlése, owner törlése, reload | Destruktív fiókváltási útvonal; migrációval kölcsönösen kizárandó |
| Auth callback | user/session váltás, sync indítás/leállítás | Késői callback másik user vagy migrációs állapot alatt |
| `myshiftCloudSignOut()` | pending cancel, session lezárása, lokális sync state reset | Quiesce közben sessionváltás/lezárás lehet |

## Kötelező integrációs szabályok

### 1. Közös gate és műveleti token

Minden hálózati vagy helyi adattárat módosító belépési pontnak műveleti tokent kell kérnie a lifecycle modulból. A tokent `try/finally` ágon kell lezárni. Ha a kapu zárt, az útvonal nem kezdhet új olvasást, írást, apply-t, retry-t vagy pollt.

A belső, egymásból hívott függvényeknél előre el kell dönteni, melyik a műveletgazda. A dupla számlálás elkerülésére a legjobb cél az, hogy a legkülső felhasználói/ütemezett útvonal kapjon tokent, a belső segédek pedig az átadott műveleti kontextust ellenőrizzék.

### 2. Minden await után újraellenőrzés

Az aktív token mellett ellenőrizni kell:
- token generációja még érvényes-e;
- a session user azonos-e a token userével;
- a lifecycle állapot még engedélyezi-e az adott művelet folytatását;
- a művelet nincs-e megszakítva.

A remote read/write válasz önmagában nem jogosít fel késői localStorage írásra vagy `myshiftCloudApply()` futtatására.

### 3. Időzítők és retry-k

A quiesce kéréskor:
- `myshiftCloudTimer` törlendő és nullázandó;
- `myshiftCloudPollTimer` leállítandó;
- a retry-várakozásnak megszakíthatóvá kell válnia;
- `myshiftCloudSyncAfterSave` és `myshiftCloudSavePending` nem maradhat félrevezető állapotban;
- a migráció nem léphet tovább, amíg az aktív műveletek és a timer/pending számlálók nullák.

A sima `clearTimeout` nem szakít meg már futó fetch-et. Az AbortController használatát a Supabase SDK-val és a jelenlegi retry stratégiával külön kompatibilitási vizsgálat után lehet bevezetni; addig a generációs ellenőrzésnek kell kizárnia a késői eredményeket.

### 4. Remote apply és local write

A következő helyek külön védelmet igényelnek:
- `myshiftCloudApply()`;
- `myshiftCloudSetBaseline()`;
- owner kulcs írása;
- a személyes adatok mentése a régi localStorage kulcsokra.

A migrációs quiesce után egyik sem futhat le. Az új névtér aktiválása után csak az új adattár adapter írhat.

### 5. Kölcsönös kizárás a destruktív fiókváltással

A `myshiftCloudArchiveAndSwitch()` régi kulcsokat töröl. Ez nem része a migrációnak, és a jelenlegi fiókváltási viselkedést nem szabad átírni. A migrációs állapotban azonban az útvonalat tiltani kell, illetve fiókváltás előtt a lifecycle-t biztonságos legacy állapotba kell visszaállítani vagy kézi recovery-t kérni.

## A biztonságos integráció sorrendje

1. A lifecycle modult betölteni a cloud-sync engine előtt vagy után, de az inline app-kód előtt; induláskor csak explicit, migrációs állapotot olvasó bootstrap engedélyezheti a `legacy-active` állapotot.
2. Egyetlen sync operation wrapper létrehozása: token start, user/generation check, `try/finally` finish.
3. Először a közvetlen remote belépési pontokat bekötni: sync-now, upload/retry, remote check, conflict resolve.
4. Ezután a timer/poll és auth callback útvonalakat bekötni.
5. Quiesce orchestrator: új műveletek tiltása, save/poll/retry timer törlése, aktív műveletek lezárásának megvárása.
6. Coordinator bizonyíték csak a lifecycle számlálóiból és friss owner/baseline ellenőrzésből állítható elő; konstans vagy kézzel megadott nulla számláló nem fogadható el.
7. Csak a fenti integráció után lehet migrációs másolást egy külön, explicit felhasználói műveletként előkészíteni.

## Ebben az egységben érintetlen maradt

- Nem változott a `apps/sajat/index.html` vagy a működő sync logika.
- Nem töltöttük be a lifecycle modult a PWA-ba.
- Nem állítottuk le a felhőszinkront és nem módosítottunk retry/poll timer működést.
- Nem írtunk/töröltünk helyi vagy felhőadatot.
- A 30.1.103 állapotgép és tesztjei változatlanok.

A következő egységben a közös műveleti wrapper és a quiesce orchestrator integrációja kezdődhet meg, első körben úgy, hogy a legacy működés explicit engedélyezett állapotban változatlan maradjon, a migrációs mód pedig még ne legyen aktiválható.


## 30.1.108 – Retry és párhuzamos feltöltés várakozási útvonalának auditja

A jelenlegi SAJÁT PWA kódjának célzott ellenőrzése alapján három külön várakozási mechanizmust kell a quiesce folyamatba bevonni.

| Hely | Jelenlegi viselkedés | Quiesce szempont |
|---|---|---|
| `myshiftCloudUploadWithRetry()` | A sync engine `retryDelays()` értékei 2000, 5000 és 10000 ms. Legfeljebb négy feltöltési kísérlet; csak átmenetinek minősített kivétel után várakozik. | Sima `setTimeout`-Promise, nincs a lifecycle timer-nyilvántartásban. |
| `myshiftCloudUpload()` feltöltési zár | Amíg `myshiftCloudUploading` igaz, 100 ms-onként ellenőrzi a user/generáció állapotát. | Ez is sima, nem nyilvántartott várakozás. |
| `myshiftCloudSchedule()` | 1200 ms után indítja a retry folyamatot. | Külön mentési timer; a meglévő cancel útvonal törli és nullázza. |
| Polling | 20 másodperces `setInterval`. | Leállítható, de a már elindított callback saját műveletét külön tokennel kell védeni. |

A retry ciklus minden várakozás után újra ellenőrzi a generációt és a userazonosságot. Fiókváltáskor a generáció növelése megakadályozza az újabb feltöltési kísérletet, de a várakozás nem szűnik meg azonnal. A feltöltési zárolásra várás a függvény `try` blokkján kívül történik, ezért a jövőbeli műveleti wrappernek ezt a szakaszt is le kell fednie.

### Integrációs döntés

- A retry várakozást a lifecycle adapter megszakítható `createDelay()` / `delay()` API-jára kell átvezetni.
- A 100 ms-os feltöltési zárvárakozás szintén megszakítható legyen.
- Minden várakozás és hálózati `await` után ellenőrizni kell a user/generáció/token kontextust.
- A retry csak a jelenlegi szabályok szerint átmenetinek minősített kivételnél ismételhet.
- Az AbortController bevezetését ez az audit nem engedélyezi; a Supabase kérés megszakításának kompatibilitását külön kell vizsgálni.

### E lépés határa

Ez kizárólag kód-audit és dokumentáció. Az `apps/sajat/index.html`, a `cloud-sync-engine.js`, a retry idők, a feltöltési zár, a polling és az éles szinkron viselkedése nem változott. Nem történt helyi vagy felhőadat-módosítás, és migráció nem indult.


## 30.1.112 – SAJÁT retry- és feltöltési várakozások lifecycle-integrációja

A SAJÁT PWA most betölti a migrációs lifecycle és a cloud-sync lifecycle adapter modulokat a cloud-sync engine és az inline alkalmazáskód előtt. Az alkalmazás egyetlen, legacy módban induló adapterpéldányt hoz létre; ez önmagában nem indít migrációt, nem változtat adattárat, és nem kapcsolja át az adatnévteret.

A két korábban sima időzített várakozás átkerült az adapter createDelay() API-jára:
- a retry ciklus 2000 / 5000 / 10000 ms-os várakozásai;
- a párhuzamos feltöltési zár 100 ms-os várakozása.

A pending várakozások külön nyilvántartást kapnak. A meglévő myshiftCloudCancelPending() először megszakítja ezeket, majd változatlanul elvégzi a korábbi retry-generáció-, mentési timer- és polling-timer törlést. A várakozás megszakítása után mindkét útvonal ellenőrzi a régi generációt és a felhasználóazonosságot, így nem indul újabb retry és nem lép be a feltöltési zárba stale session esetén.

A retry darabszáma, a késleltetések, a retryable hibák kiválasztása, a felhőírás, a konfliktuskezelés és a sikeres mentés utáni állapotkezelés változatlan maradt.

### Integrációs határ és korlátozás

Ez a lépés kizárólag a retry és a feltöltési zár várakozásait regisztrálja az adapterben. A teljes remote read/write/apply művelet még nincs lifecycle operation tokennel körülvéve; a polling callback, a 1200 ms-os mentési timer és a focus/visibility ellenőrzés sincs teljesen a coordinator alá rendelve. Emiatt a migrációs quiesce továbbra sem aktiválható biztonságosan, és tényleges adattárolási migráció nem indulhat.

A közös Auth, a legacy localStorage kulcsok, a két IndexedDB adatbázis, a JOB FILE Blobok, a személyes felhőszinkron tartalma és az éles Supabase-adatbázis nem változott. Új célzott forrásszerződés-teszt ellenőrzi a scriptbetöltési sorrendet, a két várakozási útvonalat, a cancel bekötést és a retry-szabályok megőrzését.



## 30.1.113 – SAJÁT felhőfeltöltés lifecycle-műveleti tokennel

A tényleges feltöltési útvonal most a cloud-sync lifecycle adapter `run("write", userId, ...)` műveletén keresztül fut. Az eredeti feltöltési implementáció változatlan belső sorrenddel a `myshiftCloudUploadCore()` függvénybe került; a nyilvános `myshiftCloudUpload()` wrapper a művelet előtt ellenőrzi a fiókazonosítót, sessionhöz köti a lifecycle példányt, majd tokennel futtatja a teljes core útvonalat.

A token hatókörébe tartozik a remote read, a remote verzió/ütközés vizsgálata, az esetleges háromutas merge és helyi apply, a remote write, a konfliktus utáni remote read, a baseline/owner frissítés és a sikeres mentés státuszfrissítése. A core belső generáció- és user-ellenőrzései változatlanul megmaradtak; a lifecycle wrapper további stale eredmény- és hibadobást végez.

Az adapter sessionUserId értéke már nem egy mesterséges fix azonosító: az első feltöltés előtt a tényleges, bejelentkezett felhasználóhoz kötődik. Ha a lifecycle még aktív másik műveletet tart nyilván, a fiók újrakötése fail-closed módon nem történik meg, és a feltöltés nem indul el.

Ez a módosítás még nem teszi teljesen migrációkésszé a PWA-t: a kezdeti sync/pull, a polling és az önálló remote ellenőrzés még nincs saját lifecycle tokennel védve; a 1200 ms mentési timer és a 20 másodperces polling timer nyilvántartása is külön következő lépés. Quiesce vagy tényleges adattárolási migráció továbbra sem aktiválódik. Helyi adatok, IndexedDB, JOB FILE Blobok, Auth-session és Supabase rekordok tartalma nem módosult.

A célzott integrációs tesztek ellenőrzik a write token wrapper jelenlétét, a session bindinget és az eredeti generation/owner ellenőrzések megőrzését.



## 30.1.114 – SAJÁT pull, polling, konfliktusfeloldás és fő időzítők lifecycle-integrációja

A kezdeti kétirányú szinkronizálás a `myshiftCloudSyncNowCore()` implementációt megtartva `run("pull", userId, ...)` wrapperen keresztül fut. A 20 másodperces remote ellenőrzés `run("poll", userId, ...)` műveletet kapott, a konfliktusfeloldás pedig `run("apply", userId, ...)` tokennel fut. A meglévő upload wrapper változatlanul külön write műveletet indít; a pull/poll műveletből indított nested write ugyanahhoz a fiókhoz kötött sessionben működik.

A 20 másodperces polling intervallum és az 1200 ms-os mentési debounce timer most lifecycle timer-regisztrációt kap. Természetes timer-lejáratkor a regisztráció felszabadul; normál leállításkor vagy fiók/session megszakításkor a cancel callback törli az időzítőt és nullázza a hozzá tartozó helyi handle-t. A meglévő cancelPending útvonal előbb megszakítja a lifecycle-hez kötött várakozásokat és időzítőket, majd a korábbi sync-engine timer/generáció törlést is végrehajtja.

A sync/poll/apply wrapper-ek a tényleges bejelentkezett user ID-jához kötött lifecycle sessiont ellenőrzik. A meglévő owner guard, konfliktusállapot, merge logika, remote verzióellenőrzés és felhasználói felület visszajelzése megmarad.

A tényleges quiesce és adatmásolás továbbra sincs bekapcsolva. A fókusz/visibility eseményből indított ellenőrzés ugyanazon védett poll wrapperen fut. A fiókváltás archíválási útvonalát külön kell kölcsönösen kizárni a migrációval, és a session callbackek teljes sorrendjét még külön auditálni kell. Az éles adatok és Supabase rekordok változatlanok.



## 30.1.115 – Fiókváltás, kijelentkezés és Auth-session sorba rendezése

A lifecycle adapter új `waitForIdle(timeout)` és `waitForQuiescence(timeout)` metódusokat kapott. Ezek időkorlátos, fail-closed várakozások: az első az aktív műveletek és regisztrált időzítők teljes kiürülését, a második a quiesce befejeződését várja meg. Időtúllépés esetén egyik sem enged tovább.

A SAJÁT PWA Auth eseménykezelése most azonosítja a tényleges felhasználóváltást. Felhasználóváltáskor leállítja a függő mentési/polling várakozásokat, érvényteleníti a korábbi generációt, törli az előző fiók memóriabeli konfliktus- és baseline állapotát, majd csak a korábbi műveletek lezárása után köti át a lifecycle sessiont. Az induló session, a kézi bejelentkezés és a regisztráció ugyanazt a session-előkészítő utat használja.

A konfliktusfeloldás az alkalmazásra kerülő helyi változtatás előtt és a távoli verzió lekérése után is ellenőrzi a műveleti tokent és a tényleges bejelentkezett felhasználó azonosságát, így egy közben bekövetkező fiókváltás nem engedi a régi fiók konfliktusának késői alkalmazását.\n\nA lifecycle időzítő-regisztráció quiesce állapotban új időzítőt már nem enged létrehozni; ez megakadályozza, hogy egy későn visszatérő szinkronművelet a quiesce után új pollingot indítson. A kezdeti pull a beágyazott feltöltés befejezése után ismét ellenőrzi a fiókazonosságot és a generációt, mielőtt új pollingot indítana.\n\nA kijelentkezés az aktív felhőműveletek kiürüléséig vár; időtúllépés esetén nem hajtja végre a kijelentkezést. A helyi adatokhoz nem nyúl.

Az „archiválás és fiókváltás” először quiesce állapotba lép, megszakítja a regisztrált időzítőket, és megvárja az összes aktív lifecycle művelet végét. Ezután read-only `indexedDB.databases()` leltárt kér. Ha a két régi vagy két új névtérhez tartozó személyes IndexedDB-adatbázis bármelyike létezik, a fiókváltást blokkolja, visszaállítja a legacy sync állapotot, és nem töröl helyi adatot. Ez szándékos: a JOB FILE Blobok és az automatikus mentések teljes, tulajdonosonkénti archiválása még nincs bekötve. Ha a leltár API nem érhető el, szintén fail-closed módon leáll.

Ha nincs személyes IndexedDB-adatbázis, a JSON-archívum létrehozása után törli a régi fiókhoz tartozó helyi adatkulcsokat és a régi felhő-baseline-t, majd újratölti az alkalmazást. A Supabase táblákhoz, felhőadatokhoz és az éles adatbázishoz ez a lépés nem nyúl.


## 30.1.116 – Tulajdonoshoz kötött felhőszinkron lezárása és eredmény-visszajelzés

A kezdeti pull és az első feltöltés most explicit eredményobjektumot ad vissza (synchronized, conflict-review-required, retry-required, illetve tulajdonosi felülvizsgálat). A migráció aktiválása nem a korábbi globális myshiftCloudReady / myshiftCloudPending változókból következtet a sikerre: a sync művelet eredményét ellenőrzi, és csak igazolt synchronized státuszt jelöl sikeresnek.

A feltöltési útvonal ugyancsak explicit eredményt ad vissza a sikeres, verzióellenőrzött remote write, a konfliktus és a stale munkamenet esetére. A feltöltés után a baseline és a tulajdonosi állapot csak az aktuális lifecycle/session ellenőrzésével frissülhet.

A konfliktusfeloldás:
- a „felhő” választás előtt újra lekéri a teljes legfrissebb rekordot, és csak akkor alkalmazza, ha az még azonos a felhasználónak megmutatott függő változattal;
- a „helyi” választás csak igazolt, sikeres feltöltés után törli a konfliktusjelzést;
- közben változott felhőrekord vagy sikertelen feltöltés esetén a konfliktus megmarad.

Az első szinkron helyi-adat felismerése már az owner-scoped personal_snapshot_v1 rekordot is figyelembe veszi. Így egy csak beállításokat vagy más, tömbökben nem megjelenő személyes adatot tartalmazó tulajdonosi snapshot sem minősül üres eszköznek, és nem írható felül automatikusan a felhőből.

Eltávolítottuk a korábbi, két konkrét naptári dátumhoz kötött automatikus örökbefogadási kivételt. Baseline nélküli eltérő helyi és távoli adatoknál az általános különbségvizsgálat és a kézi konfliktusfeloldás érvényesül.

A SAJÁT inline JavaScript teljes parse-ellenőrzése új CI regressziós teszt lett; ez egy korábban hibásan lezárt jelentés-HTML stringet is feltárt és javított.

### Ellenőrzés és határ

A célzott GitHub Actions tárolási/szétválasztási workflow a legutóbbi kódcommiton 342/342 teszttel, 0 hibával zárult.

A Supabase myshift_user_data tábla saját user_id-hoz kötött RLS-szabályait a 2026-12-10-i read-only biztonsági audit már rögzíti; ehhez a munkaszakaszhoz nem kellett élő sémát vagy policy-t módosítani.

Határ: a meglévő felhő payload a munkaidő-bejegyzéseket, vezetési adatokat, projekteket, beállításokat és GARAGE járműveket kezeli. A JOB FILE mellékletek Blobjai külön, tulajdonoshoz kötött IndexedDB-ben maradnak; ez a munkaszakasz nem állítja, hogy ezek már Supabase Storage-ba is szinkronizálódnak. A valódi, felhasználói fiókkal és több eszközzel végzett éles smoke tesztet a kód/CI nem helyettesíti.

A változtatások az architecture/three-app-separation-plan ágon vannak. A main és az éles Supabase-adatok nem módosultak.
