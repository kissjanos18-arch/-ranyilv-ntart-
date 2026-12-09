# MYSHIFT SAJÁT

A SAJÁT PWA külön belépési pontja és telepítési csomagja ebben a könyvtárban található.

## Elkészült leválasztási elemek

- `index.html`: külön SAJÁT belépési oldal, a személyes felület meglévő megjelenésének és funkcióinak alapjával.
- `manifest.webmanifest`: saját alkalmazásnév, ikon, scope és start URL.
- `service-worker.js`: külön `myshift-sajat-pwa-` cache-prefix.
- A céges munkaterület HTML-panelje és a központi adminisztrációs HTML-panelje eltávolítva.
- A munkaterület-választó és a céges értesítési fejlécgomb eltávolítva.
- A 14 személyes navigációs oldal megmaradt.
- A céges meghívás-elfogadás, céges hozzáférés-ellenőrző polling és céges workspace-visszaállítás nem fut a SAJÁT alkalmazásban.
- A meglévő személyes helyi adattárolási kulcsok megmaradtak: `works`, `drives`, `projects`, `settings`, `myshift_garage_vehicles_v1`, valamint a kapcsolódó régi migrációs/archív kulcsok.

## Még szükséges a kiadás előtt

- A közös JavaScriptből a céges és platform-admin funkciómodulok tényleges kiszervezése/kivágása; a jelenlegi HTML-ben ezek egy része még megmaradt, bár a hozzájuk tartozó felületek már nincsenek jelen.
- A közös hitelesítési runtime használata már bekötve van: a SAJÁT PWA a `window.MYSHIFT_RUNTIME` kliensét, `initialize()`, `subscribe()`, `signIn()`, `signUp()`, `resetPasswordForEmail()`, `updateUser()` és `signOut()` műveleteit használja.
- A személyes felhőszinkron a `cloud-sync-engine.js` tiszta adatkezelő modulra támaszkodik, és a közös runtime kliensét használja; a szinkronmotor önmagában nem kezel Auth-sessiont.
- A hitelesítési visszatérési értékek és a személyes felhőszinkron célzott futásidejű ellenőrzése még hátravan.
- JavaScript szintaktikai és böngészős futási ellenőrzés, valamint a személyes funkciók regressziós ellenőrzése.
- A külön domainre költözéskor a böngésző-originhez kötött helyi adatok migrációjának megtervezése.

## Fontos adatmegőrzési megjegyzés

A SAJÁT PWA jelenleg a közös alkalmazás eredeti Supabase projektjéhez és a meglévő személyes felhőadat-táblához kapcsolódik. A külön HTML/PWA önmagában nem jelent külön adatbázist vagy teljes szerveroldali izolációt. A külön domainre költözés a localStorage/IndexedDB tartalmat nem viszi át automatikusan; ehhez külön, ellenőrzött migráció szükséges.

Ez a könyvtár fejlesztési állapotú, nem kiadásra kész. A `main` ágat és az éles PWA-t ez a munka nem módosítja.


## Személyes adatok és fiókváltás – forráskód-audit (30.1.17)

- A személyes felhőszinkron a `myshift_local_owner_v1` helyi tulajdonosjelzővel köti az eszközön lévő személyes adatkészletet egy felhasználói azonosítóhoz.
- Ha másik felhasználó jelentkezik be, a szinkron ellenőrzi a helyi tulajdonost. Eltérő tulajdonos esetén nem tölti fel automatikusan a korábbi fiók helyi adatait; megerősítési/egyeztetési folyamatot kér.
- A hálózati szinkronműveletek a felhasználói azonosítót és a szinkron-generációt is ellenőrzik a válasz feldolgozása előtt, így egy korábbi fiókhoz indított késői válasz nem folytathatja az új fiók szinkronját.
- Kijelentkezéskor a függő mentési/újrapróbálkozási és polling feladatok leállnak, a felhőszinkron állapota ürül; a helyi személyes adatok szándékosan megmaradnak.
- A jelenlegi modell egy helyi személyes adatkészletet tart fenn böngészőprofilonként, nem külön helyi adatkészletet minden bejelentkezési fiókhoz. Több fiók váltogatásakor ezért a felhasználó által megerősített adatátvételi/egyeztetési folyamat szükséges.

