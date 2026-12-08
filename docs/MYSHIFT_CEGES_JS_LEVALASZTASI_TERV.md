# MYSHIFT CÉGES – JavaScript leválasztási és függőségi térkép

Állapotfelvétel: 2026-12-08  
Vizsgált ág: `architecture/three-app-separation-plan`  
Vizsgált fájl: `apps/sajat/index.html`

## Jelenlegi szerkezeti tények

- A SAJÁT alkalmazás fő inline JavaScript-blokkja az `index.html` 6041. sorában kezdődik és a 11877. sorban zárul.
- A céges funkciók törzse a 6622–9285. sorok között található; a függvénydeklarációk és a céges állapotváltozók ebben a közös script-környezetben élnek.
- A jelenlegi céges belépési pont (`apps/ceges/index.html`) még csak külön alkalmazáskeret. Nem tölti be ezt a funkciókészletet, nincs hozzákapcsolva céges hitelesítés vagy adatkezelés.
- A vizsgálat 174 céges nevű függvénydeklarációt talált. A függvények külön fájlba kerültek, de a közös runtime és DOM bekötése még hátravan.

## Megerősített közös függőségek

| Függőség | Előfordulás a céges kódrészben | Szerep |
|---|---:|---|
| `myshiftSupabase` | 168 | Közös Supabase kliens |
| `myshiftCloudUser` | 118 | Közös hitelesített felhasználó |
| `myshiftFetchAllRows` | 21 | Közös lapozott adatlekérő segéd |
| `myshiftIsPlatformAdmin` | 8 | Platformszintű capability-ellenőrzés |
| `$("...")` DOM-segéd | 476 | Közös DOM-kereső függvény |
| Leaflet `L` | 17 | Céges projekt/GPS térkép |

A közös Auth/Supabase inicializálás a 6059. sor környékén kezdődik. Ezt nem szabad a céges kóddal együtt vakon áthelyezni: külön shared auth/runtime határt kell kialakítani.

## Céges állapotcsoportok

A céges függvények saját, globális állapotokat is használnak: szervezetek és tagságok, aktív szervezet, naptártagok, projektek és projekt-hozzárendelések, idővonal-tagok, céges utak és GPS-munkamenetek, járművek, műszakbeosztások, JOB FILE és Vault állapotok. Ezeket a SAJÁT PWA nem igényli; a céges belépési pontban viszont központilag, egységesen kell inicializálni.

Különösen fontos, hogy a céges függvények jelenleg közvetlenül használják a személyes dokumentum DOM-segédjét és a közös auth-változókat. A leválasztás célja ezért nem egyszerű szövegkivágás, hanem az alábbi rétegek szétválasztása:

1. **shared/auth** – Supabase kliens, hitelesített felhasználó, session-életciklus, általános lapozó.
2. **company/state** – szervezetek, tagságok, aktív szervezet és céges modulállapotok.
3. **company/modules** – munkaidő/jóváhagyás, tagok/csoportok, projektek, jelentések, utak/GPS, járművek, műszakok, dokumentumok, értesítések.
4. **company/ui** – céges DOM-panelek, navigáció, eseménykezelők és céges CSS.

## Biztonságos leválasztási sorrend

1. A céges DOM- és eseménykezelő-hivatkozások teljes listájának elkészítése. (A külön DOM-leltár már elkészült.)
2. A közös hitelesítési és adatlekérő függőségek azonosítása, majd stabil shared runtime API kialakítása.
3. A céges JavaScript kivonat külön `company.js` fájlban már elő van készítve; a klasszikus script betöltés és globális kezelők ellenőrzése hátravan.
4. A teljes céges HTML-felület bekötése, majd a shared runtime és a céges modul összekapcsolása.
5. A SAJÁT HTML-ből a céges függvények eltávolítása csak azután, hogy a céges belépési pont önállóan betölti és működteti az új modulokat.
6. A KÖZPONTI admin kód külön leltára és leválasztása, külön platform-admin session-ellenőrzéssel.

