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

## Megszakítás és helyreállítás

A motor minden adatbázis előtt, a célírás után, az ellenőrzés után és a teljes folyamat végén újra ellenőrzi a munkamenet-generációt és a quiesced állapotot.

Ha bármelyik lépés hibázik, a motor bezárja a megnyitott kapcsolatokat, jelentést ad a már létrehozott célokról, és kézi helyreállítási vizsgálatot kér. Nem törli automatikusan a céladatbázist, mert egy párhuzamos vagy részleges művelet tulajdonosi állapotának bizonyítása nélkül a törlés veszélyes lenne. A régi forrásadatbázisokat soha nem módosítja és nem törli.

Ez a viselkedés tudatosan fail-closed. A két külön adatbázis nem vonható egyetlen IndexedDB tranzakcióba, ezért a részleges állapotot külön kell felismerni és csak friss forrás-/célleltár után lehet folytatni.

## Teszt és CI

Az `apps/sajat/indexeddb-copy-engine.test.js` jelenleg az import mellékhatás-mentességét, a hiányzó függőségeket, a nem ellenőrzött terv elutasítását, a nem quiesced / másik tulajdonosú session blokkolását, valamint az idegen tulajdonos archívumának restore előtti elutasítását teszteli.

A storage migration workflow kiegészült a motor és tesztfájl útvonalaival, és a tesztfájl bekerült a Node tesztfuttatásba. A GitHub Actions eredménye a commit ellenőrzésekor még nem volt elérhető; sikeres CI-t ezért nem állítunk.

## Ami továbbra sem aktiválható

- Az új motor nincs betöltve az alkalmazásba.
- A SAJÁT üzleti adatútvonalai továbbra is legacy kulcsokat és adatbázisokat használnak.
- A fiókváltás fail-closed tiltása változatlan.
- A régi IndexedDB adatbázisok törlése nincs implementálva.
- Az offline cache/fiókváltás végleges átvezetése és a teljes regressziós teszt hátravan.
- Azonos origin alatt ez továbbra sem jelent origin-szintű biztonsági határt.

A változtatás kizárólag a PR fejlesztési ágát érinti. A `main`, az éles Supabase és a felhasználói legacy adatok változatlanok.
