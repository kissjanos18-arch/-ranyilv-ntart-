# MYSHIFT SAJÁT – felhőszinkron és adattárolási migráció életciklus-audit

Állapot: 30.1.102 – audit és integrációs döntési alap  
Célág: `architecture/three-app-separation-plan`  
Hatókör: kizárólag a SAJÁT PWA helyi adattárolása, IndexedDB-migrációs előkészítése és személyes felhőszinkronja.

## Vezetői megállapítás

A migrációs segédmodulok jelenleg **nincsenek bekötve a SAJÁT PWA indulási folyamatába**, ami jelenleg biztonságos: a `storage-migration.js` nem fut automatikusan, a `migration-coordinator.js` csak tiszta policy-ellenőrző. A felhőszinkron viszont már működő, közvetlenül az `index.html`-be ágyazott életciklus. Emiatt a következő lépés nem lehet az automatikus kulcsátnevezés vagy adatmásolás. Előbb a szinkron minden belépési pontját közös, fail-closed életciklus-kapu mögé kell helyezni.

## A jelenlegi tényleges felépítés

### Betöltés és indulás

Az `apps/sajat/index.html` sorrendje:
1. Supabase JS CDN
2. `../shared/runtime.js`
3. `cloud-sync-engine.js`
4. az inline alkalmazáskód

A `storage-migration.js`, `indexeddb-migration.js` és `migration-coordinator.js` nem szerepelnek a SAJÁT HTML scriptlistájában. Az alkalmazás induláskor a `loadSettings()`, `loadWork()`, `renderAll()` után meghívja az `initializeMyshiftCloud()` függvényt. Nincs migrációs readiness ellenőrzés az indulási sorrendben.

### Felhőszinkron rétegek

A `cloud-sync-engine.js` tiszta segédmodul: merge, snapshot-validáció, Supabase lekérdezési/writing wrapper, retry-idők, polling timer és pending műveletek törlése. Nem kezeli önállóan a teljes szinkron-életciklust.

A tényleges életciklus az `index.html` inline kódjában található:
- `initializeMyshiftCloud()`: runtime session inicializálás és auth feliratkozás;
- `myshiftCloudSyncNow()`: első felhőolvasás és összehangolás;
- `myshiftCloudUpload()`: távoli adat olvasása, merge, írás és baseline frissítés;
- `myshiftCloudUploadWithRetry()`: újrapróbálkozás és mentési állapot lezárása;
- `myshiftCloudCheckRemote()`: polling/fókusz/visibility alapú távoli ellenőrzés;
- `myshiftCloudStartPolling()`: 20 másodperces polling;
- `myshiftCloudSchedule()`: helyi változás után késleltetett feltöltés;
- `myshiftCloudResolve()`: felhasználói konfliktusfeloldás;
- `myshiftCloudApply()`: felhőadatok alkalmazása a memóriába és a régi localStorage kulcsokra;
- auth események, kijelentkezés és fiókváltás kezelése.

A `myshiftCloudSavePending`, `myshiftCloudUploading`, `myshiftCloudChecking`, `myshiftCloudTimer`, `myshiftCloudPollTimer` és `myshiftCloudRetryGeneration` jelenlegi működési jelzők. Ezek nem alkotnak teljes, migrációhoz használható quiescence-bizonyítékot: nincs egységes pending-write/retry/pull számláló, és az aszinkron műveletek egy része a saját függvényén belül indul.

### Régi kulcsok és közvetlen írások

A felhőszinkron jelenleg a régi kulcsokat használja:
- `works`, `drives`, `projects`, `settings`
- `myshift_garage_vehicles_v1`
- `myshift_local_owner_v1`
- `myshift_cloud_baseline_v1`
- a fiókváltási archívum `myshift_local_archive_v1:` prefixe.

A `myshiftCloudApply()` közvetlenül a régi munkaidő-, vezetési-, projekt-, beállítás- és GARAGE-kulcsokra ír. A baseline mentése a régi `myshift_cloud_baseline_v1` kulcsot írja. Az owner jelölő több útvonalon közvetlenül a régi `myshift_local_owner_v1` kulcsra íródik.

