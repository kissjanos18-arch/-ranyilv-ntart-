# MYSHIFT – három önálló PWA szétválasztási terv

## Jóváhagyott cél

A jelenlegi egyetlen MYSHIFT rendszerből három különálló, önállóan telepíthető PWA készül. A mostani személyes alkalmazás teljes kinézete, működése, beállításai és adatai változatlanul megőrzendők.

1. **MYSHIFT SAJÁT** – a jelenlegi személyes alkalmazás teljes funkcionalitásával.
2. **MYSHIFT CÉGES** – a jelenlegi céges modulok: szervezetek, dolgozók, munkacsoportok, szerepkörök, munkaidő/jelenlét, jóváhagyások, projektek, dokumentumok, jelentések és céges adminisztráció.
3. **MYSHIFT KÖZPONTI** – a jelenlegi platform-főadminisztráció: felhasználók, cégek, tagságok, meghívások, platform-adminok, rendszeráttekintés és központi műveletek.

A jóváhagyott telepítési modell: mindhárom PWA ugyanazon GitHub Pages-domain külön útvonaláról nyitható meg és telepíthető. Külön domain vagy aldomain nem követelmény, és nem része ennek a kiadási célnak. Az elkülönítést külön belépési pontok, manifestek, Service Worker-scope-ok és cache-prefixek adják; az azonos origin miatt a localStorage és IndexedDB nem jelent egymástól független böngészőszintű biztonsági határt.

## A jelenlegi kód ellenőrzött állapota

Repository: `kissjanos18-arch/-ranyilv-ntart-`  
Kiinduló ág: `main`

- A fő alkalmazás egyetlen, kb. 1,19 MB-os `index.html` fájlban tartalmazza a három munkaterület felületét és jelentős üzleti logikáját.
- A jelenlegi PWA közös `manifest.webmanifest` és `service-worker.js` fájlt használ.
- A fejlécben közös munkaterület-váltó működik a `personal`, `company` és `platform` környezetekhez.
- A platform-admin láthatóságát a `myshift_is_platform_admin` Supabase RPC ellenőrzi.
- A céges felület szervezeti tagságokat és szervezethez kötött adatokat kezel.
- A személyes és céges/centrális működés jelenleg ugyanabban a dokumentumban van, ezért a felületek elrejtése önmagában nem jelent alkalmazásszintű szétválasztást.

## Funkciók célalkalmazás szerint

### MYSHIFT SAJÁT – változatlanul megőrzendő

- Személyes kezdőlap, navigáció, mobil- és asztali megjelenés
- Munkaidő-bejegyzések, naptár, napi idővonal
- Vezetési napló és összesítések
- GARAGE / személyes járművek
- Havi bérkimutatás és export
- Statisztika és éves áttekintés
- Személyes projektek, térkép és JOB FILE
- Szabadság, betegszabadság és személyes beállítások
- Személyes helyi mentések, felhőszinkron és fiókbeállítások

**Védelmi szabály:** a SAJÁT alkalmazás legyen az első leválasztott cél, és az eredeti felületet, stílust, adatkulcsokat és működést ne tervezzük újra. Adatmozgatás csak visszaállítható, ellenőrzött migrációval történhet.

### MYSHIFT CÉGES

- Céges kezdőlap és navigáció
- Szervezetválasztás, aktív tagság, meghívások
- Dolgozói nyilvántartás, munkaidő és jelenlét
- Munkacsoportok és csoportvezetői jogosultságok
- Jóváhagyások, módosítási kérelmek és auditnapló
- Céges projektek, helyszínek és térkép
- Céges dokumentumok / Vault / JOB FILE
- Céges kimutatások, értesítések és beállítások

A céges adatok szerveroldali szervezet-azonosítóhoz, tagsághoz és RLS-szabályokhoz kötöttek. Ezeket a szétválasztás nem gyengítheti; kliensoldali elrejtés nem tekinthető jogosultságvédelemnek.

### MYSHIFT KÖZPONTI