## Nem módosítható védelmi feltételek

- A céges RPC-k, Edge Functionök, táblák és Storage-műveletek szerveroldali tagság- és RLS-védelmét meg kell őrizni.
- A `myshiftIsPlatformAdmin` értéke nem használható céges szerepkör helyettesítésére; a céges szerepkör és a platform-főadmin capability külön marad.
- A személyes `works`, `drives`, `projects`, `settings`, GARAGE és archív tárolókód nem kerülhet át a céges alkalmazásba.
- A teljes regressziós teszt a három PWA funkcióinak elkészülte után történik; addig nem történik éles adatbázis- vagy adatváltoztatás.

## Függvényjegyzék

### Szervezet, tagság, meghívások

- `myshiftCompanyVerifyActiveAccess` (index.html:6629)
- `myshiftCompanyRoleLabel` (index.html:6680)
- `myshiftCreateCompanyWorkspace` (index.html:6681)
- `myshiftCompanySelectOrganization` (index.html:6757)
- `myshiftCompanyLoadMembers` (index.html:6836)
- `myshiftCompanyRevokeInvitation` (index.html:6884)
- `myshiftCompanySendInvite` (index.html:6900)
- `myshiftCompanyAcceptPendingInvite` (index.html:6919)
- `myshiftCompanySetOwnerCapability` (index.html:6960)
- `myshiftCompanyUpdateMember` (index.html:6979)
- `myshiftCompanyLoadCalendarMembers` (index.html:7013)
- `myshiftCompanyProjectMembership` (index.html:7553)
- `myshiftCompanyProjectAddMember` (index.html:7738)
- `myshiftCompanyProjectRemoveMember` (index.html:7749)
- `myshiftCompanySavePayrollMember` (index.html:8012)
- `myshiftCompanyCanManageMembers` (index.html:9284)

### Munkaidő, naptár, jóváhagyás, audit

- `myshiftCompanyLoadCalendarMembers` (index.html:7013)
- `myshiftCompanyCategoryToDb` (index.html:7044)
- `myshiftCompanyEntryMinutes` (index.html:7048)
- `myshiftCompanyCategoryLabel` (index.html:7060)
- `myshiftCompanyCalendarMove` (index.html:7073)
- `myshiftCompanyWorkCategoryChanged` (index.html:7077)
- `myshiftCompanySelectCalendarDate` (index.html:7089)
- `myshiftCompanyRenderCalendar` (index.html:7097)
- `myshiftCompanyLoadCalendar` (index.html:7155)
- `myshiftCompanyWorkLocationChanged` (index.html:7178)
- `myshiftCompanyLoadWorkEntryProjects` (index.html:7185)
- `myshiftCompanySaveWorkEntry` (index.html:7217)
- `myshiftCompanyReviewWorkEntry` (index.html:7360)
- `myshiftCompanyEditWorkEntry` (index.html:7372)
- `myshiftCompanyReviewEditRequest` (index.html:7431)
- `myshiftCompanyLoadAudit` (index.html:7442)
- `myshiftCompanyCanViewWorkGroups` (index.html:7523)
- `myshiftCompanyRenderDriveCalendar` (index.html:8075)
- `myshiftCompanyRenderScheduleCalendar` (index.html:8502)
- `myshiftCompanyCanViewAudit` (index.html:9264)
- `myshiftCompanyCanViewWorkEntries` (index.html:9265)
- `myshiftCompanyCanManageApproval` (index.html:9279)

### Munkacsoportok

- `myshiftCompanyLoadWorkGroups` (index.html:7459)
- `myshiftCompanyCanManageWorkGroups` (index.html:7518)
- `myshiftCompanyCanViewWorkGroups` (index.html:7523)
- `myshiftCompanyCreateWorkGroup` (index.html:7526)
- `myshiftCompanyAssignWorkGroup` (index.html:7535)
- `myshiftCompanyRenameWorkGroup` (index.html:7540)
- `myshiftCompanyDeleteWorkGroup` (index.html:7545)

