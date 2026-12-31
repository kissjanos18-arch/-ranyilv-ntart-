-- KÖZPONTI: cég létrehozása a SAJÁT QR-cégbesoroláshoz.
-- Nem hoz létre organization_members tagságot, így nem ad CÉGES-belépési jogosultságot.
create or replace function public.myshift_platform_create_sajat_qr_company(p_name text)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_company_id uuid;
begin
  if not public.myshift_is_platform_admin() then
    raise exception 'Nincs jogosultság vállalkozás létrehozásához' using errcode = '42501';
  end if;
  if length(v_name) not between 2 and 120 then
    raise exception 'A cégnév legalább 2 és legfeljebb 120 karakter lehet' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('myshift-sajat-qr-company:' || lower(v_name)));
  if exists (select 1 from public.organizations o where lower(btrim(o.name)) = lower(v_name)) then
    raise exception 'Ilyen nevű vállalkozás már létezik' using errcode = '23505';
  end if;
  insert into public.organizations(name, slug, created_by)
  values (v_name, null, auth.uid())
  returning id into v_company_id;
  -- Az organizations INSERT meglévő triggerje létrehozza az alap Műhely projektet.
  -- Szándékosan nem készül organization_members rekord.
  return v_company_id;
end;
$function$;
revoke all on function public.myshift_platform_create_sajat_qr_company(text) from public, anon;
grant execute on function public.myshift_platform_create_sajat_qr_company(text) to authenticated;