- Külön platform-admin belépési és jogosultság-ellenőrzési folyamat
- Rendszeráttekintés és központi statisztikák
- Felhasználói nyilvántartás
- Cégek/szervezetek, tagságok és függő meghívások
- Platformszintű főadminisztrátorok
- Központi és céges naplók áttekintése
- Szervezeti mentések és platformszintű műveletek
- Előfizetések és hozzáférések kezelése, a jelenlegi adatmodell feltérképezése után

A platform-főadmin szerepkör elkülönül az öt céges szerepkörtől: Dolgozó, Csoportvezető, Irodai ügyintéző, Cégvezető, Céges rendszergazda.

## Javasolt célstruktúra

```
apps/
  sajat/
    index.html
    manifest.webmanifest
    service-worker.js
  ceges/
    index.html
    manifest.webmanifest
    service-worker.js
  kozponti/
    index.html
    manifest.webmanifest
    service-worker.js
shared/
docs/
```

A tényleges megvalósítás során a közös modulok csak olyan általános infrastruktúrát tartalmazhatnak, amely nem keveri a három alkalmazás állapotát és jogosultságait. Mindhárom PWA külön cache-nevet, Service Workert, manifestet, telepítési azonosítót és alkalmazás-specifikus belépési útvonalat kapjon.

## Kötelező biztonsági és adatmegőrzési feltételek

1. A személyes, céges és platform-admin állapotok ne keveredjenek.
2. A SAJÁT PWA ne töltse be a céges vagy platform-admin paneleket.
3. A CÉGES PWA ne hívjon személyes mentési vagy renderelő függvényeket.
4. A KÖZPONTI PWA ne adjon automatikusan céges tagságot vagy személyes hozzáférést.
5. A szerveroldali RLS- és RPC-jogosultságokat az új belépési pontok mellett is ellenőrizni kell.
6. A helyi tárolókulcsok, IndexedDB, fájlok és mentések megőrzése elsődleges.
7. Nem módosítunk éles Supabase sémát, RLS-policy-t vagy adatot jóváhagyott migrációs terv nélkül.
8. A jelenlegi éles `main` és a működő PWA a fejlesztés során maradjon érintetlen.
9. A teljes tesztkör a funkciófejlesztések végére kerüljön, de minden önálló kiadás előtt minimális build- és betöltési ellenőrzés szükséges.

## Nyitott PR-ok – előzetesen azonosított függőségek

A korábban ellenőrzött PR-listán szereplő #546, #547 és #548 személyes hozzáférési/szinkronvédelmi fejlesztéseket tartalmaz. Ezeket nem szabad automatikusan összeolvasztani vagy eldobni; a tényleges diffet, alapágat, migrációt és függőséget a beépítés előtt ismét ellenőrizni kell. A céges funkciókat érintő régebbi PR-ok szintén külön felülvizsgálatot igényelnek.

## Megvalósítási sorrend

1. Teljes funkció- és adatfolyam-leltár: DOM panelek, navigációk, renderelők, eseménykezelők, tárolók, háttérfolyamatok, Supabase RPC-k és táblák.
2. A nyitott PR-ok függőségi és migrációs térképe.
3. A SAJÁT PWA önálló belépési pontja a jelenlegi felület és adatkezelés megőrzésével.
4. A CÉGES PWA leválasztása külön navigációval és céges adatfolyamokkal.
5. A KÖZPONTI PWA leválasztása külön platform-admin jogosultság-ellenőrzéssel.
6. Külön manifest, Service Worker, cache, asset-útvonal és telepítési azonosító mindhárom PWA-hoz.
7. Helyi adatok, mentések és felhőszinkron kompatibilitásának ellenőrzése.
8. A fejlesztési sorozat végén teljes többfiókos, több szerepkörös, mobil Safari, asztali, offline/cache és adatbiztonsági teszt.

## E dokumentum hatóköre

Ez a dokumentum kizárólag a jóváhagyott célokat és a szétválasztás tervét rögzíti. Nem módosít éles alkalmazáskódot, adatbázist, RLS-szabályt vagy felhasználói adatot.
