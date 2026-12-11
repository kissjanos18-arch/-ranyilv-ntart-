# SAJÁT MYSHIFT – IndexedDB másolómotor állapot

Dátum: 2026-12-10
Ág: `architecture/three-app-separation-plan`
PR: #549

## Elkészült fejlesztési egység

Az `apps/sajat/indexeddb-copy-engine.js` külön, explicit hívású másoló- és archívum-visszaállító motort ad. A modul importálása önmagában nem nyit IndexedDB-t, nem végez migrációt, és nincs betöltve a SAJÁT PWA üzleti adatútvonalaiba.

A motor csak akkor indulhat, ha:
- a hívó átadja a korábbi readonly előellenőrzés által előállított, teljes `indexeddb-copy-plan-ready` tervet;
- a bejelentkezett tulajdonos, a helyi owner és a quiesced cloud sync állapota a rögzített generációval egyezik;
- a tárolt owner archive külön ellenőrző callbackkel ismét igazolt;
- mindkét céladatbázis hiányzik;
- a forrás séma, verzió, rekordszám és Blob-leltár változatlan.

A cél adatbázis létrehozása kizárólag új, 1-es verziójú adatbázisban történik. A rekordok és az owner/archive kötést tartalmazó metaadat egyetlen readwrite tranzakcióba kerülnek. A rekordok írása `add()` művelettel történik, nem felülíró `put()`-tal. A célból történő visszaolvasás és teljes rekord-összehasonlítás, Blob-méret és bájttartalom ellenőrzése kötelező. A readback ellenőrzi a cél adatbázis verzióját és a két elvárt object store kizárólagos jelenlétét is.

## Archívum-visszaállítás

A motor külön `restoreOwnerArchiveToIsolatedTargets` műveletet is tartalmaz. Ez kizárólag a két dedikált, üres SAJÁT restore céladatbázisba írhat, másik tulajdonos archívumát elutasítja, a célok létezését előzetesen ellenőrzi, és visszaolvasás után rekord- és Blob-ellenőrzést végez. A visszaállítás a forrásarchívumot és a legacy adatbázisokat nem módosítja. A művelet továbbra sincs az alkalmazásba bekötve; explicit hívói oldali archívum-ellenőrző callback szükséges.

## Tartós migrációs journal

Az új motor külön, SAJÁT névterű `myshift_sajat_indexeddb_migration_journal_v1` adatbázisban tárolja a másolási kísérletet. A napló kulcsa a tulajdonos, az archívum és a kísérlet azonosítójához kötött. A változtathatatlan kontextus tartalmazza a migration ID-t, a két cél-adatbázis nevét, a források sémáját és rekord-/Blob-leltárát, a quiesced session generációját és a létrehozás időpontját. A két forrás rekordhalmazáról SHA-256 hash készül (a Blob-ok saját SHA-256 lenyomatával); a cél hash-ét másolás után külön ellenőrzi, és azonosnak kell lennie a forráséval.

Minden esemény tranzakciós, növekvő sorszámú és azonos `attemptId` / `verificationId` értékkel kötött. Az azonos tulajdonos/archívum hatókörben a kötés kétirányú: egy `attemptId` nem válthat `migrationId`-t, és egy `migrationId` sem rendelhető második `attemptId`-hoz. Az utóbbi ellenőrzés az append readwrite tranzakcióján belüli teljes journal-lekérdezéssel történik, így párhuzamos próbálkozások sem kerülhetik meg az ellenőrzést. Az események hash-eit a journal visszaolvasásakor ismét összeveti a rögzített forráskontextussal. A motor explicit kísérlet-, migráció- és ellenőrzésazonosítót követel. Már létező azonos kísérletet nem ír felül és nem indít újra automatikusan.

A `inspectPersistentMigrationJournal` API olvasási módban visszaadja a naplót és az állapotgép eredményét. Az `inspectPersistentMigrationRecovery` a korábbi naplót, az új kísérlet ürességét, a két forrás-előellenőrzést és a friss célleltárt a meglévő recovery classifierrel értékeli; nem ír naplót, nem hoz létre céladatbázist és nem töröl semmit. A célok létezési jelzéseit minden vizsgálatkor összeveti a `factory.databases()` élő IndexedDB-leltárával; eltérés vagy leltárhiba esetén nem ad újraindítási engedélyt. A `factory.databases()` dobása és nem tömb eredménye egyaránt külön `recovery-target-inventory-unavailable` hibával, naplómegnyitás és írás nélkül állítja le a vizsgálatot; mindkét ág célzott tesztet kapott. A recovery inspector a korábbi migration ID / owner / archive kötést is ellenőrzi, és friss, külön objektumokból újraépített preflightot követel. Külön teszt igazolja, hogy a hívó által hiányzónak jelölt, de ténylegesen létező IndexedDB-cél nem kaphat biztonságos újraindítási besorolást. Új kísérlet indítására kizárólag akkor adhat engedélyt, ha mindkét céladatbázis bizonyítottan hiányzik, és a classifier `safe-to-restart-from-empty` eredményt ad. A kimenet ezt `restartFromEmptyAllowed` mezőben jelzi; a `resumeAllowed` minden esetben hamis, mert meglévő célba történő folytatás nincs implementálva. Már létező, részleges, módosult vagy idegen cél esetén kézi ellenőrzést jelez. Ez továbbra is csak döntési előnézet: nem folytat automatikusan és nem végez rollbacket.

