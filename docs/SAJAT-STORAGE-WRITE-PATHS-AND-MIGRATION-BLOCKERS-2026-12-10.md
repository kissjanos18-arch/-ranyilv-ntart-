# SAJÁT MYSHIFT – közvetlen tárhelyírási útvonalak és migrációs blokkolók

Dátum: 2026-12-10  
Ág: `architecture/three-app-separation-plan`  
Vizsgálat: statikus kódfelülvizsgálat, éles adatmódosítás nélkül.

## CI eredmény

A `b46e1315d51c786fc55f6d650e1c85d85edd0443` commiton mindhárom releváns workflow sikeres:
- SAJÁT storage migration tests
- inline JavaScript syntax check
- three PWA syntax checks

A storage tesztcsomag 218 tesztből 218-at teljesített a javított commiton. Az előző futásban az új teszt egyik állítása hibás volt: a teszt a JSON-szövegben kereste a "personal" szót, miközben ez a szó a státuszértékben jogszerűen megjelenik. A javítás közvetlenül a visszaadott natív kulcs értékének hiányát ellenőrzi.

## A cloud sync továbbra is legacy kulcsokra ír

A `apps/sajat/index.html` aktuális kódjában:
- `myshiftCloudApply()` közvetlenül a `works`, `drives`, `projects`, `settings` és `myshift_garage_vehicles_v1` kulcsokra ír.
- `myshiftCloudSetBaseline()` és `myshiftCloudLoadBaseline()` a `myshift_cloud_baseline_v1` kulcsot használja.
- A tulajdonos-ellenőrzés, sync bootstrap, upload és remote-apply a `myshift_local_owner_v1` kulcsot használja.
- A sikeres sync több útvonalon közvetlenül menti a tulajdonosi kulcsot és baseline-t.

Ezeket nem lehet biztonságosan csak a localStorage mapping aktiválásával megoldani: az aktív cloud kód ezután is a legacy kulcsokból olvasna/írna.

## Fiókváltás és archívum

A fiókváltás a legacy kulcsokból készít snapshotot, readback ellenőrzést végez, majd törli a forrásokat. A listában szerepel a fő adat, GARAGE, GPS, legacy kompatibilitás, emlékeztető, milestone, cloud baseline és owner kulcs. A `mp_timer` csak eltávolítási maradvány; a felhasználói elvárásnak megfelelően nem kerül át a célkulcsok közé, és nem szabad UI-funkcióként visszaállítani.

A dinamikus archívum kulcs formája:
`myshift_local_archive_v1:<userId>:<timestamp>`

A segédmodul külön prefix-leltárt készít, de az éles archívum-írás és a fiókváltás jelenleg még a legacy prefixet használja. Az átállásnál a prefixet és a teljes archiválási payloadot együtt kell owner-bound módon kezelni.

## GPS és egyéb kisebb állapotok

- GPS aktív session: `myshift_drive_active_v1`, közvetlen írás/olvasás/törlés.
- Munkaóra mérföldkövek: `mp_unlocked_workhour_milestones`.
- Emlékeztető dátum: `mp_last_reminder_date`.
- A `myshift_sajat_last_workspace_v1` natív személyes kulcs; a readiness riport mostantól külön jelzi, de nem migrálja.

## Bevezetési döntés

A migrációs helper továbbra sem kerül betöltésre vagy automatikus futtatásra. A következő kódolási egység előtt szükséges egy adapter API, amely:
1. az alkalmazás indulásakor ellenőrzi a hitelesített tulajdonost és a migráció állapotát;
2. a fő adatok, cloud baseline, owner ID, GPS, emlékeztető és milestone kulcsok egyetlen owner-scoped névtérből olvasását/írását biztosítja;
3. a cloud sync és backup restore is ezt az adaptert használja;
4. a fiókváltás ugyanazt az adaptert használja archiválásra és csak sikeres readback után enged törlést;
5. a legacy adatot csak konfliktusmentes, idempotens copy + readback + rollback után tekinti migráltnak.

Az adapter bevezetése előtt az éles kód átírása túl kockázatos, mert több párhuzamos író és olvasó működik. A fail-closed account switch és az IndexedDB archive guard változatlanul szükséges.

## Biztonsági határ

Ez a dokumentum kizárólag kódleltár. Nem futtat migrációt, nem töröl böngészőtárhelyet, nem módosít Supabase-t, és nem változtatja meg a `main` ágat.

## Owner-scoped adapter – első biztonságos alapréteg

A `apps/sajat/owner-storage.js` és a hozzá tartozó teszt bevezetésre került. Az adapter:
- tulajdonosonként elkülönített `myshift_sajat_owner_v1:<encoded-owner>:` névteret használ;
- csak szigorúan validált logikai kulcsot fogad el;
- nem olvas legacy vagy globális kulcsból visszaesésként;
- csak explicit owner ID-val hozható létre, és az adapter példány tulajdonosa nem változtatható;
- biztosít kulcsleltárt és visszaellenőrzött kötegelt mentést;
- írási hiba esetén csak a saját, változatlanul visszaolvasható célértékeket állítja vissza;
- importáláskor nem olvas és nem ír tárhelyet.

A modult a SAJÁT PWA betölti, de jelenleg **nem ez szolgálja ki az alkalmazás üzleti adatútvonalait**. Ez szándékos: a régi adatbetöltés, cloud sync, backup, GPS és fiókváltás még közvetlen localStorage-hívásokat tartalmaz. Az adapter bekötése csak az owner-hitelesítés, legacy-adatátvételi szabályok és minden érintett olvasó/író közös átvezetése után történhet. Ez a commit tehát az elkülönítés alaprétege, nem a migráció befejezése.

A tesztfájl: `apps/sajat/owner-storage.test.js`. A teljes regressziós teszt továbbra is a fejlesztési sorozat végére marad.


## Hitelesített munkamenethez kötött adapter – elkészült alapréteg

A `apps/sajat/owner-storage-session.js` a közös Auth runtime feliratkozójához kapcsolja az owner-scoped adaptert. A modul:
- csak a runtime által publikált, inicializált munkamenet `user.id` értékéből képez tulajdonosi névteret;
- bejelentkezés előtt nem ad tárhelyadaptert;
- kijelentkezéskor és fiókváltáskor azonnal lecseréli vagy megszünteti az aktív kötést;
- elutasítja a régebbi Auth-revízióból érkező állapotot;
- ha a böngészőtárhely nem elérhető, a korábbi tulajdonosi kötést is törli, nem tartja meg véletlenül;
- nem indít migrációt, nem olvas legacy kulcsot, és nem ír automatikusan üzleti adatot.

