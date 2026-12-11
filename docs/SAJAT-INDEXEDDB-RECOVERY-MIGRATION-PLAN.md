# SAJÁT MYSHIFT IndexedDB helyreállítási és migrációs terv

Állapot: tervezési dokumentum, nem végrehajtható migráció.

## Biztonsági invariánsok

1. A legacy adatbázisok (`myshift_auto_backups_v1`, `myshift_job_file_v1`) migráció közben csak olvashatók.
2. A forrásfiók azonosítója, a bejelentkezett Supabase-fiók és a helyi owner kulcs minden művelet előtt, közben és után egyezzen.
3. A céladatbázis neve kizárólag a SAJÁT alkalmazás névterébe tartozhat. A rekordok meglévő üzleti mezőit változatlanul kell hagyni; az owner-metaadat csak külön migrációs envelope-ban vagy kompatibilis, nem ütköző mezőben tárolható.
4. A céladatbázis csak üres, újonnan létrehozott adatbázis lehet. Már létező cél esetén automatikus folytatás vagy felülírás tilos.
5. A régi források és a tulajdonosi archívum nem törölhető, amíg a cél teljes tartalmi ellenőrzése és a visszaállítási próba nem sikerült.
6. Fiókváltás és felhőszinkron a teljes művelet alatt quiesced állapotban marad.
7. Az azonos origin alatti IndexedDB adatbázisnév-prefix önmagában nem jelent hozzáférési biztonsági határt. A cél-DB szétválasztás javítja a névterezést és az alkalmazásszintű izolációt, de a valódi origin-szintű határhoz külön origin/subdomain szükséges.

## Forrásoldali séma – a SAJÁT alkalmazás kódjából ellenőrizve

| Legacy DB | Object store | keyPath | Rekord |
|---|---|---|---|
| `myshift_auto_backups_v1` | `snapshots` | `id` | `{id, createdAt, data}` |
| `myshift_job_file_v1` | `files` | `id` | `{id, projectName, name, type, size, folder, createdAt, blob}` |

Mindkét adatbázist a kód 1-es verzióval nyitja meg; a store-okat hiány esetén hozza létre, `keyPath: "id"` beállítással. A jelenlegi létrehozó kódrészletek nem definiálnak indexeket. A másolásnak a futásidejű forrás-sémát kell olvasnia és összevetnie ezzel az ismert alapsémával; eltérés esetén blokkolnia kell.

A JOB FILE `blob` mezője a tényleges fájltartalom. Ennek teljes byte-tartalmát, MIME-típusát és méretét ellenőrizni kell, nem elég a rekord metaadatainak egyezése.

## Kiegészítő böngészőtárhely-leltár – aktuális forráskód

A fejlesztési ágon ellenőrzött fájlok alapján:

- `apps/sajat/index.html`: 52 `localStorage` hivatkozás. A statikus kulcsok: `works`, `drives`, `projects`, `settings`, `mp_works`, `mp_settings`, `mp_last_reminder_date`, `mp_timer`, `myshift_garage_vehicles_v1`. További névvel ellátott kulcsok: `myshift_local_owner_v1`, `myshift_cloud_baseline_v1`, `myshift_local_archive_v1:<userId>:<timestamp>` (felhasználónkénti archívum), `myshift_drive_active_v1`, valamint a `myshift_sajat_unlocked_workhour_milestones` célkulcs. A `key`, `storageKey` és `previousStorage` változókon keresztül végzett általános műveletek külön hívási útvonal-elemzést igényelnek. Az IndexedDB hivatkozások is a monolitikus belépőben vannak.
- `apps/sajat/storage-migration.js`: explicit kulcsleképezést, prefixelt archívumvizsgálatot és nem destruktív másolási segédeket tartalmaz, de jelenleg nincs betöltve az `index.html`-be. A helper megléte ezért nem jelenti azt, hogy az alkalmazás már az új kulcsokat használja.
- `apps/ceges/company.js`: 5 `localStorage` hivatkozás; a statikus kulcselőtag `myshift_ceges_org_`, továbbá legacy `myshift_company_` előtag is szerepel. A céges alkalmazás nem használ IndexedDB-t.
- `apps/kozponti/central.js`: a vizsgált fájlban nincs `localStorage`, `sessionStorage` vagy IndexedDB hivatkozás.

**Következtetés:** a SAJÁT alkalmazás adatelérése még nem lett teljesen átvezetve a névterezett tárolóra. A migrációs helper jelenleg előkészítő eszköz. A migráció előtt a dinamikus kulcsképzéseket, archívum-prefixeket, mentési és visszaállítási útvonalakat is teljesen fel kell térképezni; a puszta statikus kulcslista alapján nem biztonságos automatikusan migrálni.

## Naplóállapotok – két külön életciklus

### Már implementált tulajdonosi archívumnapló

A jelenlegi `apps/sajat/indexeddb-migration.js` archívumírója ezt az állapotgépet használja:

`prepared` → `writing` → `stored` → `verified`.

Hiba vagy megszakadás esetén az állapot `recovery-required` lehet; innen kizárólag `writing` állapotba lehet visszatérni, majd az archívum tartalmát újra ellenőrizni kell. A `verified` végállapot, abból további átmenet nem engedélyezett. A tulajdonosi kulcsot, archívumazonosítót és állapotot minden naplóolvasásnál és -írásnál ellenőrizni kell.

Ez a napló kizárólag a forrásadatok tulajdonosi archívumának elkészülését igazolja. **Nem jelenti a céladatbázisok migrációját vagy a restore sikerét.**

### Későbbi migrációs napló

A tényleges migráció külön, bővebb életciklust igényel: `prepared` → `target-created` → `records-copied` → `target-verified` → `restore-verified` → `committed`.