## Restore tartalom- és archívumleltár-ellenőrzés

A restore útvonal immár nemcsak a rekordok darabszámát ellenőrzi. Az archívum `sources` leltárát minden rekordcsoportnál összeveti a tényleges rekord-, egyedi azonosító-, Blob-darab- és Blob-bájt adatokkal. A célba írás előtt SHA-256 lenyomat készül a teljes rekordhalmazról; ez bekerül a cél metaadatába, majd a cél visszaolvasott rekordhalmazán újra kiszámításra kerül. A visszaállítás csak egyező hash, Blob-leltár, rekord-összehasonlítás és pontos cél-store készlet esetén jelölhet egy célrészt ellenőrzöttnek. Az archívum deklarált leltárának eltérése még a cél létrehozása előtt leállítja a műveletet.

## Globális migrációs életciklus-ellenőrző

Az `indexeddb-migration.js` új, tisztán ellenőrző `validateMigrationLifecycleJournal` függvénye a globális állapotok szigorú sorrendjét validálja: `prepared` → `target-created` → `records-copied` → `target-verified` → `restore-verified` → `committed`. A `committed` állapot restore-ellenőrzés nélkül érvénytelen; a `recovery-required` terminális állapot, amely után további esemény nem fogadható el. Minden eseményhez egyező migration/owner/archive kötés, egyedi eseményazonosító, folytonos sorszám és monoton időbélyeg szükséges.

Az állapotgéphez most külön, tartós lifecycle journal API készült: `appendPersistentMigrationLifecycleEvent` és `readPersistentMigrationLifecycle`. Ezek ugyanabban a SAJÁT journal adatbázisban, elkülönített `lifecycle:` kulcstérben tárolják a globális eseménysort; minden append tranzakcióban validálja a teljes következő naplót. A `committed` restore-ellenőrzés nélkül visszautasított, a visszaolvasás ismét validálja a tulajdonos/migráció/archívum kötést és az eseménysort. A copy útvonal már beköti a lifecycle naplót: a `prepared` esemény a célírás előtt, a `target-created` az első cél tényleges létrehozása után, a `records-copied` mindkét rekordcsoport másolása után, a `target-verified` pedig a célok visszaolvasásának és a végső archívum-ellenőrzésnek a sikeres befejezése után kerül rögzítésre. A copy folyamat szándékosan nem ír `restore-verified` vagy `committed` eseményt. Ha a saját kísérlet közben hiba történik, a motor megpróbálja a naplót `recovery-required` állapotba vinni; a naplózási hiba külön visszakerül az eredménybe. Már létező lifecycle naplót nem módosít egy új copy kísérlet. A restore útvonal is ugyanahhoz a kötelező migration/owner/archive identitáshoz kötött lifecycle naplót használja. Csak `target-verified` állapotból indulhat; a ténylegesen visszaállított és visszaolvasással ellenőrzött célok, valamint a végső archívum-ellenőrzés után rögzíti a `restore-verified`, majd a `committed` eseményt. A restore célok létrehozása előtti hiba nem változtatja meg a már érvényes `target-verified` naplót; cél létrejötte utáni hiba `recovery-required` állapotot kezdeményez. A teljes migráció továbbra sem aktiválható, mert a motor nincs az alkalmazásba bekötve.

## Megszakítás és helyreállítás

A motor minden adatbázis előtt, a célírás után, az ellenőrzés után és a teljes folyamat végén újra ellenőrzi a munkamenet-generációt és a quiesced állapotot.

Ha bármelyik lépés hibázik, a motor bezárja a megnyitott kapcsolatokat, jelentést ad a már létrehozott célokról, és kézi helyreállítási vizsgálatot kér. Nem törli automatikusan a céladatbázist, mert egy párhuzamos vagy részleges művelet tulajdonosi állapotának bizonyítása nélkül a törlés veszélyes lenne. A régi forrásadatbázisokat soha nem módosítja és nem törli.

Ez a viselkedés tudatosan fail-closed. A két külön adatbázis nem vonható egyetlen IndexedDB tranzakcióba, ezért a részleges állapotot külön kell felismerni és csak friss forrás-/célleltár után lehet folytatni.

## Teszt és CI

