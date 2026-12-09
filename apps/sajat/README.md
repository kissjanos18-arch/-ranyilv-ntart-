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


## Személyes adatok és fiókváltás – forráskód-audit (30.1.17)

- A személyes felhőszinkron a `myshift_local_owner_v1` helyi tulajdonosjelzővel köti az eszközön lévő személyes adatkészletet egy felhasználói azonosítóhoz.
- Ha másik felhasználó jelentkezik be, a szinkron ellenőrzi a helyi tulajdonost. Eltérő tulajdonos esetén nem tölti fel automatikusan a korábbi fiók helyi adatait; megerősítési/egyeztetési folyamatot kér.
- A hálózati szinkronműveletek a felhasználói azonosítót és a szinkron-generációt is ellenőrzik a válasz feldolgozása előtt, így egy korábbi fiókhoz indított késői válasz nem folytathatja az új fiók szinkronját.
- Kijelentkezéskor a függő mentési/újrapróbálkozási és polling feladatok leállnak, a felhőszinkron állapota ürül; a helyi személyes adatok szándékosan megmaradnak.
- A jelenlegi modell egy helyi személyes adatkészletet tart fenn böngészőprofilonként, nem külön helyi adatkészletet minden bejelentkezési fiókhoz. Több fiók váltogatásakor ezért a felhasználó által megerősített adatátvételi/egyeztetési folyamat szükséges.

**Ellenőrzési korlát:** ez forráskód-audit, nem böngészős többfiókos teszt. A fiókváltás, a megszakított hálózati kérés és a későn visszaérkező válasz tesztje a végső regressziós kör része.
