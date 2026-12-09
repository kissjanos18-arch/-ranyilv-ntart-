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
| SAJÁT | saját `/apps/sajat/` könyvtár | `myshift-sajat-pwa-` | `v3` |
| CÉGES | saját `/apps/ceges/` könyvtár | `myshift-ceges-pwa-` | `v3` |
| KÖZPONTI | saját `/apps/kozponti/` könyvtár | `myshift-kozponti-pwa-` | `v3` |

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

## 6. Közös Auth-session – tudatos közös infrastruktúra (30.1.15)

Az `apps/shared/runtime.js` egyetlen Supabase klienst hoz létre az adott böngészőoldalhoz. A Supabase JS alapértelmezett Auth-tárolókulcsát használja, ezért ugyanazon Supabase-projekt és origin mellett a három PWA ugyanazt a bejelentkezési munkamenetet látja.

Ennek következményei:

- A felhasználónak nem kell három külön MYSHIFT-fiókot fenntartania.
- Ha ugyanabban a böngészőprofilban az egyik PWA kijelentkezik, a közös Supabase-session megszűnik, így a másik két PWA is kijelentkezett állapotot fog látni.
- A közös session önmagában nem ad céges vagy platform-admin jogosultságot. A CÉGES alkalmazásnak továbbra is aktív szervezeti tagságot, a KÖZPONTI alkalmazásnak külön platform-admin jogosultságot kell ellenőriznie.
- Az adat-hozzáférést minden esetben a Supabase RLS/RPC/Edge Function szerveroldali szabályai védik; a PWA-k külön útvonalai, CSS-ei vagy helyi kulcsai nem helyettesítik ezeket.

**Döntés:** a közös Auth-session jelenleg a jóváhagyott közös identitásmodell része, ezért nem választjuk szét három külön Supabase Auth-tárolóra. A munkamenet megosztását a három PWA közötti tervezett viselkedésként kell tesztelni, különösen a be- és kijelentkezésnél, fiókváltásnál és lejárt session esetén.

