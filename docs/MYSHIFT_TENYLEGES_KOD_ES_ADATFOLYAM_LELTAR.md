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
