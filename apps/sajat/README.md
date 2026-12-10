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

- A SAJÁT `index.html` már nem tartalmaz CÉGES függvénydeklarációkat, céges azonosítókat vagy céges inline eseménykezelőket; ezt a `personal-shell-boundary.test.js` és a `company-boundary.test.js` automatikusan ellenőrzi. A régi gyökérszintű monolit `index.html` ettől külön, kompatibilitási belépési pontként még megmarad; annak kivezetése csak a végső telepítési és adatmegőrzési átállási terv részeként történhet.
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


## IndexedDB és JOB FILE migrációs terv (30.1.22)

A SAJÁT PWA két, külön céllal használt IndexedDB-adatbázist nyit meg. Mindkettő 1-es verziójú, és egy-egy `id` kulcsú object store-t használ.

| Régi adatbázis | Object store | Rekordtartalom | Megőrzési követelmény |
|---|---|---|---|
| `myshift_auto_backups_v1` | `snapshots` | `id`, `createdAt`, `data` (JSON-pillanatkép) | Legfeljebb 10 automatikus mentés, azonos sorrenddel és teljes adattartalommal |
| `myshift_job_file_v1` | `files` | `id`, `projectName`, `name`, `type`, `size`, `folder`, `createdAt`, `blob` | Minden rekord, azonosító, projekt/mappa-metaadat és Blob bájtsorozat megőrzése |

### Kötelező migrációs lépések

1. **Forrásfelderítés:** a böngészőben ellenőrizni kell, hogy a régi adatbázis ténylegesen létezik. Nem szabad egy hiányzó forrás megnyitásával véletlenül üres adatbázist létrehozni.
2. **Forrásolvasás:** a régi adatbázis nevét, verzióját, object store-jait és rekordjait csak olvasó tranzakcióval kell beolvasni.
3. **Cél előellenőrzés:** a cél adatbázisban minden rekordütközést a másolás előtt kell felismerni. Eltérő azonosítójú vagy eltérő tartalmú rekord esetén a migráció álljon le.
4. **Blob-ellenőrzés:** a JOB FILE rekordoknál a fájlnév, MIME-típus, méret és a Blob tényleges bájtjai is egyezzenek. A méret önmagában nem elegendő.
5. **Másolás tranzakcióval:** egy adott object store rekordjait egy readwrite tranzakcióban kell átvinni. A rekordazonosítókat változatlanul kell tartani.
6. **Visszaolvasás:** a cél store-ból újra ki kell olvasni a rekordokat és ellenőrizni a darabszámot, kulcsokat, mezőket, valamint a Blob-bájtokat.
7. **Forrásmegőrzés:** a régi adatbázisok a migráció után is megmaradnak. Törlésük vagy átnevezésük nem része ennek a fejlesztési egységnek.

### Különleges esetek

- A JOB FILE mellékletek nem részei a normál JSON biztonsági mentésnek, ezért az automatikus mentés migrációja nem helyettesíti a Blob-adatok migrációját.
- A 10 elemre korlátozott automatikus mentési szabályt csak a másolás és ellenőrzés után szabad alkalmazni; a migráció közben nem szabad a régi mentéseket ritkítani.
- Ha a céladatbázis már tartalmaz rekordokat, azokat nem szabad felülírni vagy automatikusan összeolvasztani.
- Ha az IndexedDB nem érhető el, a migráció nem indulhat el, és a régi adatokat érintetlenül kell hagyni.
- A böngésző több lapja közötti versenyhelyzetet migrációs zárral vagy egyetlen koordinált migrációs futással kell kizárni.

**30.1.22 alatt az IndexedDB-adatbázisokhoz és rekordokhoz nem nyúltunk.** Ez a tényleges migráció elfogadási feltételeinek dokumentálása; a migráció külön fejlesztési lépésben, tesztelt segédként készül majd el.


## Három-PWA szintaktikai ellenőrzés – lefedettségi megjegyzés (30.1.24)

A közös ellenőrző workflow lefuttatja a különálló céges és központi HTML belső JavaScript-blokkjainak szintaktikai vizsgálatát, valamint a különálló JavaScript-modulok `node --check` ellenőrzését. A SAJÁT monolitikus HTML inline kódját ez a módszer szándékosan kihagyja: a fájl futás közben generált, beágyazott nyomtatási HTML-t tartalmaz JavaScript-sztringekben, amelyet az egyszerű HTML-parser hibásan vágna szét. A SAJÁT különálló külső JavaScript-moduljai továbbra is ellenőrzöttek.

Ez a workflow nem böngészős futásidejű, PWA telepítési, Service Worker/offline vagy adatbázis-regressziós teszt. Ezek a teljes, későbbi tesztkör részei.


## Céges szervezetválasztó állapot leválasztása (30.1.32)

A SAJÁT PWA régi céges munkaterület-kódja már nem írja a `myshift_company_org_<user-id>` kulcsot. A céges szervezetválasztási preferencia kizárólag a CÉGES alkalmazás hatáskörébe tartozik. A régi kulcs megőrzött kompatibilitási adat; automatikus törlés nem történik.


## Személyes localStorage névtér – migrációs terv (30.1.33)

A tervezett személyes prefix: `myshift_sajat_`. Ez a szakasz terv, nem futó migráció.

| Régi kulcs | Tervezett új kulcs | Megjegyzés |
|---|---|---|
| `works` | `myshift_sajat_works` | személyes munkaidő-bejegyzések |
| `drives` | `myshift_sajat_drives` | személyes vezetési napló |
| `projects` | `myshift_sajat_projects` | személyes projektek |
| `settings` | `myshift_sajat_settings` | személyes beállítások |
| `myshift_garage_vehicles_v1` | `myshift_sajat_garage_vehicles_v1` | GARAGE járművek |
| `myshift_local_owner_v1` | `myshift_sajat_local_owner_v1` | felhőszinkron tulajdonosjelző |
| `myshift_cloud_baseline_v1` | `myshift_sajat_cloud_baseline_v1` | szinkron összehasonlítási alap |

A régi `mp_works` és `mp_settings` kulcsok továbbra is csak történeti fallbackként szerepelnek. A `mp_last_reminder_date` és `mp_timer` használatát a tényleges kód alapján külön kell lezárni; nem szabad automatikusan aktív adatként migrálni.

### Migrációs sorrend

1. A személyes app indulásakor előbb csak ellenőrzés készül: régi és új kulcsok jelenléte, mérete és ütközése.
2. Ha a célkulcs hiányzik, a régi érték másolható; a régi kulcs megmarad.
3. Ha a célkulcs már azonos értéket tartalmaz, a migráció idempotens módon kihagyja.
4. Ha a célkulcs eltérő értéket tartalmaz, a migráció leáll és kézi egyeztetést kér; automatikus felülírás tilos.
5. A teljes négyes adatcsomag és a sync-metaadatok ellenőrzése után külön lépésben állhat át az alkalmazás olvasása/írása az új kulcsokra.
6. A felhőszinkron tulajdonos- és baseline-kulcsai csak a személyes rekordokkal összehangoltan állhatnak át; az új baseline nem generálható úgy, hogy a régi felhőállapotot véletlenül felülírja.

### Nem része ennek a localStorage-migrációnak

- `myshift_auto_backups_v1` IndexedDB adatbázis és `snapshots` object store.
- `myshift_job_file_v1` IndexedDB adatbázis és `files` object store, különösen a Blob-ok.
- A két IndexedDB adatbázis átnevezése külön, rekord- és Blob-szintű másolási/ellenőrzési feladat.
- Régi kulcsok vagy adatbázisok törlése.

**30.1.33 alatt a személyes alkalmazás tárolókulcsai nem változtak. A migrációs segéd továbbra sincs betöltve a futó PWA-ba.**


## IndexedDB-adatbázisok migrációs terve (30.1.35)

A forráskód alapján a két adatbázis tényleges megnyitása és sémája:

| Adatbázis | Verzió | Object store | Rekordkulcs |
|---|---:|---|---|
| `myshift_auto_backups_v1` | 1 | `snapshots` | `id` |
| `myshift_job_file_v1` | 1 | `files` | `id` |

