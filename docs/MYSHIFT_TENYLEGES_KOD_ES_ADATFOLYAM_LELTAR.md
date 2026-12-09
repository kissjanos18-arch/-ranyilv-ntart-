# MYSHIFT – tényleges kód- és adatfolyam-leltár

Kiinduló forrás: `main:index.html` (GitHub blob SHA: `350dc3a381482165bb4ff769ea011ba821b2cf5c`, 14 621 sor, 1 186 576 karakter).
Ez a leltár a jelenlegi kód olvasásán alapul; nem állítja, hogy a leválasztás már megtörtént.

## 1. Jelenlegi alkalmazáskeret

- Egy HTML dokumentum tartalmazza mindhárom munkaterületet és a közös navigációt.
- A manifest link az `index.html` 25. sorában található: `manifest.webmanifest`.
- A Service Worker regisztráció az `index.html` 13421. sora körül történik: `./service-worker.js`, `./` scope.
- A közös munkaterület-választó a 5864–5886. sorok környékén jelenik meg.
- A váltás a `myshiftSelectWorkspace()` és `myshiftRestoreWorkspace()` függvényeken keresztül történik (kb. 8104–8217. sor).
- A platform-admin panel megjelenítését a `myshift_is_platform_admin` RPC ellenőrzi.

## 2. HTML szekciók – jelenlegi felosztás

### SAJÁT felület
- `home` – 5977. sor
- `calendar` – 6016. sor
- `timeline` – 6118. sor
- `driving` – 6127. sor
- `garage` – 6202. sor
- `monthly` – 6209. sor
- `statistics` – 6225. sor
- `yearly` – 6230. sor
- `settings` – 6237. sor
- `vault` – 6302. sor
- `projects` – 6311. sor
- `job-file` – 6322. sor
- `project-map` – 6358. sor

### CÉGES felület
- `company-workspace` – 6372. sor
- `companyPayrollSection` – 6552. sor
- A céges felülethez további dinamikusan renderelt panelek és oldalak tartoznak; nem minden céges képernyő külön statikus `<section>` elem.

### KÖZPONTI felület
- `platform-admin` – 6727. sor
- `platformOrgPaneOverview-${safeId}` – 7222. sor
- `platformOrgPaneMembers-${safeId}` – 7230. sor
- `platformOrgPaneSettings-${safeId}` – 7231. sor
- `platformOrgPaneSubscription-${safeId}` – 7263. sor
- `platformOrgPaneAudit-${safeId}` – 7264. sor
- A szervezeti részletek tabjai dinamikusan jönnek létre (áttekintés, tagok, beállítások, előfizetés, audit).

## 3. Központi és céges Supabase RPC-k, amelyeket külön kell kezelni

### Platform / központi admin
- `myshift_is_platform_admin`
- `myshift_platform_check_organization_restore_readiness`
- `myshift_platform_dashboard_stats`
- `myshift_platform_export_organization_backup`
- `myshift_platform_organization_audit_overview`
- `myshift_platform_organization_members_overview`
- `myshift_platform_organizations_overview`
- `myshift_platform_restore_organization_backup`
- `myshift_platform_update_company_member_role`
- `myshift_platform_update_company_member_role_by_id`
- `myshift_platform_update_organization_name`
- `myshift_platform_users_overview`
- `myshift_platform_validate_organization_backup`

### Céges működés
- `myshift_assign_member_to_work_group`
- `myshift_company_create_notifications`
- `myshift_company_delete_notification`
- `myshift_company_delete_read_notifications`
- `myshift_company_finalize_gps_drive`
- `myshift_company_members_overview`
- `myshift_company_project_member_options`
- `myshift_company_work_groups_overview`
- `myshift_company_work_scope_members`
- `myshift_create_initial_organization`
- `myshift_create_work_group`
- `myshift_delete_work_group`
- `myshift_rename_work_group`
- `myshift_request_work_entry_edit`
- `myshift_review_pending_work_entry_safe`
- `myshift_review_work_entry_edit_request`
- `myshift_revoke_company_invitation`
- `myshift_save_company_payroll_member`
- `myshift_set_org_owner_capability`
- `myshift_set_org_work_approval_required`