A `myshiftCloudArchiveAndSwitch()` külön archívumba menti a pillanatképet, majd több régi kulcsot eltávolít. Ez meglévő fiókváltási funkció, nem migrációs mechanizmus; nem szabad összekeverni a biztonságos névtér-migrációval vagy újrahasználni ellenőrzés nélkül.

## Kritikus integrációs következmények

1. **A migrációs kulcsátállás után a szinkron visszaírhat a régi kulcsokra.** Ha csak a localStorage-adatokat másoljuk át, majd a régi kód változatlanul fut, a következő felhőbetöltés vagy mentés újra létrehozhatja a régi kulcsokat.
2. **A felhőszinkron első betöltése már migráció előtt elindul.** Az induló `initializeMyshiftCloud()` hívás előtt kell majd eldönteni, hogy régi vagy új tárhely-névtér az aktív; az átmeneti állapotban a szinkront blokkolni kell.
3. **A timer törlése önmagában nem elég.** Egy már elindított fetch, retry-várakozás, remote apply vagy auth callback később még írhat. A migrációs quiescence csak új műveletek tiltása, aktív műveletek számlálása és minden generációhoz kötött késői eredmény elutasítása után állítható.
4. **A jelenlegi coordinator bemenetei bizonyítékot várnak, nem állítanak elő bizonyítékot.** A `cloudSync.status === "quiesced"` és a nulla pending számlálók most még nem állíthatók elő hitelesen a jelenlegi inline változókból. Nem szabad ezeket egyszerűen konstans értékekkel kitölteni.
5. **Tulajdonos és baseline együtt kezelendő.** A `myshift_local_owner_v1` és `myshift_cloud_baseline_v1` külön névtérbe helyezése nélkül az új kulcsokra másolt személyes adatok nem alkotnak teljes, fiókhoz kötött migrációs állapotot.
6. **A helyi adatok és a felhőadatok külön életciklusok.** A felhőben lévő rekordot nem kell és nem szabad csak a böngészős localStorage átállítása miatt módosítani. A migráció célja a helyi tároló névterének elkülönítése, nem a felhőrekord átírása.

## Javasolt integrációs sorrend

### A. Egyetlen életciklus-állapotgép

Új, külön tesztelt SAJÁT lifecycle modulban explicit állapotok:
- `legacy-active`: a régi kulcsok aktívak, szinkron a jelenlegi módon működhet;
- `migration-review`: előellenőrzés folyik, új sync művelet nem indítható;
- `quiescing`: új műveletek tiltva, már futó műveletek befejezésére vagy megszakítására várunk;
- `quiesced`: minden művelet leállt, nincs függő mentés/újrapróbálkozás/lehúzás;
- `copying`: csak explicit jóváhagyott másolási lépés;
- `verification-required`: megszakítás vagy bizonytalan eredmény, sync blokkolva;
- `new-namespace-active`: csak friss, teljes ellenőrzés és owner/baseline átvezetés után használható;
- `recovery-required`: kézi helyreállítás, automatikus folytatás nélkül.

Ismeretlen, hibás vagy hiányzó állapot esetén a kapu zárva maradjon; a legacy működés csak explicit, érvényes `legacy-active` állapotból engedélyezett.

### B. A szinkron minden belépési pontjának védelme

A későbbi kódmódosításnak közös kaput kell használnia legalább az alábbi helyeken:
- induló sync;
- kézi sync és belépés utáni sync;
- időzített mentés és retry;
- remote polling, fókusz- és visibility esemény;
- remote apply és konfliktusfeloldás;
- auth callback utáni aszinkron folytatás.

A kapu ellenőrzése minden await után is szükséges, generáció- és felhasználóazonosság-ellenőrzéssel. A már futó műveletek számlálása `try/finally` alapon történjen; egyetlen kivétel sem hagyhatja bent a számlálót.