### Automatikus mentések
- A rekordok `id`, `createdAt` és `data` mezőket tartalmaznak.
- A rendszer legfeljebb 10 mentést tart meg.
- A migráció minden rekordot, időbélyeget és teljes `data` snapshotot másoljon.
- Az új adatbázisban visszaolvasással ellenőrizni kell a rekordok számát, azonosítóit és a snapshot tartalmát.

### JOB FILE
- A `files` store rekordjai egyedi `id` mezővel rendelkeznek; a megjelenítés projekt, mappa és fájltípus szerint csoportosít.
- A rekordok Blob-adatot és a fájl megjelenítéséhez szükséges metaadatokat is hordozhatnak.
- A migráció nem alakíthatja át a Blob-ot, nem hagyhatja el a MIME-típust, fájlnevet, projektnevet, mappát, dátumot vagy egyéb meglévő mezőt.
- Ellenőrzéskor minden rekordnál hasonlítsa össze a Blob méretét és típusát, és mintavétellel a Blob olvashatóságát; a teljes migrációnál minden rekordot ellenőrizzen.

### Kötelező tranzakciós biztonság
1. A régi adatbázisokat csak readonly módban olvassa.
2. Az új adatbázisokba másoljon, de a régi adatbázisokat ne törölje és ne nevezze át.
3. Csak az összes rekord sikeres írása és visszaolvasásos ellenőrzése után állítható át az alkalmazás az új adatbázisnévre.
4. Megszakításkor a migráció legyen újraindítható; azonos rekordazonosító ne eredményezzen duplikációt.
5. Ha bármelyik rekord hiányzik, eltér a Blob mérete/típusa vagy a snapshot tartalma, az átállás álljon le.
6. Rollback esetén az alkalmazás visszaállhat a régi adatbázisokra; a régi adatokat nem szabad automatikusan törölni.

### Tervezett nevek
- `myshift_sajat_auto_backups_v1`
- `myshift_sajat_job_file_v1`

**30.1.35 alatt csak dokumentáció készült. IndexedDB-adatbázis, store vagy rekord nem változott.**


## Személyes adatok és felhőszinkron összehangolt migrációs sorrendje (30.1.49)

Ez a szakasz végrehajtási sorrendet és leállási feltételeket rögzít. Nem indít migrációt, nem olvas tényleges felhasználói adatot, és nem módosítja a PWA futását.

### Kötelező előfeltételek

1. A felhasználó legyen hitelesítve a közös Auth runtime-ban; a migráció nem következtethet tulajdonosra pusztán helyi adatokból.
2. A `myshift_local_owner_v1` és a hitelesített `user.id` egyezését ellenőrizni kell. Eltérés, hiányzó owner vagy nem egyértelmű fiókváltási állapot esetén a migráció leáll, és nem ír owner/baseline kulcsot.
3. A felhőszinkron automatikus mentését és retry/polling folyamatait a későbbi végrehajtás idejére koordináltan fel kell függeszteni. A migráció közben nem indulhat feltöltés vagy letöltés.
4. Minden régi és célkulcs jelenlétét, hosszát és ütközését előre fel kell mérni. Eltérő célérték esetén nincs automatikus felülírás vagy összeolvasztás.

### Jóváhagyott sorrend

1. **Előzetes leltár:** a hét személyes localStorage-kulcs állapotának ellenőrzése. A leltár nem mutathat adatértéket.
2. **Személyes adatok másolása:** `works`, `drives`, `projects`, `settings` és GARAGE értékek másolása az új névtérbe. A régi értékek megmaradnak; minden célértéket vissza kell olvasni és bájtszinten/szövegszinten ellenőrizni.
3. **IndexedDB másolás:** az automatikus mentések és JOB FILE adatbázisok külön céladatbázisba másolása. Minden rekordot, azonosítót, metaadatot és Blob-bájtsorozatot vissza kell ellenőrizni. Bármely eltérés megállítja az átállást.
4. **Tulajdonosjelző átvezetése:** csak akkor másolható a régi owner az új owner kulcsba, ha pontosan egyezik az aktív Auth user azonosítójával, és a személyes rekordok ellenőrzése már sikeres.
5. **Cloud baseline átvezetése:** kizárólag a régi baseline változatlan másolata fogadható el, ha a hozzá tartozó owner ellenőrzött és a személyes rekordok migrációja sikeres. Új baseline-t tilos generálni pusztán az átállás kedvéért, mert az elfedhetne fel nem szinkronizált helyi módosításokat.
6. **Olvasási/írási útvonal átállítása:** csak az összes fenti ellenőrzés és külön teszt után történhet. Az első felhőszinkron előtt ismét ellenőrizni kell az aktív usert és a baseline meglétét.
7. **Régi adatok megőrzése:** a régi localStorage-kulcsok és IndexedDB-adatbázisok a sikeres átállás után is megmaradnak. Törlésük nem része ennek a fejlesztési egységnek.

### Kötelező leállási esetek

- owner hiányzik, eltér az Auth usertől, vagy fiókváltás van folyamatban;
- bármelyik célkulcs eltérő adatot tartalmaz;
- bármely IndexedDB rekord hiányzik, duplikált vagy eltér;
- JOB FILE Blob mérete, MIME-típusa vagy bájtjai eltérnek;
- a baseline hiányzik, vagy nem bizonyítható, hogy az ellenőrzött ownerhez tartozik;
- a felhőszinkron nem függeszthető fel megbízhatóan.

Ilyenkor a régi olvasási/írási útvonal marad aktív, és semmilyen felhőfeltöltés nem indulhat az új névtérből.

**30.1.49 alatt kizárólag dokumentáció készült. A migrációs segédek továbbra sincsenek a PWA-ba bekötve; helyi vagy felhőadat nem változott.**



## Kiegészítő személyes állapotok a localStorage névtérben (30.1.70)

A korábbi hétkulcsos tervet a tényleges tárolási leltár alapján két aktív személyes állapottal egészítettük ki:

| Régi kulcs | Tervezett új kulcs | Megőrzendő tartalom |
|---|---|---|
| `myshift_drive_active_v1` | `myshift_sajat_drive_active_v1` | folyamatban lévő GPS-út állapota |
| `mp_unlocked_workhour_milestones` | `myshift_sajat_unlocked_workhour_milestones` | feloldott munkaóra-mérföldkövek |

A személyes localStorage leltár így kilenc kulcsot tartalmaz. A `myshift_sajat_last_workspace_v1` már eleve SAJÁT névterű, ezért nem igényel új kulcsot. A régi `mp_works`, `mp_settings` és `mp_last_reminder_date` kompatibilitási/archív kulcsok nem kerülnek automatikusan külön migrációs célba; használatukat a futó kódhoz kötött külön ellenőrzésnek kell lezárnia.

A módosítás kizárólag a migrációs segéd explicit kulcslistáját és annak tesztjét érinti. A segéd továbbra sincs betöltve a PWA-ba, nem fut automatikusan, és egyetlen böngészőadatot sem olvasott vagy módosított a fejlesztés során. A tényleges migráció továbbra is tiltott, amíg a felhőszinkron leállításának és az owner/baseline átvezetésének teljes folyamata nincs véglegesítve.


## IndexedDB-rekordok összetett adattípusainak integritás-ellenőrzése (30.1.75)

Az `apps/sajat/indexeddb-migration.js` read-only összehasonlító segédje a rekordazonosítók, objektumok és tömbök mellett az IndexedDB-ben tárolható összetett értékeket is ellenőrzi:

- `Date`: időérték;
- `ArrayBuffer` és typed array: pontos bájttartalom és típus;
- `Blob`: MIME-típus, méret és teljes bájttartalom;
- `RegExp`: forrásminta, flag-ek és `lastIndex`;
- `Map` és `Set`: bejegyzések/tagek tartalmi egyezése a beszúrási sorrendtől függetlenül;
- körkörös objektum- és kollekcióhivatkozások.

