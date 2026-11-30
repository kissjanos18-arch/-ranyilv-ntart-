# MYSHIFT – Adatkezelési tájékoztató

<small>**Közzététel előtti tervezet – kitöltés és jogi ellenőrzés szükséges.**  
Verzió: 0.1 · Utolsó frissítés: 2026. november 30.</small>

> Ez a dokumentum a jelenlegi alkalmazáskód és az ismert szolgáltatási felépítés alapján készült tájékoztató-tervezet, nem jogi szakvélemény. A szögletes zárójelben szereplő adatokat a végleges közzététel előtt ki kell tölteni. A tájékoztató csak az adatkezelő és a szolgáltatók adatainak ellenőrzése után tekinthető közzétételre késznek.

## 1. Az adatkezelő

- Adatkezelő típusa: **magánszemély**
- Adatkezelő teljes neve: **[KITÖLTENDŐ – a közzététel előtt megadandó teljes név]**
- Levelezési cím: **[KITÖLTENDŐ – a közzététel előtt megadandó cím]**
- Kapcsolattartási e-mail-cím: **[KÉSŐBB LÉTREHOZANDÓ – külön MYSHIFT e-mail-cím]**
- Egyéb elérhetőség: **[OPCIONÁLIS]**

Az adatkezelő magánszemély. A teljes nevet, a kapcsolattartásra alkalmas címet és a külön MYSHIFT e-mail-címet a szolgáltatás végleges közzététele előtt kell megadni.

## 2. A tájékoztató hatálya

A tájékoztató a MYSHIFT webes alkalmazásra és telepíthető PWA-változatára vonatkozik. A MYSHIFT munkaidő-, vezetési, projekt-, jármű- és kapcsolódó személyes nyilvántartás vezetését teszi lehetővé.

## 3. Milyen adatokat kezelhet az alkalmazás?

A felhasználó által használt funkcióktól függően az alábbi adatok kerülhetnek kezelésre:

- **Fiókadatok:** e-mail-cím, a hitelesítéshez szükséges jelszókezelési adatok és a szolgáltató által létrehozott felhasználói azonosító. A jelszó hitelesítése a Supabase Auth szolgáltatáson keresztül történik; a MYSHIFT alkalmazás nem jeleníti meg és nem tárolja a jelszót saját munkaidő-adatként.
- **Munkaidőadatok:** dátum, munkakategória, kezdési és befejezési idő, szünet, tervezett óraszám, munkahely/projekt, megjegyzések, szabadság- és betegszabadság-adatok.
- **Bér- és beállításadatok:** a felhasználó által megadott órabér, pótlékok, szabadságkeret, munkába járási távolság és térítési díj, kilométerdíj, emlékeztető-beállítások.
- **Vezetési adatok:** dátum, kilométer, indulási és érkezési idő, megjegyzés, kiválasztott jármű vagy projekt.
- **GPS-adatok – csak a GPS-funkció használatakor:** a készülék által szolgáltatott földrajzi koordináták, rögzítési időpontok és pontossági adatok. A rögzített útvonal a vezetési napló részeként menthető.
- **Projekt- és járműadatok:** projektnevek, munkahelyi adatok, valamint a felhasználó által rögzített járműadatok.

A felhasználó felel azért, hogy csak olyan személyes vagy más bizalmas adatot rögzítsen, amelynek kezelésére megfelelő jogosultsága van.

## 4. Az adatkezelés céljai

Az adatok kezelése az alábbi célokat szolgálja:

1. a munkaidő és a távollétek nyilvántartása;
2. havi és éves összesítések, valamint bérjellegű kalkulációk készítése;
3. vezetési napló és – külön engedéllyel – GPS-útvonal rögzítése;
4. projektek, munkahelyek és járművek nyilvántartása;
5. biztonsági mentés és adatok visszaállítása;
6. a felhasználó által kezdeményezett fiók-hitelesítés és eszközök közötti felhőszinkron;
7. a felhasználó által engedélyezett helyi emlékeztetők megjelenítése.