A SAJÁT `index.html` a shared runtime és az alap adapter után tölti be. A Service Worker cache verziója `v44`, és az új modult előre gyorsítótárazza. A shell-boundary teszt ellenőrzi a betöltési sorrendet és a cache-listát.

A két új modul tesztjei ellenőrzik a tulajdonosváltást, kijelentkezést, régi Auth-revízió elutasítását, storage-hozzáférési hibát, valamint a két tulajdonos adatterének elkülönítését. A tárolási migrációs workflow már futtatja ezeket a teszteket; a három PWA szintaxis workflow-ba is bekerült az explicit ellenőrzésük.

**Biztonsági korlát:** ez kliensoldali névtér-elkülönítés, nem szerveroldali jogosultsági határ. Nem helyettesíti a Supabase RLS-t, és nem teszi biztonságossá az azonos origin alatti tetszőleges rosszindulatú JavaScriptet. Az üzleti adatútvonalak még nem használják az új adaptert.

## Még nem aktiválható

A fő adatbetöltés, persist, cloud remote apply/upload, backup import/restore, GPS és account-switch archiválás továbbra is legacy kulcsokat használ. A legacy adatok ownerhez rendelése csak a `myshift_local_owner_v1` és az aktuális hitelesített user ID egyezésének bizonyítása után történhet. A migráció csak teljes forrásleltár, konfliktusellenőrzés, idempotens copy, readback, rollback és az összes író/olvasó átvezetése után aktiválható.

A fail-closed account-switch és a közös IndexedDB adatbázisokra vonatkozó guard változatlan.


## Explicit owner-scoped legacy capture bridge – prepared, not activated

A new `apps/sajat/owner-storage-bridge.js` provides a deliberately explicit, non-destructive capture operation. The authenticated facade is exposed as `MYSHIFT_SAJAT_OWNER_SESSION.captureLegacySnapshot()`, but the application does not call it automatically.

The capture operation:
- requires an initialized authenticated owner session;
- requires exact equality between the authenticated user ID and the existing `myshift_local_owner_v1` value;
- copies only an explicit allowlist of SAJÁT localStorage keys (work, driving, project, settings, vehicle, active-drive, reminder, baseline and legacy compatibility values);
- copies only archive entries whose embedded owner ID exactly matches the authenticated owner; timestamp-only suffixes become safe owner-namespace keys;
- checks source values before, during and after capture;
- refuses conflicting or partially inconsistent target namespaces rather than overwriting them;
- writes through the adapter's verified batch operation and reads every captured value back;
- leaves every legacy key untouched and explicitly reports `activated:false`.

It does not copy unknown localStorage keys, another owner's archives, or the shared JOB FILE / backup IndexedDB records. Those require separate data-integrity and owner-scoping procedures.

The new bridge is loaded after the owner-storage adapter and before the authenticated session facade. The SAJÁT Service Worker cache is now `v45`. Dedicated tests cover owner mismatch, allowlisting, archive scoping, idempotency, target conflicts, and the session facade's pre-auth and cross-account refusal paths.

**Activation remains intentionally off.** The app's business reads/writes, cloud apply/upload, backup restore, GPS and account-switch logic still use legacy keys. This capture creates a verified owner-scoped copy only; it is not a cutover, does not remove legacy data, and does not make same-origin JavaScript a security boundary.


## Capture rollback hardening and current legacy access map

The explicit capture bridge now distinguishes a completed rollback from an incomplete rollback. If a target value changes concurrently after the copy, rollback does not delete the replacement; it reports the key as a rollback conflict and returns `rolledBack:false`. A successful removal is itself read back and verified. Tests cover both a source changing after the copy and a concurrent target replacement.

The shell-boundary test also enforces that the main SAJÁT HTML does not invoke capture automatically and does not load `storage-migration.js`. The bridge remains a manually callable, authenticated helper only. The Service Worker cache version is `v49`. Batch-write exceptions now preserve the adapter's rollback error details, and a non-success result triggers a guarded rollback of only the newly planned target keys. The authenticated capture facade also catches a browser `localStorage` access exception and fails closed without starting a capture.

The main legacy access paths have now been mapped to these groups:

| Path group | Current legacy operations | Cutover blocker |
|---|---|---|
| Cloud snapshot and baseline | Reads local works/drives/projects/settings and stored-key presence; applies remote snapshots; writes baseline | Must resolve owner before local state is loaded or remotely applied; prevent baseline writes into the legacy namespace |
| Cloud ownership and account switch | Reads/writes local owner ID; claims legacy data; archives local state; removes selected keys on switch | Requires an owner-bound archive, sync quiescence, and a tested restore/rollback path |
| Initial application data | Reads works/drives/vehicles/projects/settings, including legacy `mp_works` and `mp_settings`; writes work collections | App currently initializes these before owner-scoped storage is selected |
| Settings and settings rollback | Writes settings and restores prior key/value snapshots after failed settings operations | Must snapshot and restore through the same owner-bound adapter, not mixed namespaces |
| Milestones and reminders | Dynamic milestone key read/write; reminder date read/write | Dynamic keys need explicit allowlist/normalization and owner mapping |
| GPS drive session | Active GPS session read/write/remove; work lookup | Must bind the session to owner and ensure logout/switch stops and archives active tracking safely |
| Timer legacy cleanup | Removes obsolete `mp_timer` during cleanup | Timer UI/function is not to be reintroduced; keep this cleanup-only behavior isolated |

This inventory is not a cutover. It confirms why changing the global `localStorage` identifier or replacing all direct calls would be unsafe: some paths are pre-auth bootstrap, some are cloud control state, and some perform multi-key rollback or active-session cleanup. The next safe step is to separate owner-independent cloud/session control metadata from owner-bound business data, then migrate each read/write pair with integration tests.


## Owner batch-write rollback correction and startup/cloud path audit

The owner storage adapter now tracks a key immediately after attempting its write, before the readback check. This closes a rollback gap where a successful setItem() followed by a failed readback could leave the just-written key outside the rollback list. Rollback now verifies restoration/deletion and reports a concurrent replacement instead of silently treating it as a successful rollback. Dedicated tests cover readback failure and a concurrent replacement during a failed write.

The SAJÁT Service Worker cache was advanced to v50 so clients do not retain the previous adapter implementation. The shell-boundary test now checks the matching cache version.

The startup and cloud paths were inspected at the current PR head:

- The main business collections (works, drives, projects, settings) are read from legacy/global localStorage during top-level variable initialization, before initializeMyshiftCloud() is called.
- The initial UI then calls loadSettings(), loadWork(), renderAll() and showPage("home"); only after that does it initialize the shared Auth runtime.
- Cloud remote apply writes business collections directly back to the legacy keys.
- Cloud ownership is read/written through myshift_local_owner_v1; cloud baseline is read/written through myshift_cloud_baseline_v1.
- Cloud upload, pull, remote polling, conflict resolution and account ownership checks all continue to use those legacy/global paths.

Therefore, the owner-scoped adapter cannot yet be activated by changing only the cloud functions or by installing a global localStorage proxy. The app has a real pre-auth local-first startup path, while the cloud lifecycle already has session-revision and operation-cancellation guards. A safe cutover must explicitly define the signed-out/offline behavior, bind the authenticated owner before cloud reads/writes, and ensure the first render cannot mix another account's legacy values into the active session. No business read/write path was changed in this audit step.

The current state remains deliberately conservative: no legacy data is deleted, no cloud baseline is rewritten, no live database is changed, and the archive/account-switch fail-closed guard remains in place.


## Read-only owner-bound cloud routing gate – prepared, not activated

A new `apps/sajat/owner-cloud-routing.js` exposes a read-only decision function for the future cloud/data startup cutover. It returns an owner-scoped storage adapter only when all of the following are true at the same time:

- the shared Auth runtime is initialized;
- an authenticated user ID exists;
- the owner-session facade is ready;
- Auth revision and owner-session revision match;
- the owner ID in the facade exactly matches the current Auth user ID;
- the owner-scoped storage adapter is available.

Every blocked result explicitly sets `legacyFallbackAllowed:false`. The helper performs no localStorage access, no migration, no cloud read/write, no legacy fallback, and no data deletion. It is loaded after the authenticated owner-session facade, cached by the SAJÁT Service Worker (v51), and covered by dedicated tests plus shell-boundary assertions.

**Important:** this is a routing gate only. It is not yet connected to `myshiftCloudApply()`, upload, remote polling, baseline handling or the initial business-data reads. The application still follows its legacy pre-auth local-first startup path. Therefore no storage cutover has occurred, and signed-out/offline behavior still needs a deliberate design before the cloud engine can use this gate. The account-switch fail-closed guard and inactive migration helper remain unchanged.

The current PR HEAD has no Actions run or check result reported yet; the newly added tests must not be described as passing until GitHub Actions completes successfully on the exact HEAD commit.


## Owner cloud route invalidation on session changes

The read-only routing result now includes an `isCurrent()` guard. A route is valid only while the shared Auth runtime still has the same authenticated user and revision, the runtime's revision check accepts that revision, and the owner-session facade still exposes the exact same owner ID, revision and adapter instance. A route captured before sign-out, account switch, storage failure or owner-session replacement therefore becomes stale and reports `false`; consumers must check this immediately before and after each asynchronous operation.

Dedicated tests cover Auth revision changes and owner-session replacement. The SAJÁT Service Worker cache was advanced to v52. This remains a prepared safety primitive: cloud sync and initial data loading have not yet been switched to it, and no legacy keys or cloud data have been changed.


## Cloud operation owner-route enforcement – connected, storage cutover still pending

The SAJÁT cloud execution paths now consume the revision-bound owner route:

- `myshiftCloudApply()` requires a current route before mutating in-memory business data or writing the legacy local cache; if a lifecycle context is supplied, it must also still be current.
- `myshiftCloudSyncNowCore()` (remote pull) captures the owner route and includes `route.isCurrent()` in its operation-current predicate.
- `myshiftCloudUploadCore()` (remote write) does the same and rechecks the route around its asynchronous remote read/write operations through the existing current-operation predicate.
- `myshiftCloudCheckRemoteCore()` (polling) also refuses work when the owner route is unavailable or stale.

This binds remote operations to the same Auth revision and owner-session adapter instance, preventing an old lifecycle operation from applying data after a sign-out or account switch. The SAJÁT Service Worker cache is now v53; the shell-boundary test asserts that pull, upload, polling and apply all require the current route.

**Remaining limitation:** these guards do not yet move business data into the owner-scoped namespace. The existing legacy localStorage keys remain the active data source and cloud apply still writes those legacy keys, but only after the owner-route guard passes. Pre-auth startup reads, local writes, baseline persistence, backup/restore and the explicit legacy capture/cutover protocol remain to be redesigned and tested. Therefore this is a cloud-operation safety improvement, not completion of the full three-app storage isolation.


## SAJÁT startup and account-switch memory isolation – owner-gated legacy reads

The SAJÁT app no longer initializes its primary in-memory business datasets by reading the shared legacy keys before Auth initialization. Startup begins with empty `works`, `drives`, `projects`, `garageVehicles` and default settings. The legacy GPS active-session restore was also removed from the pre-auth startup sequence.

A dedicated `myshiftCloudHydrateLegacyForOwner(userId)` now loads legacy data only after the revision-bound owner route is current and the stored local owner ID exactly matches the authenticated user. It reads the allowlisted business keys twice and rejects the load if any value or owner marker changes during the read; malformed data, unavailable storage, or a stale owner route fail closed. The explicit “claim legacy data” action is the only path that can hydrate data with no prior owner marker, and it performs the stable read before writing and verifying the new owner marker.

Initial Auth restoration, explicit sign-in/sign-up and Auth identity-change callbacks hydrate same-owner local data before starting cloud sync. When Auth identity changes, the app first clears the previous user's in-memory work, drive, project, vehicle and settings state and stops any active GPS watch/timer without deleting the persisted GPS session or other local data. This prevents a previous account's values from remaining visible while another account is being resolved.

The Service Worker cache was advanced to v55. Shell-boundary tests now cover pre-auth empty initialization, owner-gated hydration, stable reads, explicit legacy claim and in-memory clearing on identity changes.

**Scope boundary:** this is a startup and in-memory isolation improvement, not yet the final owner-scoped storage cutover. Normal business edits and cloud apply still use the legacy localStorage keys; the owner-scoped adapter/bridge is not yet the active primary store. Offline startup without an authenticated owner intentionally does not expose unverified legacy personal data. The IndexedDB copy/restore path and full end-to-end regression suite remain outstanding. No legacy key, cloud row, live Supabase setting or database was changed by this step.


## SAJÁT local business-write guard – current owner and initial sync required