A Map/Set összehasonlítás minden lehetséges jelöltet elkülönített összehasonlítási állapottal vizsgál. Egy sikertelen jelölt részleges hivatkozásai nem befolyásolhatják a következő jelölt eredményét. A sikeres jelölt állapota csak akkor kerül át a következő összehasonlításba, ha a teljes bejegyzés egyezett.

Az automatizált tesztek lefedik:
1. azonos Map/Set tartalom eltérő beszúrási sorrenddel;
2. megváltozott beágyazott érték felismerése;
3. önmagára hivatkozó Map és Set;
4. sikertelen jelölt utáni sikeres alternatív jelölt;
5. összetett Map-kulcsok és értékek typed array / Date adatokkal.

A Node `vm` tesztkörnyezet a natív `Map`, `Set` és `RegExp` konstruktorokat is megosztja a betöltött segéddel, így a típusfelismerés ugyanazon beépített típusokon történik, mint a tesztadatok létrehozásakor.

**30.1.74–30.1.75 alatt a segéd és a tesztek változtak, de a migráció továbbra sincs a PWA indításába bekötve. Nem történt IndexedDB-megnyitás, rekordmásolás, tárolókulcs-átnevezés, helyi adatváltoztatás vagy Supabase-adatbázis-módosítás.**


## IndexedDB rekordhivatkozási gráf integritása (30.1.76)

A rekord-összehasonlítás a strukturált klónozással tárolható objektumok közötti hivatkozásokat is ellenőrzi. Nem elegendő, hogy két külön objektumfa mezői külön-külön azonosak legyenek: a megosztott objektumhivatkozások szerkezetének is egyeznie kell.

A vizsgálat ezért kétirányú objektumleképezést tart fenn:
- forrásobjektum → célobjektum;
- célobjektum → forrásobjektum.

Ez megakadályozza, hogy egy forrásban kétszer használt közös objektum a célban két külön, de azonos tartalmú objektumnak feleljen meg, vagy fordítva. Az azonos objektumreferencia akkor is bekerül a leképezésbe, ha a forrás- és célrekord ugyanazt a JavaScript-objektumot tartalmazza.

A Map és Set bejegyzéseinek illesztése teljes visszalépéses keresést használ. Ha egy helyi jelölt egyezőnek tűnik, de a későbbi bejegyzések vagy hivatkozások miatt a teljes kollekció nem illeszthető, a keresés másik jelölttel próbálkozik. A sikertelen jelölt állapota nem szivárog át a következő próbába.

Új regressziós esetek:
- közös objektumhivatkozás megőrzése;
- közös és különálló, de azonos tartalmú objektumok megkülönböztetése;
- ugyanazon objektum forrás- és céloldali megosztott használata;
- Map és Set több bejegyzésén átívelő közös hivatkozások.

**Ez továbbra is kizárólag read-only összehasonlító és tesztkód. A PWA indulása, a tényleges helyi tárolás, az IndexedDB-adatbázisok és a Supabase-adatok nem változnak.**


## Map/Set alatti Blob-adatok leltározása (30.1.77)

Az IndexedDB read-only rekordleltára a Blob-adatokat nemcsak tömbökben és egyszerű objektumokban keresi, hanem a Map kulcsaiban és értékeiben, valamint a Set elemeiben is. A bejárás körkörös hivatkozások esetén is biztonságos.

A `blobCount` és `blobBytes` értékek egyedi Blob-objektumokat számolnak: ha ugyanaz a Blob több helyről is elérhető a rekord gráfjában, csak egyszer kerül a leltárba. Külön Blob-objektumok tartalma külön számítandó akkor is, ha a bájtjaik megegyeznek.

A tesztek lefedik a Map/Set-be ágyazott Blob-okat, az ismételt hivatkozásokat és a körkörös kollekciókat.

**A leltár továbbra is kizárólag readonly forrásvizsgálat. Nem ír vagy töröl adatot, nem hoz létre céladatbázist, és nem indít migrációt.**


## Mély IndexedDB rekordleltár verem-biztos bejárása (30.1.76)

Az `inspectRecordSet` összetett rekordértékeket bejáró része iteratív, explicit feldolgozási veremre váltott. A korábbi rekurzív bejárás nagyon mély, egymásba ágyazott rekordoknál JavaScript call-stack túlcsordulást okozhatott.

Az új bejárás:
- tömböket, objektumokat, Map-eket és Set-eket iteratívan jár be;
- `WeakSet` segítségével csak egyszer dolgoz fel minden objektumpéldányt;
- a körkörös hivatkozásokat és az ugyanarra a Blob-példányra mutató több hivatkozást biztonságosan kezeli;
- továbbra is csak leltároz, nem módosít rekordot vagy adatbázist.

A teszt egy 20 000 szint mély objektumstruktúrában ellenőrzi a Blob darabszámát és bájtméretét. A migrációs segéd továbbra sincs a PWA indításába bekötve.


## IndexedDB-leltár lekérdezési hibák biztonságos kezelése (30.1.77)

Az IndexedDB-adatbázislista lekérdezése nem minden böngészőben vagy környezetben érhető el, és a böngésző a lekérdezést el is utasíthatja. Az `inspectIndexedDB` ezt most kezelten jelzi: `supported: false`, `readOnly: true`, üres adatbázislista és diagnosztikai indoklás.

Az `inspectMigrationReadiness` ilyen esetben `ready: false` állapottal tér vissza. Nem próbál adatbázist megnyitni, létrehozni vagy módosítani. A tesztek külön ellenőrzik a lekérdezési hiba és a readiness-vizsgálat fail-closed viselkedését.


## Mély rekord-összehasonlítás verem-biztos feldolgozása (30.1.78)

A forrás- és célrekordok összehasonlításakor a sima objektumok és tömbök bejárása iteratív feldolgozási veremmel történik. Ez megakadályozza, hogy nagyon mélyen egymásba ágyazott rekordstruktúrák összehasonlítása JavaScript call-stack túlcsordulást okozzon.

Az összehasonlító továbbra is ellenőrzi:
- az objektumhivatkozások kétirányú megfeleltetését és a közös referencia-topológiát;
- a Blob MIME-típusát, méretét és bájtjait;
- az ArrayBuffer és typed array tartalmát;
- a dátumokat, reguláris kifejezéseket, Map és Set értékeket;
- a Map/Set sorrendtől független illesztését.

A 30.1.78 teszt 20 000 szint mély rekordokat hasonlít össze, először egyező, majd eltérő beágyazott bájttartalommal. A migrációs folyamat továbbra sem automatikus, és ez a változás csak az összehasonlító segédet érinti.

## 30.1.80 – Korlátozott és megszakítható IndexedDB-rekord-összehasonlítás

A `compareRecords(sourceRecords, targetRecords, options)` opcionális harmadik paraméterrel bővült; a korábbi kétparaméteres hívások változatlanul használhatók.

- `signal`: AbortSignal-kompatibilis megszakításjelző.
- `maxComparisons`: maximális összehasonlítási lépésszám; alapérték 50 000.
- `maxCollectionSize`: Map/Set maximális elemszáma; alapérték 64.
- Bármely korlát elérése vagy megszakítás esetén `ok: false`, `incomplete: true`, valamint `status: "limit-exceeded"` vagy `status: "aborted"` érkezik. A részleges eredmény soha nem minősül egyezésnek.
- A Map/Set visszalépéses keresése továbbra is pontos, de a munkakeret és a kollekcióméret korlátozza a szélsőséges eseteket.
- Új tesztek ellenőrzik a Map/Set méretkorlátot, a munkakeretet, az előzetes megszakítást és a korábbi API-hívás kompatibilitását.

A segéd továbbra is csak összehasonlít; nem ír IndexedDB-adatbázist, nem végez tényleges migrációt, és nincs PWA-indításba bekötve.


## Map/Set jelölt-előszűrés (30.1.81)

Az IndexedDB rekord-összehasonlító Map és Set illesztése előszűrő aláírásokat használ a nyilvánvalóan eltérő jelöltek kihagyására. Az aláírás csak jelöltindexelésre szolgál: minden megmaradó párt továbbra is a teljes, referencia-topológiát ellenőrző összehasonlító vizsgál meg. Az aláírásütközés ezért legfeljebb többletmunkát okozhat, egyezést nem igazol.

