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