### C. Quiescence és migráció

Csak akkor állítható elő a coordinator által elfogadott `cloudSync` bizonyíték, ha:
- új műveletek tiltva vannak;
- az aktív olvasás/írás/lehúzás számlálók nullák;
- nincs save timer, retry timer vagy poll timer;
- nincs függő mentés, retry vagy remote apply;
- a session user és a helyi owner egyezik;
- a retry-generation stabil, a műveleti tokenek érvénytelenítve;
- a baseline revíziója rögzített és megőrzött.

Ezután jöhet a friss localStorage- és IndexedDB-előellenőrzés, majd az explicit, nem destruktív másolás és céloldali visszaellenőrzés. A régi kulcsok csak későbbi, külön jóváhagyott takarítási egységben vizsgálhatók; ebben a migrációs fázisban nem törölhetők.

## Érintetlenül hagyott elemek ebben az egységben

- Nem változott a SAJÁT PWA futó kódja és indulási sorrendje.
- Nem töltöttük be a migrációs segédmodulokat.
- Nem indítottunk localStorage- vagy IndexedDB-másolást.
- Nem állítottuk le és nem módosítottuk a felhőszinkront.
- Nem töröltünk és nem írtunk át személyes vagy felhőadatot.
- A közös Auth runtime és a Supabase séma/adatbázis változatlan.

## Következő fejlesztési egység

A lifecycle állapotgép tiszta moduljának és célzott tesztjeinek elkészítése, majd a szinkron belépési pontjainak fokozatos, kompatibilis bekötése. A migrációs írási művelet továbbra sem aktiválható addig, amíg az új guard minden sync útvonalon működik, és a quiescence valódi futásidejű bizonyítékokból áll elő.


## 2026-12-10 – SAJÁT owner-data readiness gate and activation correction

A latest code review found that the copy executor could reach the namespace activation step after verifying the two IndexedDB targets, even though the complete set of live SAJÁT data paths had not been independently proven ready. IndexedDB copy success alone is not proof that the app's local snapshot, cloud baseline, GPS session, reminders, milestones, automatic backups and JOB FILE readers/writers all use the same owner-bound namespace.

The cutover now has an additional fail-closed gate, `MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(ownerId)`. It checks the current authenticated runtime owner, the revision-bound owner storage route, and the live storage adapters for:
- works, drives, projects, settings and GARAGE snapshot persistence;
- owner-scoped cloud baseline and owner marker;
- owner-scoped automatic backup and JOB FILE database routes;
- GPS active-session state, reminders and work-hour milestones;
- authenticated capture of legacy personal archive entries.

The migration executor requires all 13 path identifiers and an exact owner match before entering the copy phase. If any path is missing or cannot be verified, it aborts quiescence and resumes the legacy sync only when the old owner marker still matches. The UI distinguishes this pre-copy block from an interrupted copy that genuinely requires recovery.

The gate is a runtime readiness assertion backed by integration tests; it does not itself migrate data or prove real-device behavior. The copy plan still independently rejects missing, stale, conflicting or already-existing target databases. In particular, an existing owner-scoped automatic-backup target must not be overwritten: merging legacy backup records into a populated owner target remains a separate conflict-safe migration requirement and is not silently treated as complete.

Latest verification on commit `5994f220fcea3cd5d3c9be8396a2d35722b9a280`:
- SAJÁT storage migration suite: 343 passed, 0 failed.
- Three-PWA syntax checks: pending at the time this note was written.

No legacy IndexedDB database was deleted, no real user browser data was migrated, and no production Supabase data was changed.


## 2026-12-10 – existing automatic-backup target schema audit

The populated owner-scoped automatic-backup target was traced to the live SAJÁT writer:

- Database name: `myshift_sajat_auto_backups_v1:<encoded-owner-id>`.
- Database version requested by the app: `1`.
- Object store: `snapshots`, key path `id`, no secondary indexes are declared by the writer.
- Each live record contains `id`, `ownerId`, `createdAt` and `data`. The writer uses `add()` for new snapshots and prunes old rows only after reading the same owner's records.
- The explicit legacy ownership-claim path first persists and verifies a raw archive, then annotates legacy backup rows with `ownerId` inside a read/write transaction. It rejects rows already tagged to another owner and verifies the owner-bound state before continuing.

The copy engine's current target contract is intentionally different: a newly-created version-1 target has both the data store and `__myshift_migration_meta`; its copy metadata is written atomically with the copied records. The engine rejects any existing target database before it begins copying. It is not safe to treat the live backup DB as an empty target or to open it at version 2 merely to add the metadata store: that would change the schema used by the running backup reader/writer and would require a separately reviewed compatibility rollout.

A conflict-safe merge is therefore not implemented in this audit step. The required design remains:
1. Read-only inspection of both databases, exact schema/version validation, and owner validation for every legacy and target row.
2. Compare records by `id`; byte/content-equivalent duplicates are no-ops, while same-ID/different-content rows are hard conflicts.
3. Add only missing rows with `add()` in one target-store read/write transaction; never use `put()` and never delete target rows. Abort the transaction on any owner mismatch, collision, stale session, or incomplete comparison.
4. Persist a separate durable merge journal/recovery marker without forcing an unreviewed target DB schema upgrade; verify the committed target set and retain the original legacy DB/archive.
5. Update the backup reader/writer only if a versioned schema change is ultimately unavoidable, with explicit backward compatibility tests.

The present executor still blocks this existing target before any copy begins. This is a deliberate data-preservation stop, not a completed migration. The JOB FILE target requires its own independent schema and owner-data audit; it must not be inferred from the backup DB result.

No target database was opened for writing, upgraded, overwritten or merged in this review. No browser data or production Supabase data was changed. The current PR head `5c20994efbca42f1f43aa3167528ebc85cecfae1` had no PR workflow runs or combined status checks reported at review time; the previously observed 343/343 suite and syntax success belong to code commit `5994f220fcea3cd5d3c9be8396a2d35722b9a280`, not this newer head.


## 2026-12-10 – existing JOB FILE target schema and ownership audit

The live SAJÁT JOB FILE IndexedDB route was traced through `myshiftJobFileOpen()` and its readers/writers:

- Legacy database: `myshift_job_file_v1`.
- Owner-scoped database: `myshift_sajat_job_file_v1:<encodeURIComponent(ownerId)>`.
- Both are opened at IndexedDB version 1 with a single `files` object store, key path `id`, and no declared secondary indexes.
- The current record shape written by the app is `id`, `projectName`, `name`, `type`, `size`, `folder`, `createdAt`, and `blob`. The app's file records do not carry an `ownerId` field.
- The legacy ownership claim first persists and verifies a raw archive of both legacy databases, then checks the backup rows and marks the legacy JOB FILE database with `myshift_job_file_legacy_owner_v1=<ownerId>`. The marker is the ownership assertion for legacy JOB FILE records; unlike backup snapshots, the file rows themselves cannot independently prove their owner.
- After cutover, the app recognizes `owner-scoped-v1:<ownerId>` and refuses to create an absent target DB. It requires the already-existing owner-scoped DB to be present before opening it. This prevents silently switching a missing migrated file store to an empty DB.

The copy engine's new-target format is not the same as the live JOB FILE format: it creates a version-1 database with both `files` and `__myshift_migration_meta`, then copies records and migration metadata in one transaction. A populated owner-scoped JOB FILE DB containing only `files` must not be overwritten, dropped, or upgraded without a separately designed compatibility path. The current executor rejects any existing target before creating either target, and the read-only inventory reports existing targets as `target-exists-review-required`.

A focused regression test was added to `apps/sajat/indexeddb-migration.test.js`: when both owner-scoped backup and JOB FILE targets already exist, inventory must classify both as review-required, report read-only, and never call `open()`. This tests the safety gate; it does not perform a merge.