A Map jelölteknél a kulcs és érték sekély aláírása, Set esetén az elem sekély aláírása készül. A tényleges összehasonlítási munkakeret, megszakításjelzés és kollekcióméret-korlát változatlanul érvényes. A Map/Set illesztés visszalépéses keresése továbbra is rekurzív; az előszűrés a tipikusan különböző alakú elemeknél csökkenti a jelöltpróbákat, de nem garantál polinomiális viselkedést minden ismétlődő vagy azonos alakú kollekciónál.

A célzott tesztek fordított beszúrási sorrendű, eltérő szerkezetű 12 elemű Map és Set eseteket, valamint olyan azonos aláírású, de eltérő tartalmú elemeket vizsgálnak, amelyeknél a teljes összehasonlításnak továbbra is el kell utasítania az egyezést. Ez forráskódteszt; a böngészős és teljes regressziós ellenőrzés a fejlesztési csomag végén történik.


## Map/Set referencia-topológiai stressztesztek (30.1.82)

A célzott tesztcsomag kiegészült azonos sekély aláírású, de többféleképpen illeszthető Map/Set-elemekkel. A tesztek azt ellenőrzik, hogy a visszalépéses illesztés megtalálja a helyes alternatívát, miközben a megosztott objektumhivatkozások topológiáját is megőrzi. A szétválasztott, látszólag azonos objektumok nem minősülhetnek egyezőnek.

Külön ciklikus Map–Set gráf teszteli az önhivatkozásokat és a kollekciók közötti kapcsolatokat. Egy ismétlődő szerkezetű Set pedig igazolja, hogy a jelöltkeresés a beállított összehasonlítási munkakeret elérésekor explicit `limit-exceeded` / `incomplete` eredményt ad.

A Map/Set kollekcióméret-korlát továbbra is 64 elem, ezért a kollekcióillesztés rekurzív mélysége korlátozott. A legrosszabb esetű, azonos aláírású jelölteknél a keresés költséges lehet; a munkakeret ezt biztonságosan megszakítja. Ez nem teljesítménygarancia, hanem fail-closed védelem. A teljes regressziós és böngészős teszt továbbra is a fejlesztési csomag végén esedékes.


## Migrációs összehasonlítás eredménykapuja (30.1.83)

Az `isComparisonSafeForMigration(result)` segédfüggvény kizárólag akkor ad `true` értéket, ha az összehasonlítás teljes (`incomplete === false`, `status === "complete"`), sikeres (`ok === true`), a forrás- és célrekordok száma azonos, valamint a hiányzó, eltérő és többletrekord-listák mind üresek. Hiányos, megszakított, korláton megállt, eltérő vagy hibás alakú eredmény nem engedhető tovább migrációs egyezésként.

Ez egy külön, szigorú döntési segéd; a tényleges migrációs végrehajtó továbbra sincs megvalósítva és nincs a PWA indulásához kötve. A tesztek lefedik a pontos egyezést, eltérést, megszakított/korlátozott eredményt, hiányzó és többletrekordokat, valamint a hibás eredményobjektumokat. A segéd nem ír és nem töröl böngészőadatot.


## IndexedDB-leltár migrációs eredménykapuja (30.1.84)

Az `isIndexedDBInventorySafeForMigration(report)` kizárólag akkor engedi tovább a leltárt, ha mindkét elvárt régi adatbázis (`snapshots` és JOB FILE `files`) létezik, a céladatbázis még nem létezik, mindkét forrás teljes, csak olvasható vizsgálata `inspected-ready` állapotú, és a rekordazonosítók, Blob-darabszámok, valamint Blob-bájtösszegek érvényesek. Hiányos leltár, célütközés, duplikált vagy hiányzó rekordazonosító, illetve olvasási hiba esetén az eredmény elutasított.

A JOB FILE fájloknál ez a kapu a Blob-leltár meglétét és számszerű teljességét követeli meg; a tényleges fájltartalom forrás–cél bájtszintű egyezését továbbra is az `isComparisonSafeForMigration()` által védett rekord-összehasonlításnak kell igazolnia. A két kapu különálló, egyik sem indít migrációt, és egyik sem módosít vagy töröl adatot.


## Egyesített migráció előtti engedélyezési kapu (30.1.85)

Az `isCompleteMigrationPreflight(input)` összekapcsolja a két korábbi védelmet. Csak akkor ad `true` értéket, ha a teljes, csak olvasható IndexedDB-leltár biztonságos, és mindkét adatbázishoz (`backups`, `jobFiles`) rendelkezésre áll egy teljes, pontos rekord-összehasonlítás. Az összehasonlítás forrás- és célszámának egyeznie kell a leltárban szereplő forrásrekordszámmal. Hiányzó, extra, hiányos vagy hibás összehasonlítás elutasított.

A függvény kizárólag előzetes döntési segéd. Nem másol, nem hoz létre adatbázist, nem töröl, nem ír böngészőadatot, és nincs a PWA indulásához kapcsolva. A JOB FILE tartalomegyezését a rekord-összehasonlítás Blob-bájt szinten is vizsgálja.


## Friss migrációs előellenőrzés (30.1.86)

Az `isMigrationPreflightRevalidated(previous, current)` a már teljesen ellenőrzött előzetes állapotot egy második, külön objektumokból felépített teljes leltárral és összehasonlítási eredménycsomaggal veti össze. Mindkét csomagnak át kell mennie az egyesített migrációs kapun; a forrás-adatbázisok verziójának, rekord- és Blob-darabszámának, Blob-bájtösszegének változatlannak kell lennie, és mindkét friss összehasonlításnak külön eredményobjektumnak kell lennie.

Ez egy újraellenőrzési döntési segéd, nem bizonyítja önmagában, hogy a hívó valóban újraolvasta az adatbázisokat. A későbbi tényleges migrációs folyamatnak közvetlenül a másolás előtt újra le kell kérnie a forrás- és célrekordokat, újra kell futtatnia a teljes összehasonlítást, majd azonnal ellenőriznie kell ezt a kaput. Az IndexedDB-változás és a másolás közötti versenyhelyzetet csak a tényleges migráció tranzakciós/életciklus-tervezése kezelheti. Ez a segéd továbbra sem ír vagy töröl adatot, és nem fut automatikusan.


## Részleges migrációs állapotok fail-closed kezelése (30.1.87)

Az `classifyMigrationAttempt({ preflight, steps })` tiszta állapotminősítő a későbbi migrációs folyamat megtervezéséhez. Csak két ismert adatbázis-lépést fogad el (`backups`, `jobFiles`), és csak érvényes, teljes előellenőrzés mellett ad állapotot. Mindkét lépés kizárólag `verified` állapotban minősülhet `verified-complete` eredménynek.

Lehetséges eredmények:
- `not-started`: egyik adatbázis-művelet sem indult el.
- `partial-recovery-required`: legalább egy lépés elindult, de a teljes ellenőrzés még nincs kész.
- `recovery-required`: legalább egy lépés hibát jelzett.
- `blocked-preflight`: hiányzik vagy nem megfelelő az előellenőrzés.
- `invalid-attempt`: hiányos, extra vagy ismeretlen lépésállapot érkezett.
- `verified-complete`: mindkét adatbázis lépése külön-külön ellenőrzött.

Ez a függvény nem hajt végre másolást, visszaállítást vagy törlést. A részleges céladatbázist nem szabad automatikusan törölni vagy felülírni: a tényleges migráció későbbi fejlesztésekor előbb a célrekordokat újra fel kell mérni és a forrással összehasonlítani, majd emberileg ellenőrizhető helyreállítási döntést kell kérni. Az állapotminősítő nem helyettesíti a tranzakciós naplózást és a megszakítás utáni tényleges adatellenőrzést.


## Céladatbázis-ütközések minősítése (30.1.88)