A shared write predicate now permits local personal-data persistence only while all of these conditions hold: the revision-bound owner route is current, its owner ID matches the active Auth user, the initial cloud synchronization has completed (`myshiftCloudReady === true`), and the legacy local owner marker still exactly matches that owner. A missing/stale route, account switch, unowned local dataset or incomplete initial sync therefore blocks normal local writes.

The guard is applied to the central `persist()` path (work, driving, project and garage changes), settings save, backup restore, work-hour milestone persistence, GPS session creation/update/stop persistence, and reminder-date persistence. GPS tracking cannot start before the owner write guard passes. If a GPS stop occurs after the owner context becomes invalid, the active persisted session is preserved rather than being removed under the wrong account.

The Service Worker cache was advanced to v56. Shell-boundary tests assert that the principal write entry points require the current owner and completed initial sync.

**Remaining limitation:** the active legacy localStorage schema is still the compatibility write target after authorization; the owner-scoped adapter is not yet the primary store. The guard prevents unauthenticated or stale-owner writes but does not itself finish owner-scoped migration. IndexedDB copy/restore, archive lifecycle, baseline ownership and end-to-end account-switch tests remain outstanding. No live Supabase data/configuration was changed.


## Sync baseline is now owner-namespaced

The three-way merge baseline is no longer treated as an unqualified global localStorage value. Saving requires a current owner route and an exact match between the authenticated owner and the legacy local-owner marker. The canonical baseline is written and read back through the owner's namespaced adapter under `cloud_baseline_v1`; only then is the compatibility copy written to the legacy key. Loading first requires the same owner check and prefers the owner namespace. A legacy baseline is considered only inside that verified owner context and is copied into the owner namespace with readback verification.

This reduces the chance that a baseline left by another account could influence merge decisions and gives the future local-storage cutover a per-owner baseline record. The Service Worker cache was advanced to v57 and a boundary test covers owner-bound baseline reads and writes.

The compatibility baseline key remains present for now; this is a staged migration, not deletion or final cutover. No existing owner archive or business record was deleted or rewritten outside the normal authenticated sync path.


## Owner-scoped personal snapshot write-through – implemented, cutover remains staged

The SAJÁT application now writes a complete personal business snapshot to the authenticated owner's namespace under `personal_snapshot_v1`. The write uses the owner adapter's verified batch API and an immediate readback, and is accepted only while the Auth/owner route remains current. The snapshot contains the current work entries, drives, projects, settings and garage vehicles.

Read/hydration order is now owner snapshot first, then the existing legacy localStorage capture only when the legacy owner marker matches the authenticated owner (or when the user explicitly confirms claiming previously unowned legacy data). A saved owner snapshot can be loaded without treating another account's legacy marker as permission to read that other account's data. When legacy data is first accepted, it is copied into the owner namespace and verified before the migration helper reports success.

Normal work-entry persistence, settings saves and cloud snapshot application write the owner-scoped snapshot before updating the legacy compatibility mirror. Cloud apply writes and verifies the owner snapshot before replacing the in-memory state, so an owner-storage failure does not partially apply the incoming cloud snapshot. The SAJÁT Service Worker cache was advanced to v60 for this change.

**Still not a completed storage cutover:** the legacy localStorage mirror remains for compatibility; several settings/restore/drive/backup paths and the shared-name IndexedDB databases still require a complete owner-scoped audit and migration. Automatic legacy deletion is not enabled. The IndexedDB owner archive/copy/restore guard remains fail-closed. This change improves owner-isolated persistence but does not yet establish a hard security boundary between apps sharing one origin.


### Owner-scoped GPS session state

The active GPS drive session now has its own owner namespace key (`drive_active_session_v1`). GPS session save, restore and stop operations use the current authenticated owner route and verify writes/readbacks. The owner snapshot write-through also carries forward the legacy active GPS session only when the legacy owner marker matches the authenticated owner (or when the user explicitly confirms claiming unowned legacy data). Restoring an owner snapshot no longer reads another account's shared legacy GPS key. Stopping a GPS session clears the matching owner's namespaced session as well as the compatibility mirror.


### Owner-scoped reminder and achievement state

The last-reminder date and unlocked work-hour milestones no longer initialize from unowned legacy keys. They are read from the current authenticated owner's namespace first; legacy values are imported only when the legacy owner marker matches the authenticated account (or during the explicit unowned-data claim). Writes are verified in the owner namespace before the compatibility mirror is updated. The reminder date is reset in memory on identity changes. The Service Worker cache was advanced to v62.


### Automatic backup records are owner-filtered

New automatic backup records now carry the authenticated owner ID. Saving and exporting require a current owner route; retention cleanup and export queries filter strictly to that owner, and the route is rechecked after asynchronous IndexedDB work. Existing untagged legacy backup records are left untouched but are not exposed through the current account's export flow because their ownership cannot be proven. The shared legacy database itself is not migrated or deleted; the IndexedDB archive/copy/restore guard remains in force. The Service Worker cache was advanced to v63.


### Backup restore rollback includes owner-scoped state

The file-based backup restore now snapshots the current owner's personal snapshot and active GPS session before applying an imported backup. If any later step fails, it restores those owner-scoped values and verifies the rollback, in addition to the existing legacy mirror rollback. Settings-save failure also restores the previous in-memory settings before returning. This closes a partial-restore case where the compatibility write could fail after the owner snapshot had already been updated. The Service Worker cache was advanced to v64.


### Returning-account owner snapshot rehydration

A returning authenticated account can now restore its own `personal_snapshot_v1` even if a different account left the compatibility owner marker on the device. The owner snapshot is checked through the current Auth-bound namespace first; only after validation and readback is the legacy marker reassigned to that account. If no owner snapshot exists, a mismatched legacy marker still blocks access and requires the existing explicit archive/switch flow. This prevents a returning account's owner-scoped data from being ignored and replaced with an empty cloud snapshot. The Service Worker cache was advanced to v65.


The legacy GPS session is copied into the owner namespace only during the owner-verified legacy hydration path. Routine snapshot writes now preserve the existing owner-scoped GPS session or the current in-memory session; they never read the shared legacy GPS key. This prevents a different account's stale compatibility key from being copied after an owner marker switch. The Service Worker cache was advanced to v66.


### New automatic backups use per-owner IndexedDB databases

