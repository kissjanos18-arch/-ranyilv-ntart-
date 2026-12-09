# MYSHIFT SAJÁT – migrációs életciklus-állapotgép

Állapot: 30.1.103 – tiszta állapotgép és automatizált policy-tesztek

## Elkészült
- `apps/sajat/migration-lifecycle.js`: memóriában működő, fail-closed életciklus-vezérlő.
- `apps/sajat/migration-lifecycle.test.js`: izolált Node tesztek.
- Nincs localStorage, IndexedDB, Supabase, hálózat, időzítő vagy tényleges másolás.
- A modul importálása nem indít műveletet, és a SAJÁT PWA HTML-je továbbra sem tölti be.

## Állapotgép
`uninitialized` → explicit `legacy-active` → `quiescing` → `quiesced` → `migration-review` → `copying` → `verification-required` → `new-namespace-active`.

Hibás/hiányzó állapot nem engedélyez szinkront. A quiesce azonnal tiltja az új műveleteket, de a már megkezdett műveletek tokennel lezárhatók. Csak nulla aktív művelet után lesz `quiesced`. A névtér aktiválásához külön localStorage, IndexedDB, owner/baseline és cloud-quiescence bizonyíték kell. A bizonyítékokat ez a modul nem állítja elő.

## Fontos korlát
Ez még nem az inline szinkron integrációja. Nem állít le timeoutokat vagy fetch-eket. Minden sync belépési pontot később be kell kötni, és minden megkezdett műveletet `try/finally` ágon lezárni. Addig a modult nem szabad a PWA indulásába bekötni.

## Érintetlen
A futó `index.html`, a felhőszinkron, migrációs segédek, helyi és felhőadatok, Supabase és `main` változatlan.


## Tulajdonoshoz kötött IndexedDB-archívumtároló

Az `apps/sajat/indexeddb-migration.js` most tartalmazza a különálló `myshift_sajat_owner_archives_v1` adatbázisba író archívumtároló segédeket.

- Az archívumot csak a forrásrekordok és a tulajdonos/archívumazonosító előzetes ellenőrzése után fogadja.
- A `archives` objektumtár `add()` művelete új archívumot hoz létre; meglévő azonosítót nem ír felül.
- A mentés tranzakcióját megvárja, majd külön readonly tranzakcióval visszaolvassa a rekordot.
- A visszaolvasott teljes tartalmat újra összehasonlítja a forrás pillanatfelvételével, beleértve a JOB FILE Blob bájtjait és MIME-típusát.
- A kulcs tulajdonosazonosító-hossz előtaggal képződik, így az összefűzött tulajdonos/archívumazonosító párok nem ütközhetnek.
- A lekérdezés tulajdonoshoz és archívumazonosítóhoz kötött; másik tulajdonos nem olvashatja ki az adott archívumot ezen API-n keresztül.

**Integrációs korlát:** ezek a metódusok még nincsenek bekötve a fiókváltás/archiválás felhasználói folyamatába. Nem történik automatikus forrásadatbázis-olvasás, forrásadatbázis-törlés, cloud-sync quiesce vagy tulajdonosváltás. A fiókváltási korlátozás ezért változatlanul érvényes; a következő lépés a valódi, frissen ellenőrzött forrásleltárból történő archiválási folyamat és recovery-journal integrációja.


## Tartós archívum-helyreállítási napló

Az archívum-adatbázis 2-es verziójú sémája külön `journal` objektumtárat tartalmaz. Az archívum mentési folyamata tulajdonoshoz és archívumazonosítóhoz kötött állapotnaplót vezet:

`prepared` → `writing` → `stored` → `verified`

Hiba esetén a folyamat `recovery-required` állapotot rögzíthet. Innen csak új írási kísérlet indítható; a már `verified` állapotú napló nem léptethető vissza. A naplóállapot átmenetét readwrite tranzakcióban, a korábbi állapot lekérdezésével és ellenőrzésével hajtja végre.

A napló külön tulajdonos-ellenőrzött, readonly lekérdezéssel olvasható vissza. Ez jelenleg az archívum tárolási és visszaellenőrzési rétegének része, de még nem a fiókváltás vezérlőfolyamata. A forrásadatbázisok törlése, az automatikus migráció és a felhőszinkron quiesce továbbra sincs engedélyezve.


## Tartós archívum-helyreállítási napló

Az archívumtároló adatbázis 2-es verziója külön `journal` objektumtárat tartalmaz. A napló az archívum tulajdonosához és archívumazonosítójához kötött, és állapotátmenetei korlátozottak:

`prepared → writing → stored → verified`

Hiba esetén az állapot `recovery-required` lehet; innen csak új írási kísérlet indítható. A már ellenőrzött archívum állapotából nem lehet visszalépni. A tárolási folyamat a forráscsomag ellenőrzése után előkészíti a naplót, írás közben frissíti, majd a külön visszaolvasási ellenőrzés után jelöli `verified` állapotúnak.

A tárolási eredmény `persisted` jelzője külön jelzi, ha az archívum már lemezre került, de egy későbbi naplózási/visszaellenőrzési lépés hibázott. Ez megakadályozza, hogy a hívó tévesen nem mentett állapotként kezeljen egy már tárolt archívumot.

**Korlát:** a journal még nem jogosít fel forrásadatbázisok törlésére vagy fiókváltásra. A teljes forrásleltár, friss migrációs preflight, quiesce, visszaállítási útvonal és az összes érintett adattár végső ellenőrzése továbbra is szükséges.