### Projektek és térképek

- `myshiftCompanyLoadWorkEntryProjects` (index.html:7185)
- `myshiftCompanyProjectMembership` (index.html:7553)
- `myshiftCompanyProjectIsAdmin` (index.html:7556)
- `myshiftCompanyProjectIsOwner` (index.html:7560)
- `myshiftCompanyLoadProjects` (index.html:7564)
- `myshiftCompanyProjectGeocodeAddress` (index.html:7600)
- `myshiftCompanyProjectMapFocus` (index.html:7610)
- `myshiftCompanyRenderProjectMap` (index.html:7617)
- `myshiftCompanyRenderProjects` (index.html:7656)
- `myshiftCompanyProjectCreate` (index.html:7680)
- `myshiftCompanyProjectSave` (index.html:7697)
- `myshiftCompanyProjectSetStatus` (index.html:7715)
- `myshiftCompanyProjectDelete` (index.html:7727)
- `myshiftCompanyProjectAddMember` (index.html:7738)
- `myshiftCompanyProjectRemoveMember` (index.html:7749)
- `myshiftCompanyJobFileCanAccessProject` (index.html:8754)
- `myshiftCompanyJobFileCurrentProject` (index.html:8760)
- `myshiftCompanyJobFileSelectProject` (index.html:8766)
- `myshiftCompanyProjectLoadWorkEntries` (index.html:8934)
- `myshiftCompanyProjectOpenLocation` (index.html:8944)
- `myshiftCompanyProjectSetLocationPoint` (index.html:8963)
- `myshiftCompanyProjectUpdateLocationLabel` (index.html:8970)
- `myshiftCompanyProjectSearchLocation` (index.html:8975)
- `myshiftCompanyProjectUseCurrentLocation` (index.html:8986)
- `myshiftCompanyProjectSaveLocation` (index.html:8990)
- `myshiftCompanyProjectCloseLocation` (index.html:9008)
- `myshiftCompanyProjectMapSetPeriod` (index.html:9011)
- `myshiftCompanyProjectMapSearch` (index.html:9017)
- `myshiftCompanyProjectOpenDetail` (index.html:9030)
- `myshiftCompanyJobFileOpenProject` (index.html:9052)
- `myshiftCompanyProjectCloseDetail` (index.html:9053)
- `myshiftCompanyProjectOpenJobFile` (index.html:9054)

### Idővonal és jelentések

- `myshiftCompanyTimelineMove` (index.html:7762)
- `myshiftCompanyLoadTimeline` (index.html:7763)
- `myshiftCompanyLoadDailyReport` (index.html:7804)
- `myshiftCompanyDailyReportMove` (index.html:7805)
- `myshiftCompanyYearlyReportMove` (index.html:7806)
- `myshiftCompanyStatisticsMove` (index.html:7811)
- `myshiftCompanyLoadStatistics` (index.html:7816)
- `myshiftCompanyLoadYearlyReport` (index.html:7844)
- `myshiftCompanyMonthlyReportMove` (index.html:7875)
- `myshiftCompanyLoadMonthlyReport` (index.html:7876)
- `myshiftCompanyCanManagePayroll` (index.html:7889)
- `myshiftCompanyCanViewPayroll` (index.html:7890)
- `myshiftCompanyCsvCell` (index.html:7891)
- `myshiftCompanyDownloadCsv` (index.html:7896)
- `myshiftCompanyExportPayrollCsv` (index.html:7903)
- `myshiftCompanyLoadPayrollReport` (index.html:7946)
- `myshiftCompanyMyPayrollMove` (index.html:7981)
- `myshiftCompanyLoadMyPayroll` (index.html:7987)
- `myshiftCompanySavePayrollMember` (index.html:8012)

### Vezetési napló és GPS