A `classifyMigrationTarget({ sourcePreflight, sourceName, targetInventory, comparison })` a későbbi migráció előtt külön minősíti a céladatbázist:
- `target-missing`: a céladatbázis nem létezik, tiszta létrehozási előkészítés lehetséges.
- `target-inspection-required`: a cél leltára hiányos vagy nem megbízható.
- `target-exact-match`: a cél rekordjai teljes összehasonlítással egyeznek a forrással, a rekord- és Blob-leltár is egyezik.
- `target-conflict-review-required`: eltérő rekordmennyiség, Blob-leltár, hiányos összehasonlítás vagy bármely tartalmi eltérés.
- `blocked-source-preflight`: a forrás előzetes ellenőrzése nem megfelelő.
- `invalid-target-report`: hibás vagy ellentmondásos célleltár.

A cél megléte önmagában soha nem jelent sikert. A már létező céladatbázist nem szabad automatikusan felülírni vagy törölni akkor sem, ha üresnek látszik; az eltérő vagy részleges tartalom külön felülvizsgálatot igényel. A helper csak állapotot minősít, nem nyit adatbázist, nem másol és nem módosít adatot. A célleltárt és a rekord-összehasonlítást a tényleges folyamatnak kell frissen, közvetlenül a művelet előtt előállítania.


## Megszakítás utáni friss helyreállítási döntés (30.1.89)

A `classifyMigrationRecovery({ previous, current })` a korábbi állapotot nem tekinti automatikusan érvényesnek. Két külön célleltár- és összehasonlítási eredménycsomagot követel meg, és a jelenlegi céladatbázist ismét a forrás előellenőrzéséhez viszonyítja.

Lehetséges döntések:
- `safe-to-restart-from-empty`: a friss vizsgálat szerint a céladatbázis hiányzik; új, üres célból lehet újrakezdést tervezni.
- `already-migrated-verified`: a cél teljesen egyezik a forrással; újramásolás nem indokolt.
- `manual-recovery-review-required`: a cél eltér vagy részleges; automatikus folytatás tilos.
- `fresh-recovery-inspection-required`: hiányzik vagy nem elég friss a célvizsgálat.
- `previous-verification-stale`: korábbi ellenőrzésre nem lehet támaszkodni.

A döntési segéd nem folytat és nem indít migrációt, nem töröl részleges céladatbázist, és nem ír böngészőadatot. A friss célleltárt és rekord-összehasonlítást a hívó ténylegesen újra kell, hogy előállítsa; a két külön objektum önmagában nem bizonyítja az újraolvasást. Bármilyen eltérés esetén emberi felülvizsgálat szükséges.


## A migráció végső lezárási kapuja (30.1.90)

Az `isMigrationCompletionVerified({ preflight, steps })` csak akkor ad `true` eredményt, ha:
- a teljes migráció előtti leltár és összehasonlítás biztonságos;
- a `backups` és a `jobFiles` lépés külön-külön `verified` állapotú;
- mindkét lépéshez teljes, megszakítás nélküli és pontos rekord-összehasonlítás tartozik;
- a forrás- és célrekordok száma egyezik az előellenőrzésben rögzített darabszámmal;
- ha célleltár is szerepel, annak rekord- és Blob-adatai egyeznek a forrásleltárral.

A segéd nem hajt végre migrációt, nem állítja át a lépések állapotát, és nem bizonyítja önmagában, hogy a hívó valóban friss adatbázis-olvasást végzett. A tényleges migrációs folyamatnak kell garantálnia a friss célleltárat, a két adatbázis külön ellenőrzését és a tartós állapotnaplózást. Hiányzó lépés, részleges eredmény vagy eltérés esetén a teljes folyamat nem tekinthető befejezettnek.


## Migrációs műveleti napló szerkezeti ellenőrzése (30.1.91)

A `validateMigrationJournal(journal)` a későbbi migrációs folyamat műveleti előzményeinek szerkezetét ellenőrzi. Az elfogadott napló verziózott, azonosított próbálkozáshoz tartozik, legfeljebb 1000 eseményt tartalmaz, folytonos és egyedi sorszámozású eseményazonosítókat használ, kizárólag a két ismert adattárat és az engedélyezett eseménytípusokat rögzíti, valamint időrendben nem csökkenő, értelmezhető időbélyegeket követel.

A napló külön jelzi a részleges és a mindkét adattárra rögzített ellenőrzést. Egy `failed` esemény visszavonja az adott adattár korábbi naplóbeli ellenőrzött jelzését. A naplóban szereplő `verification-finished` esemény csak explicit `verified: true` értékkel fogadható el.

Ez kizárólag memóriában végzett szerkezeti/policy-ellenőrzés: nem hoz létre tartós naplót, nem hitelesíti az események valódiságát, nem ír IndexedDB-t, nem másol, nem töröl és nem helyettesíti a tényleges adat-összehasonlítást. A későbbi végrehajtónak a naplót megbízhatóan és tartósan kell majd rögzítenie, és minden állapotot friss adatvizsgálathoz kell kötnie.


## Napló és friss adatellenőrzés összekapcsolása (30.1.92)

Az `isMigrationJournalConsistentWithVerification(journal, verification)` megköveteli a mindkét adattárra rögzített, szerkezetileg érvényes naplót, továbbá külön friss és teljes rekord-összehasonlítást, valamint célleltárt mindkét adattárhoz. Ellenőrzi a rekorddarabszámot, az egyedi azonosítók számát, a hiányzó/duplikált rekordokat és a Blob-leltár számszerű érvényességét.

A napló önmagában soha nem bizonyítja az adatok meglétét vagy egyezését. A segéd csak a neki átadott eredmények konzisztenciáját ellenőrzi; nem olvassa újra az IndexedDB-t, nem hitelesíti a napló eredetét, és nem hajt végre írást, másolást vagy törlést. A hívó felelőssége, hogy a verification objektumot közvetlenül a friss, read-only adatbázis-vizsgálatokból állítsa elő.


## Frissességi és verziókapu a migráció ellenőrzéséhez (30.1.93)

Az `isMigrationVerificationFresh(journal, verification)` a napló és a friss adatellenőrzés konzisztenciáján túl egyedi ellenőrzésazonosítót, érvényes vizsgálati időpontot, valamint forrás- és célverzió-azonosítót követel. A két sikeres naplóeseménynek ugyanazokat a forrás- és célverzió-azonosítókat kell tartalmaznia, mint az ellenőrzési csomagnak; a vizsgálat időpontja nem lehet korábbi a naplózott ellenőrzéseknél.

Ez a kapu a hívó által szolgáltatott verzióazonosítókat és időbélyegeket ellenőrzi, nem olvassa ki önállóan az IndexedDB belső változásait, és nem hitelesíti a napló eredetét. A végrehajtónak a verzióazonosítókat ténylegesen újraolvasott forrás- és céladatokhoz kell kötnie. Nincs adatírás, másolás vagy törlés.


## Ellenőrzési pillanatfelvétel (30.1.94)

A `createMigrationVerificationSnapshot(journal, verification)` csak frissességi kapun átment ellenőrzésből hoz létre egy verziózott, mélyen befagyasztott, normalizált pillanatfelvételt. A `isMigrationVerificationSnapshotUnchanged(snapshot, journal, verification)` az aktuális napló és ellenőrzés újraépített pillanatfelvételét hasonlítja össze a korábbival; bármely naplóazonosító, revision, rekord-összehasonlítás vagy célleltár eltérése elutasítást eredményez.

A pillanatfelvétel csak az adott JavaScript-futási környezetben véd a véletlen utólagos módosítástól. Nem kriptográfiai aláírás, nem bizonyítja az adatok eredetét, és nem teszi megbízhatóvá a hívó által megadott revision értékeket. A hívónak valódi, friss read-only adatbázis-vizsgálatokból kell azokat előállítania. Nincs IndexedDB-írás, adatmásolás vagy törlés.


## Napló–kísérlet–ellenőrzés összerendelése (30.1.95)

A frissességi kapu most már mindkét sikeres ellenőrzési naplóeseménytől megköveteli az aktuális napló `attemptId` értékét és az ellenőrzési csomag `verificationId` értékét. Így egy másik migrációs kísérletből vagy egy korábbi ellenőrzésből származó esemény nem használható fel az aktuális pillanatfelvételhez.

