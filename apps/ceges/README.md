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

## Még nincs bekötve

- A céges hitelesítés és szervezeti tagság betöltése.
- A céges JavaScript-modul betöltése és a közös Auth/Supabase runtime kapcsolata.
- A céges panelek és navigáció teljes HTML-struktúrája.
- A szerveroldali szerepkör-ellenőrzésekhez kötött képernyő- és műveletengedélyezés.

A jelenlegi `index.html` szándékosan csak fejlesztési keret. Nem kér be bejelentkezési adatot és nem végez céges adatbázis-műveletet, ezért nem tekinthető kiadásra kész alkalmazásnak.

A JavaScript függőségi térképei:
- `docs/MYSHIFT_CEGES_JS_LEVALASZTASI_TERV.md` – közös runtime és modulhatárok.
- `docs/MYSHIFT_CEGES_DOM_FUGGOSEGI_LELTAR.md` – a céges JavaScript által igényelt állapot és DOM-azonosítók.

A szerveroldali tagság-, szerepkör- és RLS-ellenőrzéseket meg kell őrizni. A SAJÁT PWA személyes adatkezelése és a közös Supabase/Auth infrastruktúra nem sérülhet.
