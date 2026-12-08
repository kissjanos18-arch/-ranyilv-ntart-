# MYSHIFT – nyitott PR-ok függőségi és beépítési térképe

Ezt a térképet a 2026-12-08-án elérhető GitHub PR-diffek alapján állítottuk össze. A PR-ok állapotát és alapágát minden beépítés előtt frissen újra kell ellenőrizni.

## Személyes hozzáférési alap – #546

- Új migráció: `supabase/migrations/20261208100000_myshift_210_personal_workspace_access_foundation.sql`.
- Új tábla: `myshift_private.myshift_personal_workspace_access`.
- A meglévő auth.users fiókok visszamenőleg `legacy_backfill` forrással kapnak hozzáférést.
- RLS engedélyezett, közvetlen hozzáférés visszavonva.
- A céges hozzáférés továbbra is az `organization_members` tagsághoz kötött.

**Értékelés:** ez adatbázis-hozzáférési alap, nem pusztán frontend-változás. A migrációt nem szabad a PR merge-elésével automatikusan élesnek tekinteni; külön migrációs sorrend és Supabase-környezet ellenőrzés szükséges.

## Személyes aktiválás és regisztráció – #547

A diff többek között:
- személyes hozzáférés RPC-ket hívó kliensoldali ellenőrzést és aktiválást ad hozzá;
- külön kezeli a céges tagsággal belépő és a személyes hozzáféréssel rendelkező fiókokat;
- módosítja a bejelentkezési/session kezelést és a munkaterület-választót.

**Függőség:** a #547 a #546 által létrehozandó adatbázis-objektumokra támaszkodik. A #546 nélkül a hozzá tartozó RPC-hívások nem működhetnek.

**Szétválasztási hatás:** a végleges három-PWA architektúrában a személyes hozzáférés ellenőrzésének a SAJÁT alkalmazás belépési útvonalához kell tartoznia; a céges belépés tagságalapú marad, a platform-admin külön ellenőrzést kap.

## Felhőszinkron és munkaterületváltás – #548

A diff többek között:
- megállítja a személyes felhőszinkron időzítőit, amikor a felhasználó elhagyja a személyes munkaterületet;
- csak személyes munkaterületen engedi a személyes szinkron ütemezését;
- ellenőrzi a fiók- és munkaterület-váltást a régi helyi adatok, IndexedDB mentések és JOB FILE mellékletek migrációja közben;
- védelmet ad az aszinkron JOB FILE műveleteknek a munkaterület-váltással szemben.

**Értékelés:** ez közvetlenül érinti a három alkalmazásra szétválasztás adatbiztonsági követelményeit. A külön PWA-kban a munkaterület-váltás helyett alkalmazás-origin/alkalmazás-azonosító határ lesz; a generációs és tulajdonos-ellenőrzések egy része továbbra is szükséges, de az új adatbázis-/origin-szerkezethez kell igazítani.

## Javasolt beépítési sorrend

1. A #546 SQL-migráció és RPC-függőségeinek teljes ellenőrzése; csak ezután lehet #546-ot beépíteni.
2. #547 beépítése #546 után, az autentikációs és hozzáférési útvonalak tesztelésével.
3. #548 biztonsági logikájának átvétele a személyes alkalmazás leválasztásakor; a jelenlegi PR-t nem szabad vakon ráolvasztani egy eltérő szerkezetű új alkalmazásra.
4. A céges és platform-admin oldalak leválasztásakor a tagság- és platform-admin RPC-ket a saját alkalmazásukban kell megtartani.
5. A teljes regressziós teszt a fejlesztési sorozat végén történjen; adatbázis-migrációt és éles hozzáférés-változtatást csak külön jóváhagyott lépésben szabad végrehajtani.

## Tiltások

- Ne merge-öljük a #547-et a #546 előtt.
- Ne futtassunk migrációt az éles Supabase-projekten külön jóváhagyás nélkül.
- Ne dobjuk el a #548 szinkronvédelmi logikáját a PWA-k különválasztásakor.
- Ne kapcsoljuk át az éles PWA-t olyan állapotra, ahol az egyik új alkalmazás hiányzik vagy csak üres placeholder.
