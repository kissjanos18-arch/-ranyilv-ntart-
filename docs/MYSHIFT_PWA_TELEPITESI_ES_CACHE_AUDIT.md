# MYSHIFT – három PWA telepítési és gyorsítótár-audit

Állapot: 30.1.14 – forráskód-ellenőrzés a `architecture/three-app-separation-plan` ágon.

## 1. Külön telepítési belépési pontok

| Alkalmazás | Belépési útvonal | Manifest | Service Worker |
|---|---|---|---|
| SAJÁT | `/apps/sajat/index.html` | `/apps/sajat/manifest.webmanifest` | `/apps/sajat/service-worker.js` |
| CÉGES | `/apps/ceges/index.html` | `/apps/ceges/manifest.webmanifest` | `/apps/ceges/service-worker.js` |
| KÖZPONTI | `/apps/kozponti/index.html` | `/apps/kozponti/manifest.webmanifest` | `/apps/kozponti/service-worker.js` |

Mindhárom manifest JSON-ként érvényes. Mindegyik `id`, `start_url` és `scope` értéke relatív (`./` illetve `./index.html`), így a manifest saját könyvtárához oldódik fel. A három telepítési azonosító ezért külön útvonalra mutat.

## 2. Service Worker-határok

| Alkalmazás | Scope | Cache-prefix | Forrásban rögzített verzió |
|---|---|---|---|
| SAJÁT | saját `/apps/sajat/` könyvtár | `myshift-sajat-pwa-` | `v101` |
| CÉGES | saját `/apps/ceges/` könyvtár | `myshift-ceges-pwa-` | `v28` |
| KÖZPONTI | saját `/apps/kozponti/` könyvtár | `myshift-kozponti-pwa-` | `v18` |

Mindegyik Service Worker csak a saját prefixével kezdődő korábbi cache-verziókat törli. A másik két alkalmazás cache-eit nem törli.

## 3. Előtöltési függőségek

- SAJÁT: saját HTML, manifest, ikonok, loading asset, közös runtime és személyes cloud-sync engine.
- CÉGES: saját HTML, különálló céges munkaterület HTML, céges JS/CSS, manifest, ikonok, közös runtime és DOM helper.
- KÖZPONTI: saját HTML/CSS, manifest, ikonok és közös runtime.

A CÉGES belépési oldal a `company-workspace.html` fájlt dinamikusan tölti be, majd a `company.js` modult. Mindkettő szerepel a CÉGES előtöltési listájában. A SAJÁT oldal a közös runtime és a személyes szinkronmotort a HTML-ben tölti be; mindkettő szerepel a SAJÁT előtöltési listában.

## 4. Korlátok és nyitott ellenőrzések

1. A külön Service Worker-scope és cache-prefix a PWA-k gyorsítótárait választja szét, de nem választja szét a localStorage- és IndexedDB-tárhelyet. Az azonos originen futó alkalmazások böngészőszinten továbbra is ugyanahhoz az origin-tárhelyhez férhetnek hozzá.
2. A közös runtime szándékosan közös infrastruktúra; az Auth-session alkalmazások közötti megosztása a közös origin miatt lehetséges. Az alkalmazásszintű hozzáférés-ellenőrzést és a szerveroldali RLS-védelmet ettől függetlenül fenn kell tartani.
3. A Service Worker előtöltési lista forráskód alapján ellenőrzött, de ez nem helyettesíti a böngészős telepítési, frissítési és offline futásidejű próbát.
4. A külső CDN-függőségek (Supabase JS, Leaflet) első betöltése internetkapcsolatot igényelhet. A Service Worker csak a ténylegesen kért, támogatott CDN-erőforrásokat tudja később cache-elni.
5. A GitHub Pages alatti útvonalak forráskód szerinti feloldása ellenőrizhető; a három külön PWA telepítését tényleges iPhone/Mac böngészőben a végső regressziós körben kell igazolni.

## 5. Döntés