JOB FILE merge remains blocked until the implementation can prove the legacy owner marker and archive identity, validate every record and Blob payload, compare by `id`, treat identical duplicates as no-ops, reject same-ID/different-content conflicts, and add only missing records using `add()` in a single transaction. Because JOB FILE rows lack owner IDs, no merge may proceed from the database name alone. The target's metadata-journal strategy must also avoid an unreviewed version upgrade or keep the current reader/writer fully compatible.

No JOB FILE target was opened for writing, upgraded, merged, or deleted in this audit. No source attachment or production cloud record was modified. The new owner-scoped target regression test has not yet been executed on the latest commit; CI must report its result before claiming it passed.


## 2026-12-10 – conflict-safe existing-target merge protocol and executor

A dedicated existing-target merge path has now been added to `apps/sajat/indexeddb-migration.js`. It is separate from the fresh-target copy engine and does not change either live v1 target schema.

### Preflight contract

`buildExistingTargetMergePlan(input)` is read-only. It requires:
- a stable, fail-closed, quiesced owner session and unchanged generation;
- a persisted, verified owner archive with matching owner and archive IDs;
- the explicit JOB FILE legacy owner marker matching the active owner;
- exact version-1 schemas for both source and owner-scoped target databases: one expected store, `keyPath: id`, no auto-increment and no secondary indexes;
- valid unique record IDs; backup source and target rows must all carry the active `ownerId`;
- complete source-to-target content comparison, including Blob MIME type and bytes.

A same-ID/same-content row is a no-op. A same-ID/different-content row, incomplete comparison, unknown schema, owner mismatch, or unverified archive blocks the entire preflight before any target write. The plan exposes only missing source records as additions.

### Execution contract

`executeExistingTargetMerge(factory, input)` implements a resumable add-only protocol:
1. Revalidates the persisted archive journal and archive contents against the current legacy source rows.
2. Inspects both existing targets without upgrading them and runs the full two-database preflight before writing either target.
3. Rechecks the quiesced owner-session generation and rereads the legacy sources immediately before the first write.
4. Persists progress in a separate version-1 database, `myshift_sajat_existing_target_merge_journal_v1`, rather than adding a metadata store to either live target.
5. Applies missing rows to each existing target in its own `readwrite` transaction using `add()` only. It never uses `put()` on target records. A duplicate-key race aborts that database transaction rather than overwriting.
6. Verifies that every source record is present and content-identical in each target, while allowing pre-existing target-only rows to remain.
7. Records `verified` only after both target checks and the final owner-session check succeed.

IndexedDB cannot provide one atomic transaction spanning two separate databases. Therefore the two target commits are a recoverable saga, not a cross-database atomic commit. The separate journal records progress; if the process stops after the backup target commits but before JOB FILE commits, rerunning the same owner/archive operation is idempotent: the already-added rows compare as identical and only still-missing rows are added. Legacy sources and all pre-existing target records are retained. The executor does not delete or roll back already committed target additions; recovery is by safe revalidation and continuation.

A previously verified merge journal is not blindly trusted: the live archive, sources and targets are rechecked. If source rows are missing from a previously verified target, the executor stops for review rather than silently changing a completed migration.

### Current implementation boundary

The planner and executor are implemented and exported from the migration module. They are not yet wired to an automatic startup action or user-facing migration button. No live browser IndexedDB merge has been invoked. The new unit tests cover planner decisions (add-only, identical duplicates, ID conflicts, owner mismatch, quiescence/archive gates) and executor fail-closed entry gates; the complete executor transaction/recovery path still requires a deterministic IndexedDB integration test before enabling it in the app.

No live backup or JOB FILE database was opened for writing by this development work. No user browser data, production Supabase data, or `main` branch was modified.


### 2026-12-10 – deterministic existing-target executor integration tests

Added `apps/sajat/indexeddb-existing-target-merge.integration.test.js` and wired it into the dedicated storage-migration GitHub Actions workflow.

The integration fixture provides two populated v1 legacy databases and two already-existing owner-scoped v1 targets. It exercises the exported `executeExistingTargetMerge()` path end to end against a deterministic IndexedDB test double:

