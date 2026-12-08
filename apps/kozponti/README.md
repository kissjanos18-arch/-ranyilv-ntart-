# MYSHIFT KÖZPONTI

Önálló platform-admin PWA célkönyvtár. Ide kerülnek a jelenlegi központi felhasználó-, szervezet-, tagság-, meghívás-, platform-admin-, rendszeráttekintési és központi műveleti felületek.

A platform-főadmin jogosultság külön marad a céges szerepköröktől, és minden érzékeny művelet szerveroldali ellenőrzést igényel. Ez a könyvtár addig nem tekinthető kiadható alkalmazásnak, amíg saját belépési pontot, manifestet, Service Workert és független betöltési ellenőrzést nem kap.

Részletes követelmények: `docs/MYSHIFT_HAROM_ONALLO_ALKALMAZAS_SZETVALASZTASI_TERV.md`.
## Elkészült központi vállalkozáslista

- A vállalkozáskártyák külön megjelenítik a szervezeti azonosítót és az aktív tagsági állapotot.
- A lenyitható összesítő megmutatja az összes tagsági rekord, az aktív tagság és a függő meghívás számát.
- A kártya a `myshift_platform_organizations_overview` RPC meglévő mezőit használja; új adatbázismezőt vagy jogosultságot nem vezet be.
- Egyéni tagsági adatok továbbra is a felhasználói áttekintésből érhetők el.
- A részletes, teljes körű futásidejű teszt a közös regressziós tesztkörben történik.
