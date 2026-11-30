# MYSHIFT

**Saját munkaidő-, vezetési és munkanapló egy helyen.**

A MYSHIFT egy magyar nyelvű, böngészőben és telepíthető PWA-ként használható személyes nyilvántartó alkalmazás. A célja, hogy a munkaidő, a havi kimutatások, a vezetési napló és a kapcsolódó személyes beállítások egyetlen felületen legyenek kezelhetők.

## Fő funkciók

- **Munkaidő-nyilvántartás:** napi bejegyzések, munkakategóriák, szünetek, munkahelyek és projektek.
- **Naptár és összesítések:** havi és éves áttekintés, munkaórák, túlórák, szabadság és betegszabadság követése.
- **Bérkimutatás:** beállítható órabér és pótlékok, részletes havi kimutatások és PDF-export.
- **Vezetési napló:** kézi kilométer- és időadatok, opcionális GPS-útvonalrögzítés.
- **Munkába járás:** beállítható távolság és térítési díj.
- **Projektek és GARAGE:** projektek, munkahelyek és saját járművek nyilvántartása.
- **Biztonsági mentés:** JSON-adatok exportálása és visszaállítása.
- **Eszközök közötti szinkron:** külön MYSHIFT-fiókkal a felhasználó saját adatai több eszköz között szinkronizálhatók.
- **Telepíthető PWA és offline használat:** az alkalmazás alapvető, helyben tárolt funkciói internetkapcsolat nélkül is használhatók.

## Használat

Nyisd meg az alkalmazást:

**[MYSHIFT megnyitása](https://kissjanos18-arch.github.io/-ranyilv-ntart-/)**

iPhone-on vagy más támogatott eszközön a böngésző „Hozzáadás a főképernyőhöz” / telepítés lehetőségével alkalmazásként is elindítható.

### Helyi adatok és felhőszinkron

- Bejelentkezés nélkül a bejegyzések az adott böngészőben/eszközön tárolódnak.
- A felhőszinkron használatához MYSHIFT-fiók szükséges.
- A fiók a Beállítások / MYSHIFT CLOUD résznél véglegesen törölhető; a felhőadatok törlése a szerveroldali fióktörlési funkció telepítését igényli.
- Bejelentkezés után a munkaidő-, vezetési, projekt-, beállítás- és járműadatok a felhasználói fiókhoz tartozó felhőrekordba kerülhetnek.
- A helyi és felhőadatok közötti eltérésnél az alkalmazás konfliktuskezelést kérhet.
- Az offline használat nem jelenti azt, hogy a felhőszinkron vagy a térképszolgáltatások internet nélkül is működnek.

**Fontos:** az alkalmazás nem helyettesíti a munkáltató hivatalos munkaidő-nyilvántartását, bérszámfejtését, könyvelési vagy jogi tanácsadását. A kimutatások a felhasználó által megadott adatokból és beállításokból készülnek; azok pontosságát ellenőrizni kell.

## Adatvédelem

Az adatkezelés részleteit az [Adatkezelési tájékoztató](ADATVEDELMI_TAJEKOZTATO.md) tartalmazza.

**Kiadás előtti megjegyzés:** a tájékoztató jelenlegi változata tervezet. A közzététel előtt ki kell tölteni az adatkezelő hivatalos adatait és elérhetőségét, valamint véglegesíteni kell a megőrzési és törlési eljárást.

## Technológia

- HTML, CSS és JavaScript
- Progressive Web App (PWA) és Service Worker
- Supabase Auth és PostgreSQL-alapú felhőadat-tárolás
- Leaflet és OpenStreetMap térképek

## Hibajelzés és fejlesztési javaslat

Hiba vagy fejlesztési ötlet esetén a GitHub repository **Issues** részében lehet bejelentést nyitni. Ne küldj be jelszót, hozzáférési kulcsot, személyes munkaidő-adatot vagy GPS-útvonalat tartalmazó képernyőképet.

---
MYSHIFT · Saját munkaidő és munkanapló