### Minden RPC – teljes kinyert lista
- `myshift_assign_member_to_work_group`
- `myshift_company_create_notifications`
- `myshift_company_delete_notification`
- `myshift_company_delete_read_notifications`
- `myshift_company_finalize_gps_drive`
- `myshift_company_members_overview`
- `myshift_company_project_member_options`
- `myshift_company_work_groups_overview`
- `myshift_company_work_scope_members`
- `myshift_create_initial_organization`
- `myshift_create_work_group`
- `myshift_delete_work_group`
- `myshift_get_own_work_entry_note`
- `myshift_is_platform_admin`
- `myshift_platform_check_organization_restore_readiness`
- `myshift_platform_dashboard_stats`
- `myshift_platform_export_organization_backup`
- `myshift_platform_organization_audit_overview`
- `myshift_platform_organization_members_overview`
- `myshift_platform_organizations_overview`
- `myshift_platform_restore_organization_backup`
- `myshift_platform_update_company_member_role`
- `myshift_platform_update_company_member_role_by_id`
- `myshift_platform_update_organization_name`
- `myshift_platform_users_overview`
- `myshift_platform_validate_organization_backup`
- `myshift_rename_work_group`
- `myshift_request_work_entry_edit`
- `myshift_review_pending_work_entry_safe`
- `myshift_review_work_entry_edit_request`
- `myshift_revoke_company_invitation`
- `myshift_save_company_payroll_member`
- `myshift_set_org_owner_capability`
- `myshift_set_org_work_approval_required`

## 4. Böngészőoldali tárolókulcsok – jelenleg egy közös origin alatt

- `drives`
- `mp_last_reminder_date`
- `mp_settings`
- `mp_timer`
- `mp_works`
- `myshift_company_org_`
- `myshift_garage_vehicles_v1`
- `myshift_last_workspace_v1`
- `myshift_local_archive_v1:`
- `projects`
- `settings`
- `works`

**Kritikus:** a személyes adatok a `works`, `drives`, `projects`, `settings` és `myshift_garage_vehicles_v1` kulcsokon is élnek. Az alkalmazások külön originre költöztetésekor ezek automatikusan nem lesznek közösek. A leválasztás nem törölheti és nem írhatja át őket; külön migráció/kompatibilitási stratégia kell.

## 4/A. Frissített, fájlszintű helyi tárhelyaudit (30.1.12)

Az aktuális szétválasztási ágon ellenőrzött fájlok: `apps/sajat/index.html`, `apps/sajat/cloud-sync-engine.js`, `apps/ceges/company.js`, `apps/ceges/company-workspace.html` és `apps/kozponti/index.html`.

### SAJÁT – ténylegesen használt tárolók

- Fő személyes adatok: `works`, `drives`, `settings`, `projects`.
- Személyes járművek: `myshift_garage_vehicles_v1`.
- Korábbi kompatibilitási kulcsok: `mp_works`, `mp_settings`.
- Szinkron-állapot: `myshiftCloudOwnerKey`, `myshiftCloudBaselineKey` (változóban tárolt kulcsnevek).
- Személyes archívum: `myshift_local_archive_v1:` előtagú kulcsok.
- Egyéb személyes állapot: vezetési GPS-menet, mérföldkő-jelölések és emlékeztető-dátum.
- IndexedDB adatbázisok: `myshift_auto_backups_v1` (automatikus mentések) és `myshift_job_file_v1` (JOB FILE).

### CÉGES – ténylegesen használt helyi adat

- A vizsgált céges JavaScriptben a helyben tárolt adat a kiválasztott szervezet azonosítója: `myshift_company_org_<felhasználóazonosító>`.
- A céges üzleti adatok a Supabase-ből töltődnek be; a vizsgált céges modul nem olvassa a SAJÁT `works`, `drives`, `settings` vagy `projects` kulcsait.
- A céges modul nem nyit IndexedDB-adatbázist a vizsgált forrásban.

### KÖZPONTI – ténylegesen használt helyi adat

- A vizsgált `apps/kozponti/index.html` fájlban nem találtam közvetlen localStorage-, sessionStorage- vagy IndexedDB-adatkezelést.

### Elkülönítési következtetés és kötelező migrációs szabály

A három alkalmazás külön útvonalai ugyanazon webes originen belül továbbra is közös localStorage- és IndexedDB-térhez férnek hozzá. A mostani céges kulcs felhasználóazonosítóval képzett névteret használ, a SAJÁT kulcsai viszont nagyrészt régi, általános nevek. Ez jelenleg nem bizonyít adatolvasási átfedést a céges modulban, de nem is jelent böngészőszintű biztonsági határt.

