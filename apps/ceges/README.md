# MYSHIFT CÉGES

Önálló céges PWA célkönyvtár.

## Elkészült alkalmazáskeret

- `index.html`: külön céges belépési oldal.
- `company.css`: a céges megjelenési réteg, beleértve a leválasztott céges naptárstílust.
- `company-workspace.html`: az eredeti céges munkaterület HTML-részének különálló, még nem aktivált kivonata; a céges runtime bekötése előtt a régi inline eseménykezelőket és DOM-függőségeket ellenőrizni kell.
- `company.js`: 174 céges függvény és a hozzájuk tartozó állapot különálló, klasszikus JavaScript-fájlba emelt kivonata. Még nincs betöltve, és az eredeti SAJÁT forrásból sem távolítottuk el.
- `manifest.webmanifest`: saját alkalmazásnév, ikon, scope és start URL.
- `service-worker.js`: külön `myshift-ceges-pwa-` cache-prefix.
- `myshift-icon.svg`, `myshift-logo.svg`, `myshift-loading.svg`: önállóan kiszolgált arculati eszközök.

## Már bekötött alapfolyamatok

- `index.html` betölti a `company-workspace.html` céges HTML-részét, majd klasszikus scriptként a `company.js` modult.
- A közös `apps/shared/runtime.js` kezeli a Supabase sessiont; a `apps/shared/dom.js` biztosítja a közös DOM- és lapozott lekérdezési segédet.
- Céges e-mail/jelszó belépés, fióklétrehozás és kijelentkezés külön felületen.
- Belépés után az aktív `organization_members` tagságok és a hozzájuk látható `organizations` rekordok betöltődnek; több szervezet esetén választó jelenik meg.
- A platform-admin állapot a `myshift_is_platform_admin` RPC-vel külön ellenőrződik.
- A céges meghívó elfogadása a `manage-company-invitation` Edge Functionön keresztül történik; az URL-token csak sikeres elfogadás után kerül eltávolításra.
- A céges tagságot minden szervezetválasztásnál újra ellenőrzi a rendszer, és hiba esetén zártan megtagadja a céges adatnézetet.
- A céges fő navigáció már a különálló HTML-belépési ponton található.

## Még hátralévő munka

- A három PWA közös session-életciklusának és kijelentkezési elvárásainak végleges összehangolása.
- A céges összes oldal, modal, térkép és inline eseménykezelő teljes lefedettségének ellenőrzése.
- A céges CSS teljes átnézése, hogy csak a céges shellre és a céges munkaterületre hasson.
- A platform-admin külön KÖZPONTI PWA-ba történő leválasztása.
- A céges forráskód eltávolítása a SAJÁT PWA-ból csak a külön céges alkalmazás futásidejű ellenőrzése után.

A jelenlegi `index.html` szándékosan csak fejlesztési keret. Nem kér be bejelentkezési adatot és nem végez céges adatbázis-műveletet, ezért nem tekinthető kiadásra kész alkalmazásnak.

A JavaScript függőségi térképei:
- `docs/MYSHIFT_CEGES_JS_LEVALASZTASI_TERV.md` – közös runtime és modulhatárok.
- `docs/MYSHIFT_CEGES_DOM_FUGGOSEGI_LELTAR.md` – a céges JavaScript által igényelt állapot és DOM-azonosítók.

A szerveroldali tagság-, szerepkör- és RLS-ellenőrzéseket meg kell őrizni. A SAJÁT PWA személyes adatkezelése és a közös Supabase/Auth infrastruktúra nem sérülhet.
