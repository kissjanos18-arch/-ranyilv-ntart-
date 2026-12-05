-- MYSHIFT 139 – Jóváhagyott távollétek és műszakbeosztás ütközésének tiltása
-- A meglévő szabadság/jóváhagyási folyamat változatlan marad.
-- A két irányú trigger ugyanazt a tranzakciós zárat használja, így párhuzamos
-- műszak- és távollétmentés sem hozhat létre ütközést.

create or replace function private.myshift_prevent_overlapping_shift_assignments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not private.myshift_can_access_shift_assignment(new.organization_id, new.user_id, true) then
    raise exception 'Nincs jogosultságod ehhez a műszakbeosztáshoz.'
      using errcode = '42501';
  end if;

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

  if exists (
    select 1
    from public.organization_work_entries absence
    where absence.organization_id = new.organization_id
      and absence.user_id = new.user_id
      and absence.work_date = new.shift_date
      and absence.category in ('vacation', 'sick_leave')
      and absence.approval_status = 'approved'
  ) then
    raise exception 'A dolgozó ezen a napon jóváhagyott távolléten van.'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

revoke all on function private.myshift_prevent_overlapping_shift_assignments()
  from public, anon, authenticated;

create or replace function private.myshift_prevent_shift_on_approved_absence()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.category in ('vacation', 'sick_leave')
     and new.approval_status = 'approved' then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(
        new.organization_id::text || ':' || new.user_id::text || ':' || new.work_date::text,
        0
      )
    );

    if exists (
      select 1
      from public.organization_shift_assignments shift_row
      where shift_row.organization_id = new.organization_id
        and shift_row.user_id = new.user_id
        and shift_row.shift_date = new.work_date
    ) then
      raise exception 'A dolgozónak már van tervezett műszakja ezen a napon; a távollét nem hagyható jóvá.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function private.myshift_prevent_shift_on_approved_absence()
  from public, anon, authenticated;

drop trigger if exists myshift_prevent_shift_on_approved_absence
  on public.organization_work_entries;
create trigger myshift_prevent_shift_on_approved_absence
  before insert or update of organization_id, user_id, work_date, category, approval_status
  on public.organization_work_entries
  for each row
  execute function private.myshift_prevent_shift_on_approved_absence();
