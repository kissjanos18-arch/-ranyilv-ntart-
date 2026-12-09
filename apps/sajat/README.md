# MYSHIFT SAJÁT

A SAJÁT PWA külön belépési pontja és telepítési csomagja ebben a könyvtárban található.

## Elkészült leválasztási elemek

- `index.html`: külön SAJÁT belépési oldal, a személyes felület meglévő megjelenésének és funkcióinak alapjával.
- `manifest.webmanifest`: saját alkalmazásnév, ikon, scope és start URL.
- `service-worker.js`: külön `myshift-sajat-pwa-` cache-prefix.
- A céges munkaterület HTML-panelje és a központi adminisztrációs HTML-panelje eltávolítva.
- A munkaterület-választó és a céges értesítési fejlécgomb eltávolítva.
- A 14 személyes navigációs oldal megmaradt.
- A céges meghívás-elfogadás, céges hozzáférés-ellenőrző polling és céges workspace-visszaállítás nem fut a SAJÁT alkalmazásban.
- A meglévő személyes helyi adattárolási kulcsok megmaradtak: `works`, `drives`, `projects`, `settings`, `myshift_garage_vehicles_v1`, valamint a kapcsolódó régi migrációs/archív kulcsok.

## Még szükséges a kiadás előtt

- A közös JavaScriptből a céges és platform-admin funkciómodulok tényleges kiszervezése/kivágása; a jelenlegi HTML-ben ezek egy része még megmaradt, bár a hozzájuk tartozó felületek már nincsenek jelen.
- A közös hitelesítési runtime használata már bekötve van: a SAJÁT PWA a `window.MYSHIFT_RUNTIME` kliensét, `initialize()`, `subscribe()`, `signIn()`, `signUp()`, `resetPasswordForEmail()`, `updateUser()` és `signOut()` műveleteit használja.
- A személyes felhőszinkron a `cloud-sync-engine.js` tiszta adatkezelő modulra támaszkodik, és a közös runtime kliensét használja; a szinkronmotor önmagában nem kezel Auth-sessiont.
- A hitelesítési visszatérési értékek és a személyes felhőszinkron célzott futásidejű ellenőrzése még hátravan.
- JavaScript szintaktikai és böngészős futási ellenőrzés, valamint a személyes funkciók regressziós ellenőrzése.
- A külön domainre költözéskor a böngésző-originhez kötött helyi adatok migrációjának megtervezése.

## Fontos adatmegőrzési megjegyzés

A SAJÁT PWA jelenleg a közös alkalmazás eredeti Supabase projektjéhez és a meglévő személyes felhőadat-táblához kapcsolódik. A külön HTML/PWA önmagában nem jelent külön adatbázist vagy teljes szerveroldali izolációt. A külön domainre költözés a localStorage/IndexedDB tartalmat nem viszi át automatikusan; ehhez külön, ellenőrzött migráció szükséges.

Ez a könyvtár fejlesztési állapotú, nem kiadásra kész. A `main` ágat és az éles PWA-t ez a munka nem módosítja.