A napló szerkezeti validátora továbbra is csak formátumot és sorrendet ellenőriz; a frissességi kapu szigorúbb összerendelést végez. A napló hitelességét, a revision értékek valódi adatbázishoz kötését és az események eredetét ez sem bizonyítja. Továbbra sincs tényleges migráció vagy IndexedDB-írás.


## Migrációs napló állapotátmenet-ellenőrzése (30.1.96)

A `validateMigrationJournalTransitions(journal)` a meglévő szerkezeti naplóellenőrzés fölött szigorú műveleti sorrendet követel meg mindkét adattárnál: `inspection-started` → `inspection-finished` → `copy-started` → `copy-finished` → `verification-finished`. A kihagyott, felcserélt vagy ismételt lépés `invalid-transition`; a megszakított folyamat `recovery-required` állapotot ad.

A korábbi `validateMigrationJournal` változatlanul megmarad általános szerkezeti ellenőrzésként. Az új átmenetellenőrzés sem hajt végre adatbázis-műveletet, és nem tesz naplóeseményt önmagában hitelessé.


## Állapotátmenetek kísérlethez kötése (30.1.97)

Az állapotátmenet-ellenőrző most minden eseménynél megköveteli a napló `attemptId` értékével egyező kísérletazonosítót és az egész naplón át egységes, nem üres `verificationId` értéket. Ezzel az eseménysor nem keverhet másik migrációs kísérletből vagy ellenőrzési munkamenetből származó lépéseket.

A teszt a kihagyott másolási lépést szerkezetileg érvényes, újrasorszámozott naplóval vizsgálja, így ténylegesen az állapotgép hibáját ellenőrzi, nem a napló formátumhibáját.


## Megszakított állapotátmenet és helyreállítás (30.1.98)

A `failed` esemény az adott adattár állapotát az aktuális migrációs kísérleten belül végleg `failed` állapotba viszi. Ugyanazon naplóban további inspection, copy vagy verification esemény nem folytathatja ezt a kísérletet. Újrakezdéshez új `attemptId`-val és új naplóval kell új, friss read-only előellenőrzést és célállapot-vizsgálatot készíteni; a korábbi napló csak előzményként marad meg.

Ez az állapotgép-szabály nem töröl és nem állít vissza adatbázist, nem nyit IndexedDB-kapcsolatot, és nem indít migrációt.


## Összetett helyreállítási döntési kapu (30.1.99)

A `classifyMigrationRecoveryAttempt()` egyetlen tiszta döntési pontban kapcsolja össze a korábbi napló állapotát, az új kísérlet azonosítóját, az új kísérlet üres induló naplóját, a két előellenőrzés frissességét és mindkét céladatbázis állapotát.

Lehetséges eredmények:
- `safe-to-restart-from-empty`: új kísérlet, friss előellenőrzés, mindkét cél hiányzik.
- `already-migrated-verified`: mindkét cél pontosan egyezik a forrással.
- `manual-recovery-review-required`: legalább egy cél ütközést mutat.
- `fresh-recovery-inspection-required`: a célvizsgálat nem teljes vagy nem egyértelmű.
- külön blokkoló eredmények jelzik a hibás előző naplót, az újrahasznált kísérletazonosítót, a már elindított új kísérletet és a nem friss előellenőrzést.

A helper kizárólag átadott, memóriabeli bizonyítékokat értékel. Nem olvas vagy ír IndexedDB-t, nem másol, nem töröl, és nem indít migrációt. A hívónak kell biztosítania, hogy az előellenőrzések valódi, friss, read-only vizsgálatból származzanak.


## Személyes archívumok és régi kompatibilitási kulcsok (30.1.100)

A személyes localStorage-leltár kiegészült a korábban kimaradt kulcsokkal:
- `mp_works` → `myshift_sajat_legacy_mp_works` (külön kompatibilitási példány, nem írja felül az elsődleges `works` adatot).
- `mp_settings` → `myshift_sajat_legacy_mp_settings` (külön kompatibilitási példány).
- `mp_last_reminder_date` → `myshift_sajat_last_reminder_date`.
- A `mp_timer` nem migrációs adat: az alkalmazás induláskor eltávolítja, ezért nem kerül át az új névtérbe.
- A `myshift_sajat_last_workspace_v1` alkalmazásindításkor beállított, új SAJÁT állapotkulcs; nem régi forrásadat.

A `myshift_local_archive_v1:` dinamikus, tulajdonos- és időbélyeg-részt tartalmazó archívumkulcsait külön prefix-leltár vizsgálja, és a suffix változatlan megőrzésével a `myshift_sajat_local_archive_v1:` névtérbe tudja másolni. Az ellenőrzés nem teszi láthatóvá az archívum tartalmát, csak kulcsokat, állapotot és értékhosszakat jelent.

Az új `inspectPrefixedLocalStorage()` csak olvas; a `copyPrefixedLocalStorage()` előbb az összes archívumütközést ellenőrzi, csak utána másol, visszaellenőrzi az értékeket, hiba esetén pedig kizárólag a saját, változatlanul maradt célbejegyzéseit próbálja visszagörgetni. A régi archívumkulcsokat nem törli. Ezek a segédek továbbra sincsenek a PWA indulásához kötve; tényleges migráció nem indult.


### Archívum-leltár további korlátai

A dinamikus archívumkulcsok vizsgálata először rögzíti a kulcsnevek pillanatnyi listáját, majd a hozzájuk tartozó értékeket olvassa. Ha egy bejegyzés a leltár közben eltűnik, a vizsgálat elutasított; 10 000-nél több archívumkulcs esetén nem kezdi meg a bejárást. Az egymásba ágyazott forrás- és célprefixek tiltottak, hogy az ismételt futás ne járhassa be újra a cél-névteret. Ezek az ellenőrzések is csak olvasási segédek.


## Közös személyes migrációs készültségi kapu (30.1.102)

Az `apps/sajat/migration-coordinator.js` a localStorage-leltár, a dinamikus személyes archívumok és az IndexedDB/JOB FILE ellenőrzési eredményeit egyetlen, fail-closed döntési jelentésbe kapcsolja.

A `buildPersonalMigrationReadiness()` csak akkor ad `ready-for-explicit-migration-review` állapotot, ha:
- a 12 elvárt személyes localStorage-kulcs mindegyike pontosan a kijelölt célkulcsra mutat, és nincs ütközés;
- az archívumleltár teljes, olvasási módú és ütközésmentes;
- az IndexedDB előellenőrzés biztonságos és frissen újraellenőrzött;
- a JOB FILE Blob-darabok ellenőrzése teljes;
- a felhőszinkron leállítását a hívó igazolta;
- a helyi tulajdonosjelző és szinkron-alapállapot átvezetése igazolt.

Ez kizárólag policy-összesítő: nem olvas böngészőtárhelyet, nem indít másolást, nem töröl régi adatot, és nem tekinthető önmagában felhasználói migrációs engedélynek. A hívó kötelessége a bizonyítékokat tényleges, friss leltárból és összehasonlításból átadni. A teljes tesztkör a storage workflow-ba került.


## Egyesített személyes migrációs döntési kapu – strukturált bizonyítékok (30.1.101)

A `migration-coordinator.js` korábbi, egyszerű logikai jelzői helyett a döntési kapu most strukturált leltárakat követel meg:
- Mindkét IndexedDB forrás/cél/store pontos neve és állapota, rekord- és egyedi azonosítószáma, hiányzó/duplikált ID-k, Blob darabszám és bájtméret.
- Újraellenőrzött forrás- és cél-revízióazonosító.
- JOB FILE Blob-ellenőrzés darabszáma és bájtmérete, amelynek egyeznie kell az IndexedDB leltárral.
- A felhőszinkron quiesced állapota, nulla függő írás/újrapróbálkozás/lehúzás, session user, helyi owner és generációazonosító.
- A tulajdonosjelző és baseline külön ellenőrzése, ugyanahhoz a bejelentkezett felhasználóhoz kötve.