A megszakított vagy ellentmondásos migráció külön helyreállítási állapotba kerül. A `committed` csak ellenőrzött cél és sikeres visszaolvasási próba után engedélyezett. A forrás törlése nem része ennek a migrációnak.

## Fázisok

### 0. Előfeltétel és leltár
- Mindkét legacy adatbázis és store séma rögzítése.
- Rekordszám, elsődleges kulcsok, indexek és Blob-tartalom ellenőrzése.
- Tulajdonos-hozzárendelés bizonyítása. Ha a legacy rekord nem köthető egyértelműen az aktuális ownerhez, migráció blokkolt.
- A meglévő owner archive és journal állapotának ellenőrzése.
- A jelenlegi tesztek fake IndexedDB-je nem teljes böngészőszimuláció: a migrációs implementáció előtt a teszt double-t ki kell egészíteni a valós keyPath/store schema és tranzakciós abort viselkedésével.

### 1. Céladatbázis létrehozása
- Csak akkor, ha mindkét cél-adatbázis hiányzik.
- A store-ok és indexek sémája a forrásból származó, ellenőrzött sémaleírás alapján készül.
- A rekordok alkalmazás által használt mezői változatlanok maradnak; owner-azonosító és migrációs azonosító külön envelope/journal rekordban kapcsolódik hozzájuk.
- A forrás adatbázisokhoz továbbra is csak readonly tranzakció használható.
- A céladatbázisok létrehozása és mindkét DB másolása egyetlen közös IndexedDB-tranzakcióban nem lehetséges; a journalnak kezelnie kell a két DB közötti részleges állapotot.

### 2. Idempotens másolás
- Stabil, determinisztikus rekordazonosító alapján, kötegelt tranzakciókban.
- Minden köteg előtt és után owner/session/quiescence ellenőrzés.
- Újrapróbálás csak akkor megengedett, ha a célrekord teljes tartalma azonos; eltérés esetén blokkolás.
- JOB FILE Blob-oknál MIME-típus, méret és teljes bájttartalom ellenőrzése.
- Ne használjon vak `put()` felülírást: előbb ütközésvizsgálat, majd kizárólag üres célba `add()`.

### 3. Teljes cél-ellenőrzés
- Store-onkénti rekordszám és kulcskészlet egyezése.
- Rekordonkénti metaadat-egyezés; Blob-ok teljes tartalmának ellenőrzése.
- Cél owner binding és journal állapot ellenőrzése.
- A forrás ismételt readonly olvasása és a migráció előtti snapshot-tal való egyezés.

### 4. Helyreállítási próba
- Külön, tesztelhető restore API, amely csak ownerhez tartozó archívumból állít vissza.
- Restore kizárólag üres, elkülönített célba történhet; meglévő adatok felülírása tilos.
- Először száraz próba: minden rekord és Blob visszaolvasható-e, forrás és cél összevetése.
- Éles visszaállítás csak explicit felhasználói művelettel, megerősített fiókazonossággal.
- A próba után az eredeti cél érintetlen marad; a teszt cél külön névtérben törölhető csak akkor, ha az erre vonatkozó teszt bizonyítja az owner-ellenőrzést.

### 5. Aktiválás és későbbi takarítás
- Az alkalmazás csak a `restore-verified` és `target-verified` állapot után válthat az új adatbázisokra.
- A régi adatbázisok legalább egy teljes kiadási cikluson át megmaradnak.
- Legacy törlés külön, későbbi változtatás és külön jóváhagyás tárgya; automatikus törlés nem készül.

## Kötelező hibatesztek

- Fiókváltás a forrásolvasás, kötegelt írás és ellenőrzés közben.
- Tulajdonoskulcs eltérése és hiányzó session.
- Félbeszakadás minden naplóállapot után, majd idempotens újraindítás.
- Már létező vagy részben létrehozott céladatbázis.
- Duplikált rekordkulcs, hiányzó store, megváltozott séma.
- Blob bájtsérülés, MIME/size eltérés.
- Archívum vagy journal manipulációja.
- Forrásadat változása a snapshot után.
- Restore idegen ownerrel és nem üres célba.
- Böngésző bezárása vagy IndexedDB quota/transaction abort.
- Azonos originről egy másik alkalmazás által végzett cél-DB olvasási próba; ez dokumentálja, hogy a prefix nem origin-határ.

## Jelenlegi tényleges állapot

A jelenlegi implementáció tulajdonosi archívumot készít és ellenőriz, a napló állapotmenetét védi, valamint readonly másolási tervet tud előállítani. A naplótesztek lefedik az engedélyezett előrehaladást, a tiltott visszalépést, a végállapotot, a sérült tulajdonosi kötést és az ismeretlen állapotot.

A tényleges cél-adatbázis létrehozása, rekordmásolás és restore még nincs bekötve. A fiókváltás a közös legacy adatbázisok jelenlétében fail-closed módon leáll. Ezt a védelmet nem szabad eltávolítani, amíg a migrációs és restore fázisok, valamint a hozzájuk tartozó hibatesztek nem készültek el.

A forrás store-ok keyPath-ja és a két rekordtípus a jelenlegi `apps/sajat/index.html` adatbázisnyitó és író kódjából lett ellenőrizve. A migrációs tesztek fake adatbázisa jelenleg leegyszerűsített; a tényleges másolás előtt valós IndexedDB-viselkedést jobban modellező tranzakciós, schema- és abort-tesztekkel kell bővíteni.

Ez a dokumentum kizárólag végrehajtási specifikáció; nem módosít adatbázist, felhasználói adatot vagy éles alkalmazást.