- archive creation, persistence, journal verification and owner binding;
- add-only writes to both existing targets, while preserving all source and pre-existing target rows;
- JOB FILE Blob byte/type preservation after the target transaction;
- completed-journal idempotency (a second run performs no target additions);
- an injected JOB FILE transaction interruption after the backup target has committed;
- durable `recovery-required` journal state and safe retry, which adds only the missing JOB FILE row.

GitHub Actions run 936 (commit `283c8027be3d12ee981e55f35c7b4eb52c928f57`) completed successfully: **353 passed, 0 failed** across the storage-migration and boundary suite, including both new integration tests.

This closes the deterministic executor transaction/retry test gap; it does not replace a real-browser IndexedDB run. The merge executor remains unwired to startup and the user-facing migration panel, and has not been run against personal browser data. Safari/Chrome browser validation, real owner/session cutover, cross-device cloud-sync validation, and final acceptance remain outstanding. No production data was changed.


### 2026-12-10 – existing-target merge conflict and source-drift regression coverage

Extended `apps/sajat/indexeddb-existing-target-merge.integration.test.js` with two additional executor-level negative-path tests:

- A pre-existing target row with the same ID but different backup content must block the merge before either target database receives a write; the conflicting target row and the other target remain unchanged.
- A legacy JOB FILE Blob changed after the verified archive was persisted must fail the live-source-versus-archive check before either target receives a write.

These cases specifically exercise the rule that same-ID conflicts are never resolved by overwrite and that the archive is not treated as a substitute for rechecking the live source. CI is triggered by commit `925faee44aa59ae99fbc3cb74b615171f6cc17f1`; its result must be checked before counting these tests as passed. Browser-native IndexedDB validation and application wiring remain outstanding.


The two new negative-path integration tests initially exposed a defect in the test assertions: the fake IndexedDB audit records some journal operations without a database-name field, and the assertion assumed every log entry had one. The assertions were corrected to treat an absent audit label safely; no migration implementation change was needed for that test-harness issue.

The corrected commit `952c66985881a382e19941ceb42bc7515b41d583` passed the storage-migration workflow: **355 passed, 0 failed** (run 940). The three-PWA syntax workflow also completed its JavaScript and inline-HTML checks successfully (run 799). The new negative-path cases now pass: same-ID/different-content target conflicts and post-archive legacy JOB FILE Blob drift both block before writes to either owner target.

This is still automated test evidence only. No browser profile, personal live IndexedDB, or production cloud data was used.


### 2026-12-10 – application cutover now selects the correct IndexedDB execution path

The SAJÁT migration preparation/execution flow in `apps/sajat/index.html` now distinguishes the real owner-scoped target inventory before selecting an executor:

- If neither owner-scoped target database exists, it keeps the original create-new-target copy engine path.
- If both owner-scoped target databases exist, it reads both legacy sources and both owner targets, validates their schemas/record inventories, and builds a read-only add-only merge plan. Explicit execution then calls `executeExistingTargetMerge()`, which rechecks the persisted archive, live source equality, owner/session quiescence, journal state, and target transactions before returning verified.
- If only one of the two owner-scoped targets exists, preparation stops before any target write and requests manual recovery. It does not attempt to create the missing peer database or overwrite the existing target.

Added `apps/sajat/indexeddb-app-cutover-routing.test.js` to assert the three-way routing and fail-closed partial-target behavior; the storage-migration workflow now runs it.

The first syntax workflow for the integration commit completed both standalone JavaScript and inline HTML JavaScript checks successfully. The latest storage-migration workflow has completed its Node test command successfully; its later Playwright/Chromium installation step is still running, so the complete workflow is not yet marked green. The native browser merge executor tests already passed on the preceding code revision, but must be rerun against this application-routing change.

This is an application integration step, not authorization to migrate a user's live data automatically. The user must still initiate the explicit migration actions; legacy databases remain retained.