A kapu továbbra is tiszta policy-függvény: nem kérdez le adatbázist, nem állítja le a szinkront, nem másol, nem töröl és nem ír adatot. A bemeneti bizonyítékok hiteles előállítása a későbbi integráció feladata; a puszta objektum önmagában nem kriptográfiai bizonyíték. A tényleges migráció továbbra sincs bekötve a PWA indulásába.


## Személyes időformázó segéd – óra:perc megjelenítés (30.1.50)

A `timeText(date)` tiszta formázó függvény átkerült a már betöltött `personal-time-utils.js` modulba. A függvény a helyi idő szerinti órát és percet kétjegyű `HH:MM` alakban adja vissza. A régi inline deklaráció eltávolításra került; a globális kompatibilis `window.timeText` hivatkozás megmaradt, és a segéd a modul névterén keresztül is elérhető. A modul tesztje lefedi a kétjegyű formázást és a stabil globális/névtér hivatkozást. A Service Worker cache v11-re frissült, így az új modul offline induláskor is elérhető.

Ez a változtatás kizárólag egy tiszta formázó segéd áthelyezése: a dátumok, munkaidő-adatok, bérszámítás, emlékeztető-logika és felhőszinkron működése nem változik. A teljes alkalmazás regressziós és böngészős tesztelése továbbra is hátravan.


## Személyes havi bejegyzés-szűrő leválasztása (30.1.51)

A `monthEntriesFor(entries, month)` tiszta adatsegéd átkerült a `personal-work-utils.js` modulba. A korábbi `monthEntries(month)` alkalmazásszintű függvény megmaradt kompatibilitási burkolóként, így a meglévő képernyők és kimutatások hívásai változatlanok; a szűrés tényleges végrehajtását az új modul végzi. A szűrés változatlanul a dátum `startsWith(month)` feltételét használja, ezért a meglévő hónapválasztási viselkedés megmarad. Tesztek fedik le a hónapváltást, a hónapon belüli első/utolsó napot és az üres eredményt. A Service Worker cache v12-re frissült.

A változtatás nem módosítja a bejegyzések tartalmát, sorrendjét, a munkaidő- vagy túlóraszámítást, a bérkimutatást és a felhőszinkront. A teljes alkalmazás regressziós tesztelése továbbra is hátravan.


## Személyes HTML-szöveg escape segéd leválasztása (30.1.52)

Az idővonal korábban lokálisan deklarált `safeTimeline` függvénye átkerült a `personal-data-utils.js` modulba `escapeHtml(value)` néven. Az idővonal az új közös segédre hivatkozik, miközben a helyi `safeTimeline` alias megőrzi a meglévő renderelő kód változatlan hívásait. A kódolás pontosan megtartja a korábbi karakterleképezést (`&`, `<`, `>`, idézőjelek és aposztrófok), a nullish értékek és egyéb bemenetek korábbi `String(value ?? "")` viselkedésével. Egységtesztek ellenőrzik a speciális karaktereket, a null értéket, a számot és a normál szöveget. A Service Worker cache v13-ra frissült; a data-utils modul már része az alkalmazás shellnek.

A módosítás kizárólag HTML-szöveg escape-elést helyez át, nem változtatja az idővonal eseményeit, a munkaidő- és bérszámítást, a tárolást vagy a felhőszinkront. A teljes regressziós és böngészős ellenőrzés továbbra is hátravan.


## Ismétlődő személyes HTML-escape kódok összevonása (30.1.53)

A közös `MYSHIFT_PERSONAL_DATA_UTILS.escapeHtml` segédre állt át a vezetési lista, a projektáttekintő és az éves/havi riport három további helyi escape-függvénye is. A meglévő helyi `safeDrive` és `safe` aliasok megmaradtak, ezért a hívó kódok és a renderelési szerződés változatlan. Az escape algoritmus egyetlen központi implementációban marad, amelyet az előző egység tesztjei fednek le. A Service Worker cache v14-re frissült.

Ez a konszolidáció nem változtatja az adatok forrását, a listák sorrendjét, a riportok számításait, a munkaidő/bér logikát vagy a felhőszinkront. A teljes alkalmazás regressziós tesztelése továbbra is hátravan.


## További riportnézetek escape-segédjeinek összevonása (30.1.54)

Három további személyes nézetben a helyi `safe` HTML-kódoló alias átállt a közös `MYSHIFT_PERSONAL_DATA_UTILS.escapeHtml` függvényre. A `safeName` külön maradt, mert annak korábbi `String(name)` konverziója eltér a nullish értékeket üres szöveggé alakító közös segéd bemeneti szerződésétől; ezt nem vontam össze viselkedésváltoztatás árán. A Service Worker cache v15-re frissült. A már meglévő escape-egységtesztek a közös implementáció karakterkódolását fedik le.

A változtatás csak a személyes riportnézetek szöveg-biztonságos HTML-be illesztésének közösítését érinti; a kimutatások számai, adatforrásai, munkaidő/bér logikája és a felhőszinkron változatlan. A teljes regressziós ellenőrzés továbbra is hátravan.


## Személyes garázs-, projektfájl- és riport-escape segédek közösítése (30.1.55)

A SAJÁT alkalmazás garázsnézetének `garageSafe`, projektfájl-nézetének `myshiftJobFileEscape` és HTML-riportjának `reportEscape` függvényei mostantól a már tesztelt `MYSHIFT_PERSONAL_DATA_UTILS.escapeHtml` közös implementációra delegálnak. A régi függvénynevek és hívási pontok megmaradtak, így a renderelő és riportkódok szerződése nem változott. A céges munkaterület saját escape-függvényeit szándékosan nem módosítottam.

A Service Worker cache v16-ra frissült. Ez a módosítás kizárólag HTML-szöveg escape-elésének közösítését érinti; nem változtat adatot, munkaidő- vagy bérszámítást, biztonsági mentést vagy felhőszinkront. A teljes regressziós és böngészős tesztelés a fejlesztési kör végére marad.


## Magyar húsvétdátum-számítás külön naptármodulba emelése (30.1.56)

A SAJÁT alkalmazás magyar ünnepnaptárának Meeus/Jones/Butcher algoritmust használó `getHungarianEasterSunday` függvénye külön `personal-calendar-utils.js` modulba került. A korábbi globális függvénynév változatlanul elérhető, a modul emellett fagyasztott `MYSHIFT_PERSONAL_CALENDAR_UTILS` névteret biztosít. Az új modul a személyes alkalmazás HTML-betöltési sorrendjében a time-utils után, a Service Worker offline shellben is szerepel.

Új egységtesztek ellenőrzik a 2024–2027-es ismert húsvétvasárnapokat és a globális/névtér hivatkozás azonosságát. A Service Worker cache v17-re frissült. A meglévő ünnepnap- és naptárfeldolgozás, a munkaidő/bérszámítás, a tárolás és a felhőszinkron logikája nem változott. A teljes regressziós tesztelés a fejlesztési kör végére marad.


## Magyar ünnepnaptár napi besorolásának leválasztása (30.1.57)

A `getHungarianCalendarDayInfo` tiszta naptársegéd is átkerült a `personal-calendar-utils.js` modulba a húsvétdátum-számítás mellé. A régi globális függvénynév megmaradt, ezért a naptárrenderelő változatlanul hívhatja. Az egységtesztek ellenőrzik a 2026-os újévet, nagypénteket, húsvéthétfőt, pünkösdhétfőt, valamint a jelenlegi 2026-os áthelyezett munkanapokat és a visszavont decemberi nap kihagyását.

A Service Worker cache v18-ra frissült. A naptár besorolási szabályai nem változtak, csak a kód helye; a munkaidő/bérszámítás, adatmentés és felhőszinkron érintetlen. A teljes tesztkör továbbra is a fejlesztések végére marad.


## Személyes csatolmány-méretformázó külön modulba emelése (30.1.58)

A projektfájlok nézetének tiszta `myshiftJobFileSize` megjelenítési segédje külön `personal-file-utils.js` modulba került. A korábbi globális függvénynév változatlanul elérhető, a modul fagyasztott `MYSHIFT_PERSONAL_FILE_UTILS` névteret is biztosít. Az új script az indexben és az offline Service Worker shellben is szerepel.