**Ellenőrzési korlát:** ez forráskód-audit, nem böngészős többfiókos teszt. A fiókváltás, a megszakított hálózati kérés és a későn visszaérkező válasz tesztje a végső regressziós kör része.


## Helyi tárolási migráció – pontos kulcsleltár (30.1.19)

A SAJÁT PWA jelenlegi forrásában az alábbi személyes kulcsok/adatbázisok szerepelnek. Ezeket a migráció során külön kezeljük, és csak a használatuk teljes feltérképezése után vezetünk be új névteret.

### Fő személyes adatok
- `works` és a régi `mp_works` kompatibilitási kulcs.
- `drives`.
- `settings` és a régi `mp_settings` kompatibilitási kulcs.
- `projects`.
- `myshift_garage_vehicles_v1`.

### Kiegészítő személyes állapotok
- `myshift_drive_active_v1` – folyamatban lévő GPS-út állapota.
- `mp_last_reminder_date` – emlékeztető utolsó dátuma.
- `mp_unlocked_workhour_milestones` – munkaóra-mérföldkövek.
- `myshift_local_owner_v1` – a helyi személyes adatkészlet tulajdonosa.
- `myshift_cloud_baseline_v1` – szinkron alapállapot.
- `myshift_sajat_last_workspace_v1` – személyes munkaterület-választás.
- `mp_timer` – régi kompatibilitási kulcs; a jelenlegi indulási kód eltávolítja.

### IndexedDB
- `myshift_auto_backups_v1` / `snapshots` – automatikus JSON-mentések.
- `myshift_job_file_v1` / `files` – JOB FILE fájlok, Blob-tartalommal.

### Kötelező migrációs viselkedés
- A folyamatban lévő GPS-út állapotát nem szabad elveszíteni vagy másik fiókhoz rendelni.
- A felhőszinkron baseline és a helyi tulajdonosjelző összhangját meg kell őrizni.
- A JOB FILE Blob-adatok tartalmát is ellenőrizni kell, nem elég a rekordok számát összehasonlítani.
- A biztonsági mentés import/export kulcslistáját az új névtérrel együtt kell frissíteni.
- A régi `mp_*` kulcsokat kompatibilitási olvasásra továbbra is támogatni kell, amíg az átállás igazolt.
- A jelenlegi alkalmazásban még megmaradó céges kulcsok és RPC-nevek nem kerülnek át a személyes névtérbe; a céges kód későbbi, külön leválasztási feladat.

**30.1.19 alatt csak a leltár készült el.** A tárolási kód, az IndexedDB-adatbázisok, a meglévő adatok és a felhőszinkron nem változtak.


## Nem destruktív localStorage migrációs segéd (30.1.20)

Az `apps/sajat/storage-migration.js` fájlban elkészült egy külön, jelenleg még nem betöltött migrációs segéd.

### Műveletek
- `inspectLocalStorage(storage, mapping)`: csak olvas; jelzi, hogy a régi kulcs hiányzik, az új kulcs másolásra vár, már egyezik, vagy ütközés van.
- `copyLocalStorage(storage, mapping)`: csak explicit régi→új kulcsleképezéssel fut; az összes célkulcsütközést előre ellenőrzi, másolás után visszaolvassa és ellenőrzi az értéket.
- Hiba esetén csak az adott futás során létrehozott új kulcsokat próbálja visszagörgetni.
- A régi kulcsokat nem törli és nem írja felül.

### Szándékosan még nincs bekötve
A fájl nem szerepel az SAJÁT PWA HTML scriptjei között, nincs automatikus futtatás és nincs még végleges kulcsleképezés. Ez azért fontos, mert a tényleges migráció előtt a felhőszinkron, az import/export, a GPS-folyamat és az összes kompatibilitási kulcs átállási sorrendjét rögzíteni kell.

A segéd kizárólag localStorage szöveges értékekhez készült. Az IndexedDB automatikus mentések és JOB FILE Blob-adatok migrációját külön, adatbázis- és rekordellenőrzéssel kell megvalósítani. A névtér önmagában nem jelent biztonsági izolációt azonos originen.

**30.1.20 alatt nem futott migráció, nem változott egyetlen meglévő adat sem, és a segéd még nem része az alkalmazás futásidejének.**
