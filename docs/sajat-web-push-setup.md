# SAJÁT MYSHIFT – Web Push telepítés

Ez a PR a SAJÁT PWA push-kódját és migrációját készíti elő. Production telepítés és éles adatbázis-módosítás nem történik.

## Edge Function secrets
A Supabase projekt Edge Function secrets részén állítsd be:
- VAPID_PUBLIC_KEY
- VAPID_PRIVATE_KEY
- SAJAT_PUSH_CRON_SECRET (hosszú, véletlenszerű titok)

VAPID kulcspár generálása saját gépen:
```bash
npx --yes web-push@3.6.7 generate-vapid-keys
```
A publikus és privát kulcsot külön secretként állítsd be. A privát kulcsot soha ne tedd GitHubba vagy chatbe.

## Telepítési sorrend – jóváhagyás után
1. Merge, majd futtasd a migrációt.
2. Állítsd be a három Edge Function secretet.
3. Deployold a sajat-push Edge Functiont.
4. Engedélyezd a pg_cron, pg_net és supabase_vault bővítményeket, ha még nincsenek engedélyezve.
5. A Vaultban tárold project_url és sajat_push_cron_secret néven a projekt URL-jét és ugyanazt a cron titkot.
6. Állítsd be az ütemezést (a publishable kulcs nem titok, de csak a gateway API-kulcsa):

```sql
select cron.schedule('myshift-sajat-missing-work-push','* * * * *',$$
 select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name='project_url') || '/functions/v1/sajat-push',
  headers := jsonb_build_object(
   'Content-Type','application/json',
   'apikey','IDE_A_PUBLISHABLE_KEY',
   'x-myshift-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='sajat_push_cron_secret')
  ),
  body := '{"action":"scheduled-check"}'::jsonb
 );
$$);
```

A cron csak a bővítmények és Vault-secrets beállítása után működik. A használat a Supabase csomag kvótáiba számít; a jelenlegi csomagban elérhető kereteket telepítés előtt ellenőrizni kell, fizetős csomagváltás nincs bekapcsolva.

## Működés
- Hétfőtől péntekig ellenőriz, a felhasználó helyi időzónájában és a Beállításokban megadott időpontban (alapértelmezés 18:00).
- Ha az adott naphoz bármilyen munkaidő-bejegyzés tartozik, nem küld figyelmeztetést.
- Egy feliratkozott eszköz naponta legfeljebb egyszer kap hiányzó nap figyelmeztetést.
- Az előfizetés hitelesített SAJÁT-fiókhoz kötött; az RLS csak saját rekordhoz enged hozzáférést.
- iPhone-on iOS 16.4+ és Főképernyőre telepített PWA szükséges.