New automatic backups are now written to a database named with the authenticated owner's encoded ID (`myshift_sajat_auto_backups_v1:<owner>`), rather than the old shared `myshift_auto_backups_v1` database. The owner route is required before opening the database, and records are still tagged and filtered by owner ID. The old shared database and its untagged records are not deleted or imported; the earlier IndexedDB archive/copy/restore guard remains active for the legacy databases. The Service Worker cache was advanced to v67.


## Routine legacy-key mirrors removed – owner namespace is now the only write target

The SAJÁT routine save paths no longer mirror personal records into shared origin-wide legacy localStorage keys. Normal work-entry persistence, settings saves, cloud snapshot application, reminder/milestone value writes, GPS active-session writes and cloud baseline persistence now target the authenticated owner's namespaced storage. The cloud baseline is read only from the owner namespace; GPS leave-day checks use the already hydrated in-memory work entries. The old global keys remain read-only migration inputs in the explicit, owner-checked legacy hydration path, and the unclaimed-data ownership prompt still inspects their presence so an existing user's data is not silently discarded or adopted. The owner marker remains a routing marker, not personal data.

This reduces cross-app and cross-account exposure through the shared legacy keys, but does not create a browser-origin security boundary: the three PWAs still share an origin, and same-origin JavaScript can technically inspect the owner-prefixed localStorage namespace. Separate origins/subdomains plus server-side RLS remain the stronger isolation boundary. No legacy data was deleted, no automatic migration was enabled, and IndexedDB JOB FILE/legacy backup migration remains fail-closed.


### JOB FILE is owner-routed for new use

The SAJÁT JOB FILE opener now requires a current authenticated owner route. A user with a verified legacy-owner binding continues to use the existing shared legacy database; other accounts use a separate `myshift_sajat_job_file_v1:<owner>` database. When an owner marker is switched, the previous owner is preserved as the legacy JOB FILE owner before the local marker changes. Unowned legacy JOB FILE data is explicitly marked as unowned during first-account initialization or an unowned legacy-data claim, so it is never silently assigned to a new account. The legacy database is not copied, modified or deleted by this change; its migration and restore remain a separate guarded task. The Service Worker cache was advanced to v68.


### Final shared-key mirror cleanup in this increment

A follow-up removed the remaining legacy settings import write and cloud-baseline read fallback. The baseline loader now reads only `cloud_baseline_v1` from the current owner namespace; the migration compatibility branch that copied a global baseline is no longer reachable. Routine `persist()`, `saveSettings()`, cloud apply, owner-value writes and GPS active-session writes do not mirror personal records into shared legacy keys. The explicit owner-checked legacy hydration path remains read-only against old keys and writes a verified owner snapshot; the ownership prompt still detects unclaimed legacy data rather than silently discarding it. The SAJÁT Service Worker cache was advanced to v69. No legacy records were deleted and no IndexedDB migration cutover was enabled.


### Local-data detection no longer counts another owner's legacy keys

The cloud sync's local-data detection now considers legacy global keys only when the legacy owner marker exactly matches the current authenticated owner and the owner route remains current. If another account's marker is present, only the current in-memory owner snapshot is considered. This avoids treating a previous account's compatibility keys as local changes for the returning account. The Service Worker cache was advanced to v72.


### Legacy-data ownership marker is preserved independently

The mutable local owner marker is no longer treated as proof that the remaining shared legacy keys belong to the newly active account. A separate legacy-personal-owner marker preserves the prior owner across account-marker changes. When the legacy marker is absent and no account marker exists, key presence is still detected solely to show the explicit unclaimed-data prompt; values are not loaded until the user confirms. When a different account owns the legacy keys, local-data detection ignores them and uses the returning account's owner snapshot instead. The Service Worker cache was advanced to v71.


### JOB FILE asynchronous operation invalidation

The SAJÁT JOB FILE database opener now associates each opened IndexedDB connection with the exact owner route that authorized it. Every asynchronous file-list, folder mutation, upload, download, preview and delete flow rechecks that captured route after opening the database and after awaited reads/transactions before continuing with UI or further writes. A database connection cannot be reused after Auth/owner-session replacement; stale operations stop instead of continuing under the newly selected account. This is a stale-session guard, not a change to the existing legacy database contents or migration state. The Service Worker cache was advanced to v70.


### Delete-local cleanup now follows owner boundaries

When the user explicitly selects local-data deletion during account deletion, cleanup now removes only that account's owner-prefixed localStorage namespace, owner archive entries, per-owner automatic-backup and JOB FILE databases, and tagged records belonging to that owner in the older shared backup database. The legacy shared JOB FILE database is deleted only when its separate legacy-owner marker exactly matches the deleted account. Shared or unowned legacy records belonging to another/unknown owner are left untouched. If an IndexedDB deletion is blocked, the UI reports that local cleanup was partial rather than claiming everything was removed. The Service Worker cache was advanced to v72.


### Three-app client storage boundary assertions

Additional boundary tests now assert that CÉGES does not reference SAJÁT owner-scoped local or IndexedDB namespaces and continues to use only its organization preference namespace, while KÖZPONTI does not access localStorage, sessionStorage or IndexedDB for personal data. These are source-boundary checks, not a claim that same-origin applications are isolated against arbitrary same-origin JavaScript; the shared-origin limitation remains documented above.


### JOB FILE UI is cleared on account identity changes

When the Auth identity changes or signs out, the in-memory cleanup now closes any open JOB FILE preview, resets the selected project/folder and rerenders the empty file panel. The asynchronous file-list renderer already captures the database-bound owner route and discards results if that route becomes stale, preventing a delayed old-account query from repopulating the new account's screen. The Service Worker cache was advanced to v73.


### Sign-up follows the same owner-snapshot rehydration path

The sign-up flow now checks for an existing owner-scoped snapshot in the same way as sign-in and Auth-session restoration. If the authenticated user already has a local owner snapshot, it is restored and validated before the first cloud sync instead of starting from an empty in-memory state. The Service Worker cache was advanced to v74.


### Backup restore now writes only to the authenticated owner namespace

The file-based backup import path previously captured legacy shared localStorage keys for rollback and could restore those shared values if a later step failed. That rollback path was inconsistent with the owner-only routine write policy.

The restore flow now:
- requires the current owner route before applying the imported snapshot;
- updates the in-memory data and persists through the same verified owner-scoped `personal_snapshot_v1` path used by normal saves;
- receives and checks the explicit owner-save result (success, owner ID and current route) before reporting success;
- restores the previous owner snapshot and owner-scoped active GPS session on failure;
- no longer reads, writes or rolls back the shared legacy business keys.