- `myshiftCompanyDriveDateKey` (index.html:8042)
- `myshiftCompanyDriveEscape` (index.html:8043)
- `myshiftCompanyDriveDuration` (index.html:8044)
- `myshiftCompanyDriveMoveMonth` (index.html:8045)
- `myshiftCompanyLoadDrives` (index.html:8046)
- `myshiftCompanyRenderDriveCalendar` (index.html:8075)
- `myshiftCompanySelectDriveDate` (index.html:8081)
- `myshiftCompanySaveDrive` (index.html:8082)
- `myshiftCompanyDeleteDrive` (index.html:8094)
- `myshiftCompanyGpsDistance` (index.html:8099)
- `myshiftCompanyGpsClock` (index.html:8100)
- `myshiftCompanyGpsRender` (index.html:8101)
- `myshiftCompanyGpsInitMap` (index.html:8102)
- `myshiftCompanyGpsLoadPoints` (index.html:8103)
- `myshiftCompanyGpsFinalizeDrive` (index.html:8104)
- `myshiftCompanyGpsRestore` (index.html:8105)
- `myshiftCompanyGpsPersistPoint` (index.html:8154)
- `myshiftCompanyStartGpsDrive` (index.html:8179)
- `myshiftCompanyStopGpsDrive` (index.html:8180)

### Járművek és műszaki figyelmeztetések

- `myshiftCompanyCanManageVehicles` (index.html:8203)
- `myshiftCompanyInspectionStage` (index.html:8206)
- `myshiftCompanyLoadInspectionExpiryDashboard` (index.html:8212)
- `myshiftCompanyCheckInspectionAlerts` (index.html:8243)
- `myshiftCompanyDismissInspectionAlerts` (index.html:8319)
- `myshiftCompanyInspectionDaysLeft` (index.html:8321)
- `myshiftCompanyInspectionWarning` (index.html:8322)
- `myshiftCompanyLoadVehicles` (index.html:8323)
- `myshiftCompanyRenderVehicleOptions` (index.html:8368)
- `myshiftCompanyResetVehicleForm` (index.html:8369)
- `myshiftCompanyEditVehicle` (index.html:8370)
- `myshiftCompanySaveVehicle` (index.html:8371)
- `myshiftCompanyLoadVehicleHistory` (index.html:8373)
- `myshiftCompanyToggleVehicle` (index.html:8408)
- `myshiftCompanyDeleteVehicle` (index.html:8409)
- `myshiftCompanyCanViewInspectionDashboard` (index.html:8721)

### Értesítések

- `myshiftCompanyRefreshNotificationBadge` (index.html:8261)
- `myshiftCompanyOpenNotifications` (index.html:8284)
- `myshiftCompanyNotificationCategory` (index.html:8288)
- `myshiftCompanySetNotificationFilter` (index.html:8295)
- `myshiftCompanyLoadNotifications` (index.html:8300)
- `myshiftCompanyMarkNotificationRead` (index.html:8315)
- `myshiftCompanyMarkAllNotificationsRead` (index.html:8316)
- `myshiftCompanyDeleteNotification` (index.html:8317)
- `myshiftCompanyDeleteReadNotifications` (index.html:8318)

### Műszakbeosztás

- `myshiftCompanyCanManageShiftSchedule` (index.html:8471)
- `myshiftCompanyScheduleDateKey` (index.html:8478)
- `myshiftCompanyScheduleDefaultRange` (index.html:8482)
- `myshiftCompanyScheduleMoveMonth` (index.html:8493)
- `myshiftCompanyRenderScheduleCalendar` (index.html:8502)
- `myshiftCompanyUpdateScheduleAbsenceWarning` (index.html:8534)
- `myshiftCompanyLoadSchedule` (index.html:8550)
- `myshiftCompanyEditSchedule` (index.html:8650)
- `myshiftCompanyResetScheduleForm` (index.html:8664)
- `myshiftCompanySaveSchedule` (index.html:8673)
- `myshiftCompanyDeleteSchedule` (index.html:8714)

