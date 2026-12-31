# SAJÁT MYSHIFT – Web Push telepítés

Ez a PR a SAJÁT PWA push-kódját és a díjmentes ütemezéshez szükséges GitHub Actions munkafolyamatot készíti elő. Production telepítés és éles adatbázis-módosítás nem történik.

## Supabase Edge Function secrets
A Supabase projekt Edge Function secrets részén állítsd be:
- VAPID_PUBLIC_KEY
- VAPID_PRIVATE_KEY
- VAPID_SUBJECT – saját, működő kapcsolattartási e-mail-címed mailto formában, például mailto:sajat-email-cimed
- SAJAT_PUSH_CRON_SECRET – hosszú, véletlenszerű titok

VAPID kulcspár generálása saját gépen:
```bash
npx --yes web-push@3.6.7 generate-vapid-keys
```
A privát kulcsot soha ne tedd GitHubba vagy chatbe.

## GitHub Actions secrets
A repó Settings → Secrets and variables → Actions alatt hozz létre három repository secretet:
- MYSHIFT_SUPABASE_URL – a Supabase projekt URL-je
- MYSHIFT_SUPABASE_PUBLISHABLE_KEY – a projekt publishable key értéke
- SAJAT_PUSH_CRON_SECRET – pontosan ugyanaz a titok, mint a Supabase Edge Function secretben

A nyilvános repóban a GitHub Actions ütemezése díjmentes. A workflow ötpercenként meghívja az ellenőrző Edge Functiont; a függvény a helyi időzóna és a beállított időpont alapján legfeljebb 15 perces küldési ablakban dolgozik, és naponta egyszer küld. A GitHub Actions secret-eket csak a merge és az Edge Function telepítése után kell beállítani.

## Telepítési sorrend – külön jóváhagyás után
1. PR merge.
2. Futtasd a `20261231130000_sajat_web_push_subscriptions.sql` migrációt.
3. Állítsd be a négy Edge Function secretet.
4. Deployold a `sajat-push` Edge Functiont.
5. A GitHub Actions secrets résznél állítsd be a fenti három repository secretet.
6. A workflow_dispatch kézi indításával ellenőrizd az ütemező elérését; ez önmagában még nem küld push-t, csak hiányzó nap esetén.

A használat a Supabase és GitHub aktuális csomagkvótáiba számít; fizetős csomagváltás nincs bekapcsolva. A telepítés előtt a Supabase csomag Edge Function kvótáját ellenőrizni kell.

## Működés
- Hétfőtől péntekig ellenőriz, a felhasználó helyi időzónájában és a Beállításokban megadott időpontban (alapértelmezés 18:00).
- A GitHub ütemezés késése miatt az időpontot követő 15 percben még elküldheti az emlékeztetőt.
- Ha az adott naphoz bármilyen munkaidő-bejegyzés tartozik, nem küld figyelmeztetést.
- Egy feliratkozott eszköz naponta legfeljebb egyszer kap hiányzó nap figyelmeztetést.
- Az előfizetés hitelesített SAJÁT-fiókhoz kötött; az RLS csak saját rekordhoz enged hozzáférést.
- iPhone-on iOS 16.4+ és Főképernyőre telepített PWA szükséges.