**Most nem történt kulcsátnevezés, adatmozgatás vagy IndexedDB-átnevezés.** A régi SAJÁT kulcsok átnevezése azonnali adatvesztési kockázatot jelentene, ha bármelyik betöltési, mentési, visszaállítási vagy felhőszinkron-útvonal kimaradna.

A következő megvalósítási lépés előtt külön migrációs terv szükséges, amely:
1. először olvassa és ellenőrzi a régi adatokat;
2. ellenőrzött másolatot készít a localStorage- és IndexedDB-adatokról;
3. az új névtérbe másol, nem mozgat és nem töröl;
4. ellenőrzi a darabszámot és a tartalmi egyezést;
5. csak sikeres ellenőrzés és külön jóváhagyás után vált olvasási/írási útvonalat;
6. a régi adatokat visszaállítási tartalékként megőrzi.

Ha valódi, böngészőszintű elkülönítés a cél, a külön origin/domain a legerősebb határ. Az azonos originen belüli prefixelt kulcsok elsősorban névütközést csökkentenek; nem helyettesítik az origin- vagy szerveroldali jogosultsági védelmet.

## 4/B. IndexedDB-mentések és JOB FILE mellékletek – migrációs különbség (30.1.13)

A SAJÁT PWA két külön IndexedDB-adatbázist használ, eltérő adattartalommal:

| Adatbázis | Object store | Tartalom |
|---|---|---|
| `myshift_auto_backups_v1` | `snapshots` | Legfeljebb 10 automatikus, JSON-alapú személyes pillanatkép |
| `myshift_job_file_v1` | `files` | Projektmellékletek metaadatai és tényleges `Blob` fájltartalma |

### Fontos mentési korlát

A `buildBackupSnapshot()` jelenlegi mezői: `works`, `drives`, `projects`, `settings`, `garageVehicles`. A JOB FILE IndexedDB-ben tárolt mellékletei nem szerepelnek ebben a JSON-mentésben. Az automatikus mentések ugyanezt a pillanatképet használják, ezért azok sem tartalmazzák a feltöltött fájlok Blob-tartalmát.

**Következmény:** a SAJÁT PWA tárhelyének későbbi áthelyezésekor a normál JSON-mentés önmagában nem elegendő a teljes személyes adatkör megőrzésére. A JOB FILE adatbázist külön, Blob-kompatibilis exporttal és visszaellenőrzéssel kell migrálni.

### Biztonságos migrációs sorrend

1. A régi IndexedDB-adatbázisokat csak olvasni szabad a felmérési szakaszban.
2. A `snapshots` és `files` rekordokat külön exportfolyamatban kell rögzíteni.
3. A fájloknál meg kell őrizni az `id`, `projectName`, `name`, `type`, `size`, `folder`, `createdAt` és `blob` mezőket.
4. Az új adatbázisba másolás után ellenőrizni kell a rekordok számát, a fájlméreteket és a Blob-tartalmak olvashatóságát.
5. A régi adatbázisokat nem szabad automatikusan törölni; visszaállítási forrásként meg kell tartani őket.
6. A migráció csak külön jóváhagyás után kapcsolhatja át az alkalmazást az új adatbázis-nevekre.

**Ebben a lépésben nem történt IndexedDB-módosítás vagy fájlmozgatás.** Ez a dokumentáció pontosítja, hogy a személyes mentési folyamat mely adatokra terjed ki, és melyekre nem.

## 5. Kódbeli funkciócsoportok

- Céges függvények `myshiftCompany...` névtérrel: 175 függvényazonosító található.
- Platform-admin függvények (névben Platform/platform): 16 függvényazonosító található.
- A személyes funkciók nagy része globális, általános nevű függvényekkel működik (pl. `showPage`, `saveWork`, `renderCalendar`), ezért a puszta név szerinti kivágás nem biztonságos.

## 6. Leválasztási sorrend és műszaki korlát