### Dolgozói adatlap

- `myshiftCompanyLoadEmployeeProfile` (index.html:8426)

### JOB FILE és Vault

- `myshiftCompanyJobFileEscape` (index.html:8743)
- `myshiftCompanyJobFileUuid` (index.html:8746)
- `myshiftCompanyJobFileCanManage` (index.html:8751)
- `myshiftCompanyJobFileCanAccessProject` (index.html:8754)
- `myshiftCompanyJobFileCurrentProject` (index.html:8760)
- `myshiftCompanyJobFileSetStatus` (index.html:8763)
- `myshiftCompanyJobFileSelectProject` (index.html:8766)
- `myshiftCompanyJobFileLoad` (index.html:8770)
- `myshiftCompanyJobFileLoadData` (index.html:8785)
- `myshiftCompanyJobFileRender` (index.html:8802)
- `myshiftCompanyJobFileSelectFolder` (index.html:8821)
- `myshiftCompanyJobFileAddFolder` (index.html:8822)
- `myshiftCompanyJobFileDeleteFolder` (index.html:8829)
- `myshiftCompanyJobFileAddNote` (index.html:8835)
- `myshiftCompanyJobFileUpload` (index.html:8845)
- `myshiftCompanyJobFilePreview` (index.html:8866)
- `myshiftCompanyJobFileClosePreview` (index.html:8881)
- `myshiftCompanyJobFileDownload` (index.html:8886)
- `myshiftCompanyJobFileEditNote` (index.html:8903)
- `myshiftCompanyJobFileDelete` (index.html:8918)
- `myshiftCompanyJobFileOpenProject` (index.html:9052)
- `myshiftCompanyProjectOpenJobFile` (index.html:9054)
- `myshiftCompanyVaultRender` (index.html:9060)
- `myshiftCompanyVaultLoad` (index.html:9080)
- `myshiftCompanyVaultPreview` (index.html:9100)
- `myshiftCompanyVaultDownload` (index.html:9114)

### Céges navigáció és jogosultsági segédek

- `myshiftCompanyEscape` (index.html:6679)
- `myshiftCompanyDateKey` (index.html:7064)
- `myshiftCompanyIsValidDateKey` (index.html:7067)
- `myshiftCompanyCanManageWorkGroups` (index.html:7518)
- `myshiftCompanyCanViewWorkGroups` (index.html:7523)
- `myshiftCompanyCanManagePayroll` (index.html:7889)
- `myshiftCompanyCanViewPayroll` (index.html:7890)
- `myshiftCompanyDriveDateKey` (index.html:8042)
- `myshiftCompanyDriveEscape` (index.html:8043)
- `myshiftCompanyCanManageVehicles` (index.html:8203)
- `myshiftCompanyInspectionStage` (index.html:8206)
- `myshiftCompanyCanManageShiftSchedule` (index.html:8471)
- `myshiftCompanyScheduleDateKey` (index.html:8478)
- `myshiftCompanyCanViewInspectionDashboard` (index.html:8721)
- `myshiftCompanyOpenHomeQuickPanel` (index.html:8725)
- `myshiftCompanyJobFileEscape` (index.html:8743)
- `myshiftCompanyJobFileCanManage` (index.html:8751)
- `myshiftCompanyShowPage` (index.html:9125)
- `myshiftCompanyCanViewAudit` (index.html:9264)
- `myshiftCompanyCanViewWorkEntries` (index.html:9265)
- `myshiftCompanyCanManageApproval` (index.html:9279)
- `myshiftCompanyCanManageMembers` (index.html:9284)

### Egyéb céges segédfüggvények

- `myshiftCompanySetWorkApprovalRequired` (index.html:6720)
- `myshiftCompanyLoadWorkEntries` (index.html:7266)
- `myshiftCompanyRequestEntryEdit` (index.html:7421)