The `persist()` function now returns its verified owner-save result so callers can distinguish a successful write from a blocked/failed write. The SAJÁT service-worker cache advanced to v93. Regressions are covered by the shell-boundary test, which asserts that backup import contains no direct localStorage access and that owner-bound save verification is required. The storage workflow now runs this boundary test and the app cutover routing test.

This does not delete legacy data or automatically import old browser data. It removes one remaining legacy write/rollback path from the explicit backup restore feature.


### Backup-restore owner-only cutover verification

On commit `bb226b74d97cc9ca33b85167a6363882c74dea8f`, the complete storage migration workflow passed **428/428 Node tests and 3/3 native Chromium IndexedDB tests**, with zero failures. The three-PWA standalone and inline JavaScript syntax workflow also passed. The 428-test run includes the expanded shell-boundary assertions for backup import and the existing-target application routing tests.

The preceding first attempt exposed three stale test expectations for service-worker cache v92 after the deliberate v93 bump; the assertions were corrected to v93 and the rerun passed. No live browser profile or user records were migrated or deleted.


### Account-switch archives are now stored inside the current owner's namespace

The local account-switch archive previously used a shared-origin key prefix and then removed a list of global legacy keys. That could confuse a mutable active-owner marker with proof that every remaining legacy key belonged to the active account.

The account-switch flow now requires the current revision-bound owner route and creates its archive as `account_archive_v1_<timestamp>` through that owner's adapter. It snapshots and rechecks the full owner-key inventory before and after the archive write. The archive payload includes the current business snapshot and owner-scoped key/value state. The old global legacy keys are retained as read-only migration inputs; this flow no longer deletes them or writes a new global archive.

The existing separate IndexedDB archive and quiescence guards remain in place. The SAJÁT service-worker cache advanced to v94. A new shell-boundary regression test asserts owner-scoped archive writes and preservation of legacy/global keys. This change intentionally favors preservation over cleanup; no existing data is deleted.


The account-switch archive verification was tightened further: after writing the owner-scoped archive, the flow re-enumerates the complete owner-key inventory and verifies that no key was added/removed and every original value remains unchanged. This catches concurrent additions as well as value drift. The corresponding shell and shared-runtime boundary tests assert this full-inventory check. The SAJÁT service-worker cache is v95.


### Account-switch archive and backup-restore combined verification

On the completed code revision, the storage migration workflow passed **429/429 Node tests**, including the updated shared-runtime and SAJÁT shell boundary checks; the native Chromium IndexedDB suite passed **3/3**; and the three-PWA standalone/inline JavaScript syntax workflow passed on the code-containing revision. Total verified test cases: **432 passed, 0 failed**.

The localStorage business-data write paths now write through the authenticated owner namespace. The remaining direct global localStorage writes in the SAJÁT shell are owner/session routing markers, explicit legacy-ownership metadata, and obsolete-key/account-cleanup operations; legacy business-data hydration remains read-only and owner-checked. This is not a same-origin security boundary and does not complete the shared legacy IndexedDB migration or real-device acceptance.


### JOB FILE owner-target recreation is now fail-closed

The owner-scoped JOB FILE opener previously checked that the per-owner target database existed, then opened it with a general upgrade handler. If the target disappeared in the interval between inventory and open, IndexedDB could run `onupgradeneeded` and recreate an empty database. That could hide a missing/corrupt migrated target behind a newly created empty store.

The opener now identifies the owner-scoped target route and aborts any unexpected upgrade event for that target. The legacy database retains its existing first-use schema creation behavior; only an already-cut-over owner-scoped target is prohibited from being silently recreated. This preserves existing legacy records and makes a missing owner target fail visibly rather than opening an empty replacement. The SAJÁT Service Worker cache advanced to v96, and shell-boundary assertions cover the abort guard and cache version.

This is a race-hardening change to the JOB FILE read/write route; it does not claim the IndexedDB migration has run on a user's browser profile. The migration remains explicit and the legacy source database remains retained.


### IndexedDB végrehajtási útvonal bekötve; owner-data-paths readiness még hiányzik – 2026-12-10

A SAJÁT belépési pont most már betölti az IndexedDB másolómotort (indexeddb-copy-engine.js), és az explicit, második felhasználói jóváhagyáshoz kötött executePreparedCopy() a két lehetséges végrehajtási ágat is meghívja: az új owner-céladatbázisok létrehozását/ellenőrzését, illetve a már létező owner-célok add-only összevezetését. A forrásadatbázisok megmaradnak; a célrekordok felülírása tiltott; a másolás előtt archívum-, tulajdonos-, session- és szinkron-quiescence ellenőrzés fut.

**Aktuális blokkoló:** az executePreparedCopy() a window.MYSHIFT_SAJAT_OWNER_DATA_PATHS.getReadiness(userId) szolgáltatástól várja a teljes, 13 elemű adatútvonal-készültségi igazolást (works, drives, projects, settings, garageVehicles, cloudBaseline, ownerMarker, autoBackups, jobFiles, driveActiveSession, reminders, milestones, legacyArchiveCapture). A jelenlegi SAJÁT belépési pont és betöltött modulok között ilyen szolgáltatás nem található. Emiatt a végrehajtás jelenleg szándékosan owner-data-paths-not-ready hibával leáll, mielőtt a másolási lifecycle elindulna. Ezt a kaput nem helyettesítettük statikus vagy kitalált ready=true értékkel.

A következő fejlesztési egység ezért nem újabb másolási motor, hanem az összes felsorolt adatútvonal tényleges kódhelyeinek auditja és egy valós, tesztelt readiness-regiszter létrehozása. Csak az egyenként igazolt owner-scoped olvasási/írási útvonalak kerülhetnek a kész listába. A közös origin miatti same-origin korlát, a legacy források megőrzése és az explicit felhasználói jóváhagyás változatlan.

A PR aktuális kódrevízióján (a7ae60b9c5ec2717af3daac0e0966cd28a239d8a) a storage workflow 429/429 Node teszttel, valamint 3/3 natív Chromium IndexedDB teszttel sikeres; a külön Chromium workflow szintén 3/3 teszttel sikeres. Ezek a motor és a guardok regresszióit ellenőrzik, nem igazolják a valós böngészőprofil migrációját vagy a hiányzó readiness-regisztert.

CI:
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48607778609
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48607778843


### Pontosított IndexedDB-migrációs visszajelzés – create vs. merge