## 5. Helyi tárolás és felhőszinkron

### Helyi tárolás

Bejelentkezés nélkül a munkaidő-, vezetési-, projekt-, beállítás- és járműadatok a használt böngésző helyi tárolójában (localStorage) maradnak. Ezek az adatok nem kerülnek automatikusan a felhőbe pusztán attól, hogy a felhasználó megnyitja az alkalmazást.

A böngészőadatok törlése, az alkalmazás eltávolítása vagy az eszköz elvesztése a helyben tárolt adatok elvesztését okozhatja. Ezért javasolt rendszeres JSON biztonsági mentést készíteni.

### Felhőszinkron

A felhőszinkron csak MYSHIFT-fiók használatakor működik. Bejelentkezés után az alkalmazás a felhasználói fiókhoz tartozó rekordban tárolhatja a munkaidő-, vezetési-, projekt-, beállítás- és járműadatokat. A szinkron célja, hogy a felhasználó saját adatai több eszköz között elérhetők legyenek.

A felhőadatokhoz való hozzáférést az adatbázis sor-szintű jogosultsági szabályai (Row Level Security, RLS) korlátozzák a hitelesített felhasználó saját azonosítójához tartozó rekordra. Ez technikai védelmi intézkedés; önmagában nem jelent teljes körű biztonsági garanciát.

A felhőszinkron internetkapcsolatot igényel. A kijelentkezés nem törli automatikusan a készüléken korábban elmentett helyi adatokat.

## 6. Igénybe vett külső szolgáltatók

A MYSHIFT működéséhez a jelenlegi technikai felépítés alapján az alábbi külső szolgáltatások kapcsolódhatnak be:

- **GitHub Pages (GitHub):** az alkalmazás webes fájljainak kiszolgálása.
- **Supabase:** fiók-hitelesítés és felhőadat-tárolás. A MYSHIFT Supabase-projektje az Európai Unióban, Frankfurt régióban található.
- **OpenStreetMap:** térképcsempék megjelenítése. A térkép használatakor a szolgáltató a szokásos hálózati adatokat, például az IP-címet és a kért térképcsempék adatait megkaphatja.
- **Nominatim / OpenStreetMap kereső:** ha a felhasználó hely- vagy címkeresést indít, a keresett kifejezés továbbításra kerülhet a keresőszolgáltatáshoz.
- **Külső tartalomszolgáltató hálózatok (CDN-ek):** az alkalmazás egyes könyvtárai a unpkg, jsDelivr és cdnjs szolgáltatásain keresztül töltődhetnek be. Ezek a szolgáltatók a letöltés során szokásos technikai adatokat, például IP-címet kaphatnak.

A szolgáltatók saját adatkezelési feltételei és adatvédelmi tájékoztatói is irányadók lehetnek. A szolgáltatói lista és az adatfeldolgozói szerződések végleges ellenőrzése közzététel előtt szükséges.

## 7. GPS és helymeghatározás

A GPS-rögzítés nem folyamatosan, háttérben történő helymeghatározásként működik: a felhasználónak kell elindítania a vezetési útvonal rögzítését, és a böngésző/készülék helymeghatározási engedélye is szükséges.

A rögzített útvonal pontjai a vezetési naplóba menthetők, és bejelentkezett felhőszinkron esetén a vezetési adatok részeként a felhőbe is továbbítódhatnak. A GPS-engedély a készülék vagy böngésző beállításaiban visszavonható.

## 8. Értesítések

A felhasználó engedélyezhet böngészőértesítéseket munkaidő-rögzítési emlékeztető céljából. Az értesítés engedélyezése a böngésző/készülék engedélyétől függ. A jelenlegi alkalmazásban az emlékeztető beállítása és az utolsó emlékeztető dátuma helyben tárolódik.

## 9. Adatmegőrzés és törlés

