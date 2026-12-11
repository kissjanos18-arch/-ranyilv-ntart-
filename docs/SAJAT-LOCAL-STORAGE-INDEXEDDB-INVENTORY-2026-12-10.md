# MYSHIFT SAJÁT local storage and IndexedDB inventory – 2026-12-10

Read-only kódfelülvizsgálat a `architecture/three-app-separation-plan` ágon. Nem történt alkalmazáskód-, adat- vagy éles konfigurációmódosítás.

## Újonnan azonosított hiány

A `apps/sajat/personal-bootstrap.js` induláskor beírja ezt a kulcsot:

`myshift_sajat_last_workspace_v1`

A kulcs nem szerepel a `apps/sajat/storage-migration.js` `PERSONAL_KEY_MAPPING` leképezésében. Ez azt jelenti, hogy az új névtérben keletkező bootstrap állapot és a migrációs kulcsleltár jelenleg nincs teljes összhangban.

## localStorage kulcsok és útvonalak

A SAJÁT `index.html` közvetlenül használja a következő adatkulcsokat:

- fő adatok: `works`, `drives`, `projects`, `settings`
- kompatibilitási kulcsok: `mp_works`, `mp_settings`
- GARAGE: `myshift_garage_vehicles_v1`
- GPS útvonal: `myshift_drive_active_v1`
- munkaóra mérföldkövek: `mp_unlocked_workhour_milestones`
- emlékeztető dátum: `mp_last_reminder_date`
- felhő tulajdonos és baseline: `myshift_local_owner_v1`, `myshift_cloud_baseline_v1`
- dinamikus, felhasználóhoz kötött archívum: `myshift_local_archive_v1:<userId>:<timestamp>`
- bootstrap workspace: `myshift_sajat_last_workspace_v1`

A `mp_timer` csak régi eltávolítási/cleanup útvonalban maradt fenn; nem javasolt aktív migrációs adatként visszahozni.

A közvetlen írási/olvasási útvonalak közé tartozik:
- kezdeti betöltés és persist;
- felhőből történő adatalkalmazás;
- fiókváltás előtti tulajdonosi archívum és helyi állapot eltávolítása;
- backup import és rollback;
- GPS session mentése és helyreállítása;
- mérföldkő- és emlékeztetőállapot.

A segédmodul jelenleg nem aktív belépési útvonal: a `storage-migration.js` nincs betöltve a `index.html`-be. A helper explicit, ütközésvizsgáló, nem destruktív másolást és archívum-prefix leltárt támogat, de nem kezeli automatikusan a dinamikus owner-archívumok tartalmának szemantikai tulajdonosi validálását.

## IndexedDB

Az alkalmazás két régi, közös nevű adatbázist használ:

| Funkció | Jelenlegi DB | Tervezett cél DB | Store |
|---|---|---|---|
| Automatikus mentések | `myshift_auto_backups_v1` | `myshift_sajat_auto_backups_v1` | `snapshots` |
| Helyi JOB FILE | `myshift_job_file_v1` | `myshift_sajat_job_file_v1` | `files` |

Mindkettő 1-es verzióval nyílik; a store-ok `id` keyPathot használnak. A JOB FILE rekord `blob` mezőben fájltartalmat tartalmaz. Az automatikus mentés 10 rekordot tart meg.

Az owner archive és a journal DB külön névterű tárolókat hoz létre, de ez nem jelenti a tényleges backup/JOB FILE rekordok céladatbázisba történő migrálását. A tényleges másolás és a teljes restore/rollback továbbra sincs implementálva.

## Biztonságos következtetés

A régi kulcsok és IndexedDB adatbázisok több, egymással összefüggő kódútvonalon szerepelnek. Ezért a puszta kulcsmásolás nem elég. Az átállásnak egyszerre kell kezelnie a bootstrappet, persistet, felhőszinkront, backup importot, GPS sessiont, JOB FILE Blobokat és a fiókváltást.

**Nem szabad még:**
- a helper migrációt automatikusan lefuttatni;
- a legacy kulcsokat vagy adatbázisokat törölni;
- a fail-closed fiókváltási védelmet kikapcsolni;
- a cél adatbázisokat éles használatba állítani restore/rollback és readback teszt nélkül.

## Következő munka

1. A mapping és bootstrap kulcsok teljességének javítási terve.
2. Egységes owner-scoped storage adapter tervezése, amely a cloud sync és backup útvonalakkal is kompatibilis.
3. Idempotens, megszakítás után folytatható localStorage + IndexedDB copy plan.
4. Rekord- és Blob-szintű cél readback, tulajdonosi ellenőrzés és rollback.
5. Különböző felhasználókkal végzett negatív tesztek, majd végső teljes regressziós kör.

## Kizárás

A felhasználó kérésére a kiszivárgott jelszavak elleni Auth-védelem nincs a vizsgálat részei között; nem ellenőriztem és nem módosítottam.