A kódellenőrzés során kiderült, hogy a 13 útvonalas `MYSHIFT_SAJAT_OWNER_DATA_PATHS` readiness-regiszter már jelen van az `apps/sajat/index.html` végén; az előző dokumentációs bejegyzés azon mondata, hogy a regiszter hiányzik, téves volt. A kapu a 13 kulcsot ellenőrzi, és az owner route/session, valamint a fő személyes mentési és külön IndexedDB-nyitó függvények meglétét vizsgálja. Ez továbbra is kódoldali readiness-ellenőrzés, nem teljes valós adatos elfogadási teszt.

A tényleges UI-hibát javítottuk: a migrációs panel eddig minden sikeres futás után azt állította, hogy két új adatbázis jött létre, miközben létező owner-célok esetén add-only merge fut. Most a panel a kiválasztott stratégiának megfelelő külön megerősítést kér, és a sikerüzenet is különbséget tesz az új célok létrehozása és a már létező célok összevezetése között. A merge jelentésben mindkét forrás/cél adatbázis neve, a célrekordok száma, az újonnan hozzáadott rekordok száma és a forrásleltár Blob-mutatói szerepelnek. A régi adatbázisok megőrzése és a célrekordok felülírásának tilalma változatlan.

A SAJÁT Service Worker cache v97-re frissült; a shell-boundary cache assertionök is követik.


A create-vs-merge UI javítás utáni CI a következő kódrevízión teljesen sikeres: storage migration + boundary **430/430**, ugyanebben a workflow-ban natív Chromium IndexedDB **3/3**, külön Chromium workflow **3/3**, három PWA szintaxisellenőrzés sikeres. A korábbi sikertelen futásban az új UI-szövegre vonatkozó régi tesztassertionök maradtak elavultak; ezeket frissítettük, majd az új futás zöld lett.

- Storage migration: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48609553055
- Native Chromium IndexedDB: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48609552891
- Three PWA syntax: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48609553025


### Owner-data-path readiness megerősítve – valós snapshot- és tervellenőrzéssel – 2026-12-10

A korábbi readiness-kapu csak a függvények létezését vizsgálta; ez önmagában nem bizonyította, hogy a tényleges személyes adatok az aktuális tulajdonos névterében vannak. Ezt a gyenge ellenőrzést megerősítettük az apps/sajat/index.html fájlban.

A getReadiness(ownerId) most:
- ellenőrzi a hitelesített cloud route, a session adapter, a runtime user és a helyi owner marker egyezését;
- beolvassa a personal_snapshot_v1 owner-rekordot, validálja a MYSHIFT snapshot sémáját, majd a kanonikus mentett állapotot összehasonlítja az élő works/drives/projects/settings/garageVehicles adatokkal;
- külön visszaolvassa és ellenőrzi a cloud_baseline_v1 rekordot (ha létezik), a drive_active_session_v1 GPS-állapotot, a lastReminderDate és unlockedWorkhourMilestones owner-kulcsokat;
- az auto-backup és JOB FILE készültséget már nem pusztán a függvények alapján jelzi: megköveteli a jelenlegi ownerhez és archiveId-hez kötött, read-only, két céladatbázist tartalmazó előkészített tervet, a pontos owner-scoped adatbázisnevekkel és a megfelelő create-new vagy add-only merge preflight állapottal;
- a 13 útvonal ellenőrzésének részletes boolean eredményét checks mezőben adja vissza; a readiness továbbra is read-only, nem ír és nem töröl adatot.

A másolási belépési pont változatlanul fail-closed: csak akkor lép a beginCopy() szakaszba, ha mind a 13 útvonal kész, az owner egyezik, és az előkészített terv a két pontos owner célra mutat. A forrásadatok megőrzése és a második explicit felhasználói jóváhagyás változatlan.

A service worker cache v97-ről v98-ra frissült.

CI a 85237f274d541fbd91c00a9513c4b8312716b57b revízión:
- Storage migration + shell/shared boundary + app routing: **431/431 passed, 0 failed**.
- A workflow-ban futó natív Chromium IndexedDB: **3/3 passed, 0 failed**.
- Külön Chromium IndexedDB workflow: **3/3 passed, 0 failed**.
- Három PWA standalone és inline JavaScript syntax ellenőrzése: sikeres.

Ezek automatizált regressziós eredmények. Nem jelentenek éles személyes böngészőprofilon végrehajtott migrációt, Safari/iPhone elfogadási tesztet vagy két eszközös felhőszinkron végső igazolást.

CI:
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48610913732
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48610913904
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48610913739


### Owner readiness valódi függvényfuttatásos regressziós tesztje – 2026-12-10

A readiness blokkot már nem csak szöveges/static assertion teszt ellenőrzi. A cloud-sync integration suite a tényleges getReadiness() függvényt vm környezetben futtatja fake owner sessionnel és owner storage adapterrel. Lefedi:
- sikeres, 13/13 owner path eredmény a validált, élő alkalmazásállapottal egyező owner snapshot és megfelelő előkészített célterv mellett;
- blokkolás, ha a mentett owner snapshot eltér az élő works adatoktól;
- blokkolás, ha a JOB FILE céladatbázis neve nem az aktuális owner névterére mutat; ilyenkor az auto-backup/JOB FILE/archive readiness is hamis;
- a readiness read-only marad, legacy fallback és storage írás/törlés nélkül.

A tesztfuttatás a 2026-12-10-i e41936177a9f5ee44f64efa2a05ff3a62d0c7b46 kódrevízión zöld:
- Storage migration + shell/shared boundary + app routing: **432/432 passed, 0 failed**.
- Storage workflow natív Chromium IndexedDB: **3/3 passed, 0 failed**.
- Külön Chromium IndexedDB workflow: **3/3 passed, 0 failed**.
- Három PWA standalone és inline JavaScript syntax: sikeres.

CI:
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48611478644
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48611478647
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48611478754


### Automatikus backup IndexedDB owner-switch versenyhelyzetének lezárása – 2026-12-10

Az automatikus backup adatbázis megnyitása korábban csak a kérés indításakor ellenőrizte az owner route-ot. Egy aszinkron IndexedDB open közben bekövetkező fiókváltás után így egy régi ownerhez tartozó DB-kapcsolat későn visszaérkezhetett. A myshiftAutoBackupOpen() most:
- az open kérés előtt rögzíti az owner route-ot és egy isCurrent ellenőrzést;
- az onupgradeneeded eseményben még az object store létrehozása előtt újraellenőrzi a tulajdonost, és elavult session esetén abortál;
- az onsuccess eseményben újraellenőrzi az owner/session állapotot, és elavult session esetén bezárja a DB-kapcsolatot, majd hibával leáll;
- az IndexedDB.open szinkron kivételeit is kezeli.

