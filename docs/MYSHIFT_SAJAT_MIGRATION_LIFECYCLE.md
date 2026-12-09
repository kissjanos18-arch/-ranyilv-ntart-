# MYSHIFT SAJÁT – migrációs életciklus-állapotgép

Állapot: 30.1.103 – tiszta állapotgép és automatizált policy-tesztek

## Elkészült
- `apps/sajat/migration-lifecycle.js`: memóriában működő, fail-closed életciklus-vezérlő.
- `apps/sajat/migration-lifecycle.test.js`: izolált Node tesztek.
- Nincs localStorage, IndexedDB, Supabase, hálózat, időzítő vagy tényleges másolás.
- A modul importálása nem indít műveletet, és a SAJÁT PWA HTML-je továbbra sem tölti be.

## Állapotgép
`uninitialized` → explicit `legacy-active` → `quiescing` → `quiesced` → `migration-review` → `copying` → `verification-required` → `new-namespace-active`.

Hibás/hiányzó állapot nem engedélyez szinkront. A quiesce azonnal tiltja az új műveleteket, de a már megkezdett műveletek tokennel lezárhatók. Csak nulla aktív művelet után lesz `quiesced`. A névtér aktiválásához külön localStorage, IndexedDB, owner/baseline és cloud-quiescence bizonyíték kell. A bizonyítékokat ez a modul nem állítja elő.

## Fontos korlát
Ez még nem az inline szinkron integrációja. Nem állít le timeoutokat vagy fetch-eket. Minden sync belépési pontot később be kell kötni, és minden megkezdett műveletet `try/finally` ágon lezárni. Addig a modult nem szabad a PWA indulásába bekötni.

## Érintetlen
A futó `index.html`, a felhőszinkron, migrációs segédek, helyi és felhőadatok, Supabase és `main` változatlan.
