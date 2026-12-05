-- MYSHIFT 141 – Céges meghívási szerepkörök egységesítése
-- Supabase SQL Editor mentési név: MYSHIFT_141_Ceges_meghivasi_szerepkorok_egysegesitese
--
-- A meghívó Edge Function és a felület már az öt jóváhagyott céges
-- szerepkört használja. A korábbi adatbázis CHECK constraint csak három
-- régi szerepkört engedett, ezért a meghívók beszúrása meghiúsulhatott.
-- A meglévő meghívók szerepét ez a migráció nem módosítja.

begin;

alter table public.organization_invitations
  drop constraint if exists organization_invitations_role_check;

alter table public.organization_invitations
  add constraint organization_invitations_role_check
  check (
    role = any (
      array[
        'worker',
        'group_leader',
        'office_admin',
        'company_admin',
        'company_owner'
      ]::text[]
    )
  );

comment on constraint organization_invitations_role_check
  on public.organization_invitations
  is 'MYSHIFT: csak az öt jóváhagyott céges szerepkör hívható meg. A company_owner meghívását a szerveroldali platformfőadmin-ellenőrzés korlátozza.';

do $verification$
declare
  v_constraint_valid boolean;
  v_invalid_count bigint;
begin
  select convalidated
    into v_constraint_valid
    from pg_constraint
   where conrelid = 'public.organization_invitations'::regclass
     and conname = 'organization_invitations_role_check';

  if v_constraint_valid is distinct from true then
    raise exception 'A meghívási szerepkör CHECK constraint nem validált.';
  end if;

  select count(*)
    into v_invalid_count
    from public.organization_invitations
   where role <> all (
     array[
       'worker',
       'group_leader',
       'office_admin',
       'company_admin',
       'company_owner'
     ]::text[]
   );

  if v_invalid_count <> 0 then
    raise exception 'Nem engedélyezett szerepkörű meghívó rekord maradt: %', v_invalid_count;
  end if;
end;
$verification$;

commit;