- A helyi adatok addig maradnak a böngésző tárolójában, amíg a felhasználó vagy a böngésző azokat nem törli.
- A felhőben tárolt adatok a MYSHIFT-fiókhoz kapcsolódnak.
- A szolgáltatás jelenlegi felületén elérhető kijelentkezés nem azonos a fiók vagy a felhőadatok törlésével.
- A bejelentkezett felhasználó a Beállítások / MYSHIFT CLOUD résznél kezdeményezheti fiókja végleges törlését. A művelet külön megerősítést kér, majd szerveroldali funkció törli a Supabase-hitelesítési fiókot; az adatbázis idegen kulcsának kaszkád törlése eltávolítja a hozzá tartozó MYSHIFT-felhőrekordot is.
- A törlési felületen külön választható, hogy az aktuális eszköz helyi adatai is törlődjenek-e. Más eszközök böngészőjében tárolt helyi adatok nem törlődnek automatikusan; azokat külön kell eltávolítani.
- A fióktörlés végleges és nem visszavonható. A művelet előtt javasolt JSON biztonsági mentést készíteni, ha az adatok később még szükségesek lehetnek.
- A fióktörlési funkció csak a Supabase Edge Function telepítése és ellenőrzése után használható.

A felhasználó a helyi adatairól biztonsági mentést készíthet. A mentésfájl saját eszközön történő tárolásáért és védelméért a felhasználó felel.

## 10. Adatbiztonság

A MYSHIFT helyi tárolást, hitelesített felhőkapcsolatot és adatbázis-szintű hozzáférés-korlátozást alkalmaz. A felhasználónak javasolt erős, egyedi jelszót használnia, készülékét képernyőzárral védenie, és biztonsági mentéseit bizalmasan kezelnie.

Az internetes szolgáltatások használata során teljes kockázatmentesség nem garantálható. A felhasználó ne ossza meg másokkal a belépési adatait, és ne tegyen közzé bizalmas munkaidő-, bér- vagy GPS-adatokat.

## 11. Az érintettek jogai

Az alkalmazás felhasználóját az alkalmazandó adatvédelmi jogszabályok – különösen a GDPR – alapján megillethetik többek között az alábbi jogok:

- tájékoztatást kérhet a személyes adatai kezeléséről;
- hozzáférést kérhet a kezelt adatokhoz;
- kérheti a pontatlan adatok helyesbítését;
- a jogszabályi feltételek fennállása esetén kérheti az adatok törlését vagy kezelésük korlátozását;
- tiltakozhat az olyan adatkezelés ellen, amelynél erre jogszabály alapján lehetősége van;
- jogosult lehet adathordozhatóságra;
- panaszt tehet a felügyeleti hatóságnál.

A kérelmeket az adatkezelő fenti kapcsolattartási e-mail-címére lehet benyújtani: **[KITÖLTENDŐ E-MAIL-CÍM]**.

Magyarországon az adatvédelmi felügyeleti hatóság a Nemzeti Adatvédelmi és Információszabadság Hatóság (NAIH). A hatóság aktuális elérhetősége a [NAIH hivatalos honlapján](https://www.naih.hu/) található.

## 12. A tájékoztató módosítása

Az adatkezelő a tájékoztatót a szolgáltatás működésének vagy az adatkezelésnek a változása esetén módosíthatja. A mindenkor hatályos változatot a MYSHIFT hivatalos webes felületén vagy a hozzá kapcsolódó nyilvános dokumentációban kell elérhetővé tenni.

---

**Közzététel előtt kötelezően kitöltendő / ellenőrizendő:** az adatkezelő magánszemély teljes neve és levelezési címe; a külön MYSHIFT e-mail-cím létrehozása és feltüntetése; a fióktörlési Edge Function telepítése és tényleges tesztelése; a szolgáltatói/adatfeldolgozói feltételek és a jogalapok végleges ellenőrzése.