Új runtime regressziós teszt lefedi az elavult ownerrel visszaérkező open sikeres eseményét, a stale upgrade abortját és az aktuális owner sikeres megnyitását. A Service Worker cache v98-ról v99-re frissült.

CI a bd95306cbb1db89fb70b91d5d56102b355581c0f revízión:
- Storage migration + shell/shared boundary + app routing: **433/433 passed, 0 failed**.
- Storage workflow natív Chromium IndexedDB: **3/3 passed, 0 failed**.
- Külön Chromium IndexedDB workflow: **3/3 passed, 0 failed**.
- Három PWA standalone és inline JavaScript syntax: sikeres.

CI:
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48611928328
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48611928439
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48611928336


### Owner readiness: persisted-state és előkészített célterv igazolás – 2026-12-10

A readiness-regiszter már nem pusztán függvények jelenlétét vizsgálja. A `personal_snapshot_v1` rekordot a SYNC ENGINE validátorával ellenőrzi, majd kanonikus formában összeveti az élő SAJÁT alkalmazás snapshotjával; a works, drives, projects, settings és garageVehicles csak ezzel együtt igazolt. A cloud baseline, az aktív GPS session, a reminder dátum és a milestone lista külön owner-storage readback/format ellenőrzést kapott. A readiness olvasási művelet marad, nem ír és nem töröl adatot.

A két IndexedDB útvonal csak akkor jelölhető késznek, ha az aktuális bejelentkezett tulajdonoshoz tartozó, archivált, read-only előkészítési terv már létrejött; a tervnek mindkét pontos owner-target adatbázisnevet, a `readOnly=true`, `executesMigration=false` állapotot és a megfelelő create-new vagy existing-target-merge előellenőrzési kódot kell tartalmaznia. Így a puszta API-függvény jelenléte vagy egy másik tulajdonos előkészített terve nem nyithatja ki a másolási kaput.

A regressziós teszt kifejezetten ellenőrzi a snapshot-validációt, a canonical összehasonlítást, a baseline/session/reminder/milestone olvasást, az előkészített célterv tulajdonos- és célazonosságát, valamint hogy a readiness blokk nem ír localStorage-ba vagy owner storage-ba. A kód a service worker cache-t v98-ra emelte. A teljes CI a legutóbbi kódmódosítás után fut; a korábbi readiness-változat 431/431 storage tesztet, 3/3 natív Chromium IndexedDB tesztet és a három PWA syntax ellenőrzéseit teljesítette, de ez nem tekinthető a mostani szigorított célterv-kapu végleges CI-igazolásának.


A céltervhez kötött readiness-szigorítás első CI-körében 433/434 teszt ment át; az egyetlen hiba a most hozzáadott teszt regexe volt: opcionális chaininget várt az `executesMigration` mezőn, miközben a megvalósítás szándékosan közvetlenül olvassa ezt a kötelező boolean mezőt. A tesztet a tényleges kódszerződéshez igazítottuk; a javítás utáni teljes CI újraellenőrzése még folyamatban / függőben van, ezért a szigorított változat zöld státusza egyelőre nincs kijelentve.


### JOB FILE IndexedDB owner-switch versenyhelyzetének lezárása – 2026-12-10

A JOB FILE open útvonal onupgradeneeded eseménye most már az object store létrehozása előtt újraellenőrzi a rögzített route-ot és a bejelentkezett tulajdonost. Ha a fiók az adatbázis megnyitása közben megváltozik, az upgrade tranzakció abortál; az onsuccess ág a korábban meglévő védelemmel bezárja a későn visszaérkező kapcsolatot és elutasítja a műveletet. Így a régi fiók megnyitása nem tud késői IndexedDB-sémaírást végrehajtani egy már lecserélt munkamenet alatt.

Új runtime regressziós teszt lefedi a stale legacy JOB FILE upgrade abortját és a stale open success kapcsolatbezárását. Service Worker cache v100.

A célterv-regex tesztfixture hibájának javítása után a teljes CI zöld a c2e98510daf472162bb2c3ca379f050f2e008185 aktuális PR-revízión:
- Storage migration + shell/shared boundary + app routing: **434/434 passed, 0 failed**.
- Storage workflow natív Chromium IndexedDB: **3/3 passed, 0 failed**.
- Külön Chromium IndexedDB workflow: **3/3 passed, 0 failed**.
- A legutóbbi kódmódosításra (ac0efbe… / e6804fe…) a három PWA standalone és inline JavaScript syntax ellenőrzése sikeres.

CI:
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48612464467
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48612464463
- https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48612250622


A következő CI-körben a kódteszt már átment, de a readiness runtime-teszt régi, hiányos tervfixture-t használt: nem tartalmazta az újonnan kötelező archive ID, owner ID, protection generation, source DB és object-store mezőket. A fixture-t a valós `create-new-targets` terv szerződésére frissítettük, és negatív eseteket is hozzáadtunk eltérő céladatbázis, archive ID és protection generation esetére. A jelenlegi, teljes kód- és tesztállapot CI-je: storage run 48612918974, natív Chromium run 48612919025, három PWA syntax run 48612919008; mindhárom futás státusza ellenőrzéskor folyamatban volt.


A frissített fixture-rel futó 2026-12-10-i ellenőrzés köztes állapota: a storage migration + háromalkalmazás-határ tesztlépés sikeres; a külön natív Chromium IndexedDB workflow **3/3 pass, 0 fail**; a három PWA syntax workflow sikeres. A storage workflow saját, beágyazott Chromium telepítési/migrációs lépése még futott az utolsó ellenőrzéskor, ezért annak teljes job-eredménye még nem tekinthető lezártnak.


**Lezárt CI-eredmény a readiness tervszigorítás és a teljes fixture-frissítés után:** storage migration + shared boundary + app routing **434/434 pass, 0 fail**; a workflow-ba ágyazott natív Chromium IndexedDB **3/3 pass, 0 fail**; külön natív Chromium IndexedDB workflow **3/3 pass, 0 fail**; a három PWA syntax workflow sikeres. A storage workflow run: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48612918974 ; külön browser: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48612919025 ; syntax: https://github.com/kissjanos18-arch/-ranyilv-ntart-/actions/runs/48612919008 . Ezek automatizált kód- és böngészőtesztek; nem helyettesítik a valódi felhasználói böngészőprofil és két eszköz közötti elfogadási migrációt.