Új egységtesztek fedik le a KB/MB határértékeket, a kerekítést, valamint a nullish és hibás bemenetek korábbi kezelését. A Service Worker cache v19-re frissült. A fájlok mentése, feltöltése, letöltése, a tárhely és a felhőszinkron nem változott; csak a méret feliratait előállító függvény került át.


## GPS-időmérő kijelzési segédjének közösítése (30.1.59)

A SAJÁT alkalmazás GPS-út rögzítőjének eltelt időt `HH:MM:SS` formában megjelenítő `driveGpsClock` függvénye átkerült a már betöltött `personal-time-utils.js` modulba. A korábbi globális függvénynév megmaradt, így a GPS-rögzítő hívásai változatlanok. A működéshez nem kellett új scriptet betölteni.

Két egységteszt ellenőrzi a nullát, másodperc/perchatárokat, egy órán túli időt, a 24 órát meghaladó kijelzést, a negatív érték kezelését és a globális kompatibilitást. A Service Worker cache v20-ra frissült. A GPS-helyadatok, útvonalrögzítés, mentett munkamenetek és felhasználói adatok kezelése nem változott.
\n## Platform-admin jogosultságok leválasztása a SAJÁT alkalmazásból\n\nA SAJÁT PWA korábbi beágyazott céges felületéből eltávolítottuk a platform-főadmin szerepkörre épülő kivételeket: a platform-admin RPC-vel végzett céges szerepkör-felülírást, a külön Cégvezetői jogosultság kliensoldali kapcsolóját és a platform-admin munkacsoport-hozzáférési kerülőutat. A SAJÁT alkalmazás céges tagságkezelése ezután kizárólag az aktív szervezeti tagság és a céges szerepkör alapján működik. A védett céges admin/owner tagságot a régi SAJÁT felület nem módosíthatja. A CÉGES/KÖZPONTI alkalmazások saját jogosultsági folyamatait ez nem módosítja.\n\n## Céges meghívások állapotkezelése\n\nA SAJÁT alkalmazás korábbi beágyazott céges felületének meghívásállapot-számítása külön `personal-company-utils.js` modulba került. Az elfogadott és visszavont állapot elsőbbséget élvez a lejárati dátummal szemben; a hiányzó vagy hibás lejárat nem tekinthető függő meghívásnak; a lejárat pillanatában a meghívás már nem visszavonható függőként. A modul offline elérhető, célzott Node-tesztekkel védett.\n\n## Céges tagsági jogosultsági szabályok\n\nA SAJÁT alkalmazás beágyazott céges felületének kliensoldali szerepkör-döntései ugyanebbe a `personal-company-utils.js` modulba kerültek. A modul a tagság aktív állapotát, a tagkezelést, a védett admin/owner tagságot, a munkacsoportokat, béradatok megtekintését/kezelését, járműparkot, műszaktervezést, munkabejegyzés-megtekintést és jóváhagyási feladatokat tiszta függvényekben kezeli. A szerveroldali RLS és RPC ellenőrzések változatlanul kötelezők; ezek a kliensoldali szabályok nem biztonsági határok.\n\nA szerepkör-azonosító szabályok is külön tesztelt API-t kaptak: az adminisztrátor és a cégvezető külön szerepkör marad, a csoportvezető nem kap teljes módosítási napló-hozzáférést, a projektadminisztráció pedig aktív admin vagy cégvezető tagsághoz kötött.\n

## Közös DOM segédréteg

A SAJÁT alkalmazás a `../shared/dom.js` modult a saját inline felületi kód előtt tölti be. A modul egyetlen `window.MYSHIFT_DOM` névtérben biztosít DOM-lekérő és PostgREST-lapozó technikai segédeket; nem hoz létre globális `$` vagy `myshiftFetchAllRows` neveket, és nem tartalmaz jogosultsági logikát. A SAJÁT céges jelentési lekérdezései erre a közös lapozó API-ra delegálnak. A modul az offline app shell része, a betöltési sorrendet külön boundary teszt védi.


## Közös PostgREST-lapozó használata

A SAJÁT alkalmazás személyes adatsegédje megtartja a korábbi `myshiftFetchAllRows` és `MYSHIFT_PERSONAL_DATA_UTILS.fetchAllRows` kompatibilis API-kat, de a lapozást már a `MYSHIFT_DOM.fetchAllRows` közös implementáció végzi. A közös DOM modul betöltési sorrendjét és a delegálást külön SAJÁT boundary teszt ellenőrzi. Így a SAJÁT és a CÉGES PWA nem tart fenn két eltérő PostgREST-lapozó implementációt. A változtatás nem módosít jogosultságot, lekérdezési szűrőt vagy adatot.


## SAJÁT DOM-elemlekérés közösítése

A SAJÁT alkalmazás korábbi `$` segédfüggvénye mostantól a `MYSHIFT_DOM.getElementById` közös DOM API-ra delegál. A globális `$` alias és a meglévő hívási pontok megmaradnak, így a képernyők működéséhez nem kell átírni a meglévő kódot. A betöltési sorrendet és a delegálást boundary teszt ellenőrzi. Ez technikai DOM-segéd közösítés, nem jogosultsági vagy adatkezelési változtatás.


## Közös céges meghívásállapot-szabály

A SAJÁT alkalmazás meghívásállapotát az apps/shared/company-invitation-utils.js közös modul számítja. A SAJÁT megtartja a korábbi objektum alakú API-t (status, label, pending), de az állapotot már a közös szabályból képezi. A közös modul az alkalmazás előtt töltődik be és a Service Worker app shell része; a cache v31. A működést a közös unit teszt és a SAJÁT boundary teszt védi.


A védett céges tagok felismerése szintén a közös meghívás- és tagsági segédmodul része. Az adminisztrátori és cégvezetői szerepkörök, valamint a company_owner jogosultsági flag ugyanazon tesztelt szabály szerint védettek a SAJÁT és CÉGES felületen.


## SAJÁT → CÉGES munkaterület-átadás

A SAJÁT PWA nem jelenít meg beágyazott céges munkaterületet. Ha a régi munkaterület-váltó kód céges célpontot kap, a felhasználót a relatív `../ceges/` útvonalon a külön CÉGES PWA-ba irányítja. A CÉGES alkalmazás saját bootstrapje és szerveroldali tagsági/RLS ellenőrzése dönt a hozzáférésről; a SAJÁT nem ad át vagy tárol céges jogosultságot. A shell cache v33, a viselkedést boundary teszt ellenőrzi.


A SAJÁT felhőszinkron már nem ellenőrzi a korábbi beágyazott céges munkaterület állapotát: a személyes PWA saját adatszinkronja nem függ a céges tagságellenőrző UI-kódtól. A régi céges értesítési belépési pont a külön CÉGES PWA-ra irányít. A régi SAJÁT workspace localStorage-kulcs megszűnt; a leválasztást boundary tesztek védik, a shell cache v35.


A SAJÁT alkalmazásban a korábbi céges szervezetválasztó és a céges jóváhagyási beállítás módosító belépési pontja explicit `MYSHIFT_APP_KIND === "sajat"` korai visszatérést kapott. Így régi vagy később visszakerülő eseménykezelő sem indíthat céges szervezetbetöltést vagy módosítást a személyes PWA-ból. A boundary tesztek és a shell cache v36 ezt a határt védik.


A SAJÁT felhőszinkronból eltávolítottuk a már elérhetetlen céges munkaterület-ellenőrző ágat és annak ideiglenes, mindig engedélyező segédfüggvényét. A SAJÁT felhőszinkronja így nem függ céges UI-jogosultság-ellenőrzéstől; a céges szervezetválasztó védelme külön megmarad. A shell cache v37.


A SAJÁT HTML-ből eltávolítottuk a hivatkozás nélküli `myshiftCompanySetWorkApprovalRequired` céges beállításkezelőt. A forrásban kizárólag a függvény deklarációja szerepelt, eseménykezelő vagy más hívó nem; a CÉGES PWA saját beállításkezelése ettől független. A boundary teszt most a maradék árva handler hiányát ellenőrzi, a SAJÁT shell cache v38.
