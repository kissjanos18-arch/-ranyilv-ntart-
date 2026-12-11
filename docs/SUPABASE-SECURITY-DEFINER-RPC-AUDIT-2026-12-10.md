# MYSHIFT SECURITY DEFINER RPC audit – 2026-12-10 kiegészítés

Ez a dokumentum a `SUPABASE-READONLY-SECURITY-AUDIT-2026-12-10.md` folytatása. Kizárólag read-only SQL katalógus- és függvénydefiníció-lekérdezések történtek a `xhyhubjhpcnhnolbeguj` projektben. Sem adat, séma, policy, grant, sem konfiguráció nem változott.

## 1. A 47 publikus authenticated RPC áttekintése

A `public` sémában a korábbi leltárban szereplő 47 SECURITY DEFINER függvény mindegyikét név, argumentum, tulajdonos, EXECUTE-jogosultság, `proconfig` és definíció alapján csoportosítottam.

Megfigyelések:

- Mind a 47 függvény explicit `search_path = ''` beállítást használ.
- A lekérdezés szerint egyiknél sincs `anon EXECUTE`; az authenticated EXECUTE jogosultság megléte önmagában nem jelent jogosultság-ellenőrzés nélküli hozzáférést.
- Nem találtam olyan függvényt, amelynél a definícióban ne lenne közvetlen `auth.uid()` ellenőrzés vagy platform-/szervezet-/projektjogosultsági helper. A platformadmin RPC-k egy része a `myshift_is_platform_admin()` helperen keresztül kapja a kaput.
- A dinamikus SQL-t használó két kiemelt backup függvény:
  - `myshift_platform_export_organization_backup`: a feldolgozott táblanevek explicit, fix allowlistből származnak; az értékek paraméterezettek, a meghívók `token_hash` mezője nem kerül exportba.
  - `myshift_platform_analyze_organization_backup_restore`: ugyancsak explicit táblalistát használ, a séma- és oszlopneveket katalógusból ellenőrzi, és az adatokhoz kötött paramétereket használ. Ez előkészítő/elemző művelet; nem maga hajtja végre a visszaállítást.
- A tényleges visszaállítás külön `myshift_platform_restore_organization_backup` RPC-n keresztül, platformadmin ellenőrzéssel és a privát, zárolt restore-rutinnal történik.

## 2. Adat-hozzáférési csoportok

### Platformadmin

A központi dashboard, szervezetlista, felhasználólista, szervezeti taglista, auditnézet, backup export/validálás/restore és szerepkörmódosító függvények a `myshift_is_platform_admin()` ellenőrzéshez kötöttek. A platformadmin táblák továbbra sem olvashatók közvetlen kliensoldali táblajoggal.

### Céges tag- és munkacsoport-adatok

- `myshift_company_members_overview`: aktív, az adott szervezethez tartozó céges admin/vezetői jogosultságot ellenőriz, és csak utána adja vissza a tagok e-mail-címét, szerepkörét és engedélyeit.
- `myshift_company_project_member_options`: aktív projektfelelősi tagságot követel meg az adott szervezetben.
- `myshift_company_work_groups_overview`: a munkacsoportok megtekintését a `myshift_can_view_work_groups` helper korlátozza.
- `myshift_company_work_scope_members`: a hívó aktív tagságát ellenőrzi, majd a vezetői/adminisztrátori, csoportvezetői vagy projektvezetői hatókör szerint szűri a tagokat. A szélesebb teljes céges lista adminisztratív szerepkörökhöz kötött.
- A munkacsoport létrehozása, átnevezése, törlése és taghoz rendelése a `myshift_can_manage_work_groups` helperen keresztül ellenőrzi a cégvezetői/céges admin jogosultságot, továbbá ellenőrzi a célcsoport szervezeti egyezését.

### Saját munkaidő és jóváhagyás

- `myshift_get_own_work_entry_note` kizárólag a bejelentkezett felhasználó saját bejegyzésének megjegyzését adja vissza.
- `myshift_request_work_entry_edit` a bejegyzés tulajdonosát és aktív cégtagságát ellenőrzi, továbbá csak már jóváhagyott bejegyzéshez enged kérelmet.
- A jóváhagyó RPC-k tiltják a saját bejegyzés jóváhagyását, kizárják az irodai ügyintéző szerepkört a döntésből, és cégvezetői/céges adminisztrátori/csoportvezetői/projektvezetői jogosultságot követelnek.
- A béradat-mentés a cégvezetői jogosultságot és a célfelhasználó aktív tagságát külön ellenőrzi, és numerikus tartományellenőrzést végez.

### Értesítések

Az értesítés-létrehozó RPC aktív szervezeti tagságot és vezetői/adminisztrátori jogosultságot ellenőriz mind a küldőnél, mind a címzettnél; korlátozza a batch méretét és a szövegmezők hosszát. A törlő RPC-k a bejelentkezett címzett saját értesítéseire korlátozódnak.

## 3. Eredmény és korlátok

A mostani read-only felülvizsgálatban **nem azonosítottam bizonyított, közvetlen jogosultság-megkerülést** a 47 függvény között. Ez nem helyettesíti a valós, különböző szerepkörű tesztfiókokkal végzett negatív integrációs teszteket, és nem bizonyítja a teljes alkalmazás végponttól végpontig tartó izolációját.

A dinamikus backup SQL-nél az allowlist és paraméterezés pozitív jel; a tényleges restore tranzakciós és trigger-viselkedésének külön, tesztkörnyezetes vizsgálata továbbra is szükséges. A PostgREST `db_pre_request` hook tényleges projektkonfigurációja és a korábban jelzett Auth leaked-password védelem továbbra is külön ellenőrzési feladat.

## 4. Következő lépések

1. A PostgREST pre-request hook tényleges dashboard/API-konfigurációjának ellenőrzése.
2. Az Auth compromised-password protection beállításának ellenőrzése; módosítás csak külön jóváhagyással.
3. A backup/restore útvonalak tesztkörnyezeti negatív tesztjei, különösen hibás szervezeti azonosító, hiányos FK-k, duplikált kulcsok és megszakított visszaállítás esetén.
4. A JOB FILE migration tracking drift kontrollált repository/live-schema összehasonlítása.
5. A SAJÁT alkalmazás tárhely-névterezése csak teljes kulcsleltár, owner-bound migráció, restore és rollback megvalósítása után.

**Biztonsági megjegyzés:** a SAJÁT IndexedDB migráció fail-closed védelme változatlanul szükséges. A három PWA path-alapú kiszolgálása önmagában nem origin-szintű adattárolási izoláció. Ezen audit eredménye nem indokolja sem a migrációs guard eltávolítását, sem a PR merge-elését.