Az `apps/sajat/indexeddb-copy-engine.test.js` a tartós journal tranzakciós append/read útját egy célzott Fake IndexedDB adapterrel is vizsgálja: a lépésátmenet, a tulajdonosváltás, a hibás eseménysorrend, a forrás hash-ének utólagos módosítása, a Blob SHA-256 stabilitása, az olvasási recovery-inspection, valamint a részleges/módosult célleltár és a hiányos recovery-bemenet elutasítása is szerepel. A fájl jelenleg 49 célzott tesztesetet tartalmaz; ezek között a lifecycle journal tartós append/read, a restore előtti commit elutasítása és a restore utáni véglegesítés is szerepel. Tényleges Node futtatásuk még nem igazolt. Az új recovery-classifier teszt igazolja, hogy újraindításra csak két hiányzó cél mellett adható `safe-to-restart-from-empty`; a már létező, tartalmilag egyező célpár is külön `already-migrated-verified` besorolást kap, nem újraindítási engedélyt. Emellett ellenőrzi a kötelező kísérlet-/ellenőrzésazonosítókat, a hiányzó IndexedDB-függőséget, az import mellékhatás-mentességét, a hiányzó függőségeket, a nem ellenőrzött terv elutasítását, a nem quiesced / másik tulajdonosú session blokkolását és az idegen tulajdonos archívumának restore előtti elutasítását.

A globális életciklus-ellenőrző külön teszteli a restore előtti commit tiltását, az owner/archive kötés sérülését és a recovery-required terminális állapotát. A copy és restore engine dependency guard kötelezően megköveteli a lifecycle validátort; ennek hiányában a megfelelő művelet IndexedDB-hozzáférés előtt fail-closed módon leáll. A copy külön teszteli a második céladatbázis létrehozásának hibáját, valamint a `target-created`, `records-copied` és `target-verified` lifecycle események naplózási hibáit. Ezekben az esetekben a művelet hibával leáll, és a lifecycle `recovery-required` állapotba kerül. A restore teszteli a `target-verified` előfeltételt, a másik migration ID-val történő visszaállítás tiltását, a `committed` és `recovery-required` állapotból való újraindítás tiltását, valamint a commit-naplózási hiba utáni `recovery-required` állapotot. A migration journal külön teszteli a kétirányú egyediségkötést: egy attempt ID nem köthető át másik migration ID-ra, és ugyanaz a migration ID nem használható fel egy második attempt ID-val. A külön lifecycle naplóbejegyzés nem számít attempt rekordnak, ezt célzott teszt rögzíti. Az identity-scan olvasási hibája külön tesztben fail-closed módon leállítja az appendet, és nem hoz létre kísérleti rekordot. A restore külön teszteli a `restore-verified` naplózási hibáját is: a célok megmaradnak, a művelet nem jelent sikert, és a lifecycle `recovery-required` állapotba kerül. A restore kísérletet már a célmegnyitás előtt recovery-kötöttnek jelöli, így a létrehozás közbeni hiba sem marad naplózatlan. A storage migration workflow kiegészült a motor és tesztfájl útvonalaival, és a tesztfájl bekerült a Node tesztfuttatásba. A GitHub Actions eredménye a commit ellenőrzésekor még nem volt elérhető; sikeres CI-t ezért nem állítunk.

## Ami továbbra sem aktiválható

- Az új motor nincs betöltve az alkalmazásba.
- A SAJÁT üzleti adatútvonalai továbbra is legacy kulcsokat és adatbázisokat használnak.
- A fiókváltás fail-closed tiltása változatlan.
- A régi IndexedDB adatbázisok törlése nincs implementálva.
- Az offline cache/fiókváltás végleges átvezetése és a teljes regressziós teszt hátravan.
- Azonos origin alatt ez továbbra sem jelent origin-szintű biztonsági határt.

A változtatás kizárólag a PR fejlesztési ágát érinti. A `main`, az éles Supabase és a felhasználói legacy adatok változatlanok.


A korábban eltárolt napló olvasása és folytatása további fail-closed védelmet kapott: a dobó olvasási validátor strukturált, csak olvasó hibát ad; hibás eseménylista esetén új esemény nem írható a meglévő rekord fölé. A hozzáadott tesztek száma 47.


A journal olvasása immár explicit módon ellenőrzi a naplóverziót is (schemaVersion = 1), valamint az eseménylista és az attempt ID kötését. Ismeretlen verziójú rekord nem kerül átadásra a transition validatornak; a visszaolvasás csak olvasó, strukturált hibával áll le. A célzott tesztcsomag 48 esetre bővült.


Új hibainjektálásos teszt ellenőrzi, hogy a napló `put()` írási hibája tranzakciómegszakítást eredményez, és nem marad részlegesen elmentett journal rekord. A Fake IndexedDB adapter nem modellez teljes böngészős tranzakciós lock-sorosítást, ezért a párhuzamos writer garancia továbbra is a valódi IndexedDB readwrite tranzakciós szemantikáján alapul; ezt külön böngészős integrációs teszttel kell még igazolni.
