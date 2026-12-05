-- MYSHIFT 138 – Céges műszakbeosztás és sor-szintű jogosultságok
-- A tervezett műszakok elkülönülnek a tényleges munkaidő-bejegyzésektől.
-- Éjszakán átnyúló műszak jelenleg nem támogatott: start_time < end_time.

create table if not exists public.organization_shift_assignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  shift_date date not null,
  start_time time without time zone not null,
  end_time time without time zone not null,
  break_minutes integer not null default 0,
  note text not null default '',
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_shift_assignments_time_order check (start_time < end_time),
  constraint organization_shift_assignments_break_nonnegative check (break_minutes >= 0),
  constraint organization_shift_assignments_break_within_shift
    check (break_minutes <= floor(extract(epoch from (end_time - start_time)) / 60)),
  constraint organization_shift_assignments_note_length check (char_length(note) <= 500)
);

create index if not exists organization_shift_assignments_org_date_start_idx
  on public.organization_shift_assignments (organization_id, shift_date, start_time);
create index if not exists organization_shift_assignments_org_user_date_idx
  on public.organization_shift_assignments (organization_id, user_id, shift_date);

alter table public.organization_shift_assignments enable row level security;

-- A függvény csak jogosultsági döntést ad vissza, műszakadatot nem.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.myshift_can_access_shift_assignment(
  p_organization_id uuid,
  p_target_user_id uuid,
  p_manage boolean
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    auth.uid() is not null
    and p_organization_id is not null
    and p_target_user_id is not null
    and exists (
      select 1
      from public.organization_members caller
      join public.organization_members target
        on target.organization_id = caller.organization_id
      where caller.organization_id = p_organization_id
        and caller.user_id = (select auth.uid())
        and caller.status = 'active'
        and target.user_id = p_target_user_id
        and target.status = 'active'
        and (
          caller.role in ('admin', 'company_admin', 'company_owner')
          or coalesce(caller.permissions, '{}'::jsonb) ->> 'company_owner' = 'true'
          or (
            caller.role = 'group_leader'
            and caller.work_group_id is not null
            and target.work_group_id = caller.work_group_id
          )
          or (
            not p_manage
            and caller.role = 'office_admin'
          )
          or (
            not p_manage
            and target.user_id = caller.user_id
          )
        )
    );
$function$;

revoke all on function private.myshift_can_access_shift_assignment(uuid, uuid, boolean)
  from public, anon;
grant execute on function private.myshift_can_access_shift_assignment(uuid, uuid, boolean)
  to authenticated;

drop policy if exists "MYSHIFT: műszakbeosztás olvasása jogosultság szerint"
  on public.organization_shift_assignments;
create policy "MYSHIFT: műszakbeosztás olvasása jogosultság szerint"
  on public.organization_shift_assignments
  for select to authenticated
  using (private.myshift_can_access_shift_assignment(organization_id, user_id, false));

drop policy if exists "MYSHIFT: műszakbeosztás létrehozása jogosultság szerint"
  on public.organization_shift_assignments;
create policy "MYSHIFT: műszakbeosztás létrehozása jogosultság szerint"
  on public.organization_shift_assignments
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and private.myshift_can_access_shift_assignment(organization_id, user_id, true)
  );

drop policy if exists "MYSHIFT: műszakbeosztás módosítása jogosultság szerint"
  on public.organization_shift_assignments;
create policy "MYSHIFT: műszakbeosztás módosítása jogosultság szerint"
  on public.organization_shift_assignments
  for update to authenticated
  using (private.myshift_can_access_shift_assignment(organization_id, user_id, true))
  with check (private.myshift_can_access_shift_assignment(organization_id, user_id, true));

drop policy if exists "MYSHIFT: műszakbeosztás törlése jogosultság szerint"
  on public.organization_shift_assignments;
create policy "MYSHIFT: műszakbeosztás törlése jogosultság szerint"
  on public.organization_shift_assignments
  for delete to authenticated
  using (private.myshift_can_access_shift_assignment(organization_id, user_id, true));

-- Szűk Data API jogosultságok: anon nem fér hozzá; created_by és szervezeti
-- azonosító utólag nem írható át az UPDATE műveletben.
revoke all on table public.organization_shift_assignments from anon, authenticated;
grant select, delete on table public.organization_shift_assignments to authenticated;
grant insert (
  organization_id, user_id, shift_date, start_time, end_time, break_minutes, note
) on public.organization_shift_assignments to authenticated;
grant update (
  user_id, shift_date, start_time, end_time, break_minutes, note
) on public.organization_shift_assignments to authenticated;

create or replace function public.myshift_set_shift_assignment_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function public.myshift_set_shift_assignment_updated_at()
  from public, anon, authenticated;

drop trigger if exists myshift_shift_assignment_updated_at
  on public.organization_shift_assignments;
create trigger myshift_shift_assignment_updated_at
  before update on public.organization_shift_assignments
  for each row execute function public.myshift_set_shift_assignment_updated_at();

comment on table public.organization_shift_assignments is
  'MYSHIFT céges tervezett műszakbeosztások; nem azonos a tényleges munkaidő-bejegyzésekkel.';

-- Átfedő műszakok tiltása tranzakcióbiztosan. Az advisory lock megakadályozza,
-- hogy két párhuzamos mentés ugyanarra a dolgozóra egyszerre átmenjen.
create or replace function private.myshift_prevent_overlapping_shift_assignments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      new.organization_id::text || ':' || new.user_id::text || ':' || new.shift_date::text,
      0
    )
  );

  if exists (
    select 1
    from public.organization_shift_assignments existing
    where existing.organization_id = new.organization_id
      and existing.user_id = new.user_id
      and existing.shift_date = new.shift_date
      and existing.id is distinct from new.id
      and new.start_time < existing.end_time
      and new.end_time > existing.start_time
  ) then
    raise exception 'A dolgozónak már van átfedő műszakja ezen a napon.'
      using errcode = '23P01';
  end if;

  return new;
end;
$function$;

revoke all on function private.myshift_prevent_overlapping_shift_assignments()
  from public, anon, authenticated;

drop trigger if exists myshift_prevent_overlapping_shift_assignments
  on public.organization_shift_assignments;
create trigger myshift_prevent_overlapping_shift_assignments
  before insert or update of organization_id, user_id, shift_date, start_time, end_time
  on public.organization_shift_assignments
  for each row
  execute function private.myshift_prevent_overlapping_shift_assignments();
