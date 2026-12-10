# SAJÁT MYSHIFT IndexedDB helyreállítási és migrációs terv

Állapot: tervezési dokumentum, nem végrehajtható migráció.

## Biztonsági invariánsok

1. A legacy adatbázisok (`myshift_auto_backups_v1`, `myshift_job_file_v1`) migráció közben csak olvashatók.
2. A forrásfiók azonosítója, a bejelentkezett Supabase-fiók és a helyi owner kulcs minden művelet előtt, közben és után egyezzen.
3. A céladatbázis neve kizárólag a SAJÁT alkalmazás névterébe tartozhat; a célrekordok owner mezője kötelező.
4. A céladatbázis csak üres, újonnan létrehozott adatbázis lehet. Már létező cél esetén automatikus folytatás vagy felülírás tilos.
5. A régi források és a tulajdonosi archívum nem törölhető, amíg a cél teljes tartalmi ellenőrzése és a visszaállítási próba nem sikerült.
6. Fiókváltás és felhőszinkron a teljes művelet alatt quiesced állapotban marad.

## Javasolt naplóállapotok

`prepared` → `target-created` → `records-copied` → `target-verified` → `restore-verified` → `committed`.

Bármely hibánál `blocked` állapot. A `committed` csak ellenőrzött cél és sikeres visszaolvasási próba után engedélyezett. A forrás törlése nem része ennek a migrációnak.

## Fázisok

### 0. Előfeltétel és leltár
- Mindkét legacy adatbázis és store séma rögzítése.
- Rekordszám, elsődleges kulcsok, indexek és Blob-tartalom ellenőrzése.
- Tulajdonos-hozzárendelés bizonyítása. Ha a legacy rekord nem köthető egyértelműen az aktuális ownerhez, migráció blokkolt.
- A meglévő owner archive és journal állapotának ellenőrzése.

### 1. Céladatbázis létrehozása
- Csak akkor, ha mindkét cél-adatbázis hiányzik.
- A store-ok és indexek sémája a forrásból származó, ellenőrzött sémaleírás alapján készül.
- Minden célrekordhoz ownerUserId és migrációs azonosító tartozik.
- A forrás adatbázisokhoz továbbra is csak readonly tranzakció használható.

### 2. Idempotens másolás
- Stabil, determinisztikus rekordazonosító alapján, kötegelt tranzakciókban.
- Minden köteg előtt és után owner/session/quiescence ellenőrzés.
- Újrapróbálás csak akkor megengedett, ha a célrekord byte-szinten/strukturálisan azonos; eltérés esetén blokkolás.
- JOB FILE Blob-oknál MIME-típus, méret és teljes bájttartalom ellenőrzése.

### 3. Teljes cél-ellenőrzés
- Store-onkénti rekordszám és kulcskészlet egyezése.
- Rekordonkénti metaadat-egyezés; Blob-ok teljes tartalmának ellenőrzése.
- Cél owner binding és journal állapot ellenőrzése.
- A forrás ismételt readonly olvasása és a migráció előtti snapshot-tal való egyezés.

### 4. Helyreállítási próba
- Külön, tesztelhető restore API, amely csak ownerhez tartozó archívumból állíthat vissza.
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

## Jelenlegi tényleges állapot

A jelenlegi implementáció archívumot készít és ellenőriz, valamint readonly másolási tervet tud előállítani. A tényleges cél-adatbázis létrehozása, másolás és restore még nincs bekötve. A fiókváltás a közös legacy adatbázisok jelenlétében fail-closed módon leáll. Ezt a védelmet nem szabad eltávolítani, amíg a fenti fázisok és tesztek nem készültek el.

Ez a dokumentum kizárólag végrehajtási specifikáció; nem módosít adatbázist, felhasználói adatot vagy éles alkalmazást.