A jelenlegi manifest- és Service Worker-struktúra megfelelő alapot ad a három külön PWA telepítéséhez és külön gyorsítótárazásához. Ezen a ponton nem indokolt a manifestek vagy Service Worker-scope-ok átírása. A következő érdemi architekturális feladat a közös Auth-session határainak és a SAJÁT PWA személyes adatbetöltési útvonalának további auditja.

Ebben az auditban nem történt adatmozgatás, adatbázis-módosítás vagy éles telepítés.

## 6. Alkalmazásonként elkülönített Supabase Auth-tároló (frissített forráskód-állapot)

Az `apps/shared/runtime.js` továbbra is a közös Auth-infrastruktúra és az egyetlen Supabase klienskonstrukció helye, de a kliens Auth-tárolókulcsa az alkalmazásazonosító alapján különül el:

- SAJÁT: a Supabase JS alapértelmezett projektkulcsát használja, a korábbi személyes munkamenet-folytonosság megőrzésére.
- CÉGES: `myshift-company-auth-token`.
- KÖZPONTI: `myshift-central-auth-token`.

A runtime pontosan egy `myshift-app-sajat`, `myshift-app-ceges` vagy `myshift-app-kozponti` HTML-azonosítót követel meg; hiányzó vagy többes alkalmazásazonosító esetén nem hoz létre Supabase klienst. A CÉGES és KÖZPONTI külön kulcsai megakadályozzák, hogy ugyanazon origin alatt egymás frissítési tokenjeit írják felül. A közös Auth runtime csak az identitás- és session-életciklust kezeli; nem tartalmaz céges vagy platform-admin adatlekérdezést/jogosultságot.

Ennek következményei:

- A három PWA külön Auth-sessiont tárolhat ugyanabban a böngészőprofilban; a bejelentkezés és kijelentkezés nem tekinthető automatikusan közösnek.
- A SAJÁT meglévő, alapértelmezett Supabase Auth-kulcsa változatlan maradt.
- A CÉGES aktív szervezeti tagságot, a KÖZPONTI külön platform-admin jogosultságot ellenőriz; a külön Auth-kulcs önmagában nem ad jogosultságot.
- Az adat-hozzáférést minden esetben a Supabase RLS/RPC/Edge Function szerveroldali szabályai védik; a külön útvonal, CSS, cache vagy Auth-kulcs nem helyettesíti ezeket.

A `apps/shared/runtime-boundary.test.js` teszt mindhárom alkalmazás kulcsát és a hibás/hiányzó app-identitás fail-closed viselkedését ellenőrzi. Ez forráskód- és unit teszt; a valós fiókos be-/kijelentkezési, tokenfrissítési és fiókváltási próbák továbbra is kiadási kapuk.

## 7. A régi gyökér Service Worker és az önálló PWA-k útvonalai

A gyökér `service-worker.js` továbbra is a régi, kompatibilitási belépési pontot szolgálja ki a saját `myshift-pwa-` cache-prefixével. A 2026-12-10-i szétválasztási javítás óta a gyökér worker kifejezetten kihagyja az alábbi önálló útvonalakat: `/apps/sajat/`, `/apps/ceges/`, `/apps/kozponti/`. Ezeket kizárólag a saját, szűkebb scope-ú Service Workerük kezelheti.

A kizárás a navigációkra és az alkalmazásfájlokra is érvényes; a gyökér worker nem cache-eli és nem szolgálja ki az új PWA-k kéréseit. Az automatikus `apps/root-service-worker-boundary.test.js` teszt mindhárom útvonalra ellenőrzi ezt, és azt is, hogy a gyökér PWA saját navigációja és erőforrásai továbbra is a régi worker hatókörében maradnak.

Ez a módosítás nem távolítja el a régi gyökéralkalmazást, nem törli a régi cache-eket, és nem helyettesíti a korábbi telepített iOS/macOS PWA-k ellenőrzött átállítását. A gyökér belépési pont biztonságos kivezetése továbbra is külön, későbbi migrációs feladat.