1. A személyes PWA legyen a kompatibilis alap: a mostani teljes HTML/CSS/JS személyes része maradjon meg, a személyes kulcsok és meglévő mentések megőrzésével.
2. A céges és központi panelek/függvények csak a függőségi gráf felmérése után választhatók le. A közös Auth/Supabase inicializálás és a megosztott segédfüggvények külön modulhatárt igényelnek.
3. A három PWA külön manifestet, Service Workert, cache-prefixet, start URL-t és alkalmazás-azonosítót kapjon.
4. Külön telepített PWA-k esetén az origin- és útvonalhatárok miatt a régi localStorage nem érhető el automatikusan az új originről. Előbb export/import vagy azonos-origin útvonalas migrációs átmenet kell.
5. A platform-admin RPC-k és céges RPC-k szerveroldali jogosultsági védelmét nem szabad frontend-átalakítás közben gyengíteni.

## 7. Következő kódolási lépés

Először a jelenlegi HTML személyes belépési útvonalát kell leválasztani úgy, hogy a `main` változatlan maradjon. A legkisebb kockázatú első futtatható lépés a három PWA külön belépési pontjának kialakítása és a személyes PWA jelenlegi assetjeinek/állapotának megőrzése; a céges és központi kód tényleges kivágása csak az összes közös függőség azonosítása után következhet.


## 4/C. Háromalkalmazásos tárolónév-terv – migráció előtt (30.1.18)

A forráskód-ellenőrzés megerősítette, hogy a három PWA külön Service Worker-cache-prefixet használ, de az azonos origin miatt a localStorage és az IndexedDB továbbra is közös böngésző-tárterület. A Service Worker-cache elkülönítése **nem** jelent adattárolási vagy jogosultsági határt.

### Javasolt cél-névterek

| Alkalmazás | Javasolt localStorage névtér | IndexedDB |
|---|---|---|
| SAJÁT | `myshift_sajat_*` | `myshift_sajat_auto_backups_v1`, `myshift_sajat_job_file_v1` |
| CÉGES | `myshift_ceges_*` | Csak később, ha céges offline adat funkció készül |
| KÖZPONTI | `myshift_kozponti_*` | Jelenleg nem indokolt |

A SAJÁT alkalmazás jelenlegi fő adatai (`works`, `drives`, `projects`, `settings`) és régi kompatibilitási kulcsai nem nevezhetők át egyszerű keresés-cserével. Az új névtér csak migrációs adapterrel vezethető be, mert a régi adatok betöltését, mentését, visszaállítását, felhőszinkronját és exportját egyaránt érinti.

### Migrációs stratégia

1. **Olvasási kompatibilitás:** az új kód először az új névteret keresi, és csak hiány esetén olvassa a régi kulcsot.
2. **Ellenőrzött másolás:** a régi értékeket változatlanul hagyva átmásolja az új névtérbe.
3. **Tartalmi ellenőrzés:** JSON-adatoknál a rekordok és mezők egyezését, IndexedDB-nél a store-ok és Blob-adatok egyezését ellenőrzi.
4. **Írási átállás:** csak sikeres ellenőrzés után ír az új névtérbe; a régi kulcsok még ekkor is megmaradnak.
5. **Visszaállítás:** hiba esetén az alkalmazás vissza tud térni a régi olvasási útvonalhoz.
6. **Régi adatok törlése:** ebben a fejlesztési egységben nem automatikus, és külön felhasználói jóváhagyást igényelne.

### Biztonsági határ

A prefixelt kulcsok a véletlen névütközést és a kódszintű összekeverést csökkentik, de az azonos originen futó alkalmazások egymás localStorage/IndexedDB adataihoz továbbra is hozzáférhetnek. Valódi böngészőoldali elkülönítéshez külön origin szükséges; a szerveroldali hozzáféréshez pedig továbbra is Supabase RLS/RPC védelem kell.

**30.1.18 alatt nem történt tárolókulcs-átnevezés, adatmásolás, IndexedDB-migráció vagy adatbázis-módosítás.** Ez a cél-névtér és a veszteségmentes átállás dokumentált terve.


## 4/D. Tárolókulcsok tényleges használati helye – ellenőrzés (30.1.30)

A három alkalmazás belépési és adatkezelő fájljainak ismételt forráskód-ellenőrzése pontosította a korábbi leltárt.

### SAJÁT – ténylegesen használt kulcsok

- Fő személyes adatok: `works`, `drives`, `projects`, `settings`.
- GARAGE: `myshift_garage_vehicles_v1`.
- Felhőszinkron tulajdonosjelző: `myshift_local_owner_v1`.
- Felhőszinkron alapállapot: `myshift_cloud_baseline_v1`.
- Céges szervezetválasztásból megmaradt kompatibilitási írás: `myshift_company_org_<user-id>`.
- További régi kompatibilitási/állapotkulcsok: `mp_works`, `mp_settings`, `mp_last_reminder_date`, `mp_timer`.
- Automatikus mentések IndexedDB adatbázisa: `myshift_auto_backups_v1`, object store: `snapshots`.
- JOB FILE IndexedDB adatbázisa: `myshift_job_file_v1`, object store: `files`.

### CÉGES – ténylegesen használt kulcsok

- Kiválasztott szervezet: `myshift_company_org_<user-id>`.
- A CÉGES alkalmazás ezt olvassa és írja; a SAJÁT HTML-ben is maradt egy azonos kulcsnévvel történő írás a régi céges munkaterület-kód miatt.
- Emiatt a kulcs jelenleg közös originen és azonos néven használatos. Ez nem jogosultsági rés önmagában, de a két alkalmazás állapotkezelését összekapcsolja, és a későbbi átállásnál közös legacy-migrációt igényel.

### KÖZPONTI – ténylegesen használt kulcsok

- A vizsgált `central.js` és `index.html` nem használ közvetlen localStorage/sessionStorage kulcsot vagy IndexedDB adatbázist.
- A platform-admin jogosultság forrása a szerveroldali `myshift_is_platform_admin` RPC marad.

### Átállási sorrend és tiltások

1. Először a CÉGES szervezetválasztó kulcs kap új, céges névteret, de csak úgy, hogy a régi kulcs olvasási fallbackként megmaradjon.
2. A SAJÁT régi céges munkaterület-kódjának eltávolítása előtt igazolni kell, hogy a CÉGES új kulcsa és a régi kulcsból történő átvétele működik.
3. A SAJÁT személyes kulcsok és sync-metaadatok átállítása külön lépés; a felhőszinkron owner/baseline értékei nem keverhetők össze a személyes rekordokkal.
4. Az IndexedDB adatbázisok migrációja csak külön, rekord- és Blob-szintű ellenőrzéssel történhet.
5. A régi kulcsok és adatbázisok automatikus törlése továbbra is tilos.

A névtér-prefixek nem biztosítanak biztonsági izolációt azonos originen. Erre külön origin és szerveroldali RLS/RPC védelem szükséges.

**30.1.30 alatt kizárólag leltár és átállási sorrend készült; a futó alkalmazás tárolókulcsai és adatai nem változtak.**


## 4/F. SAJÁT–CÉGES szervezetválasztó állapot szétválasztása (30.1.32)

A SAJÁT PWA korábbi céges munkaterület-kódjából eltávolítottuk a `myshift_company_org_<user-id>` kulcs írását. A SAJÁT személyes felülete többé nem módosítja a céges szervezetválasztási preferenciát. A CÉGES PWA az új `myshift_ceges_org_<user-id>` kulcsot használja, és csak olvasási/migrációs fallbackként veszi át a régi kulcsot. A régi kulcsot egyik alkalmazás sem törli automatikusan.

Ez a módosítás kizárólag a szervezetválasztó helyi preferenciáját választja szét. A SAJÁT HTML-ben maradó egyéb céges üzleti függvények eltávolítása továbbra is külön, böngészős ellenőrzéshez kötött feladat.


## 4/G. Személyes localStorage névtérterv (30.1.33)

A tervezett prefix `myshift_sajat_`. A részletes régi→új kulcsleképezés, ütközéskezelés, idempotencia és a felhőszinkron metaadatainak sorrendje az `apps/sajat/README.md` fájl „Személyes localStorage névtér – migrációs terv” szakaszában található. A terv külön kezeli a localStorage-adatokat és a két IndexedDB-adatbázist. A tényleges migráció nem indult el, a régi kulcsok változatlanok.


## 4/H. IndexedDB-migrációs követelmények (30.1.35)

A két SAJÁT IndexedDB adatbázis és sémája: `myshift_auto_backups_v1` / `snapshots` (keyPath `id`), illetve `myshift_job_file_v1` / `files` (keyPath `id`). A részletes rekord-, snapshot- és Blob-megőrzési követelmények, ellenőrzési szabályok és rollback-feltételek az `apps/sajat/README.md` fájlban szerepelnek. A tervezett nevek `myshift_sajat_auto_backups_v1` és `myshift_sajat_job_file_v1`; az átnevezés még nem történt meg.
