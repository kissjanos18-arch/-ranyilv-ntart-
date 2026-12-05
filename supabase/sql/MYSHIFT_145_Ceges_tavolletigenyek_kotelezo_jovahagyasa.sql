-- MYSHIFT 145 – Céges távollétigények kötelező vezetői jóváhagyása
-- A szabadság- és betegszabadság-igény nem válhat automatikusan véglegessé
-- akkor sem, ha a szervezet a normál munkaidő-jóváhagyást kikapcsolta.
-- A meglévő organization_work_entries folyamatot használja.

create or replace function private.myshift_force_leave_request_approval()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if public.myshift_is_organization_restore_context(new.organization_id) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.category in ('vacation', 'sick_leave') then
      new.approval_status := 'pending';
      new.approved_by := null;
      new.approved_at := null;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.category in ('vacation', 'sick_leave')
       and old.category not in ('vacation', 'sick_leave')
       and old.approval_status = 'approved'
       and old.approved_by is null then
      new.approval_status := 'pending';
      new.approved_by := null;
      new.approved_at := null;
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function private.myshift_force_leave_request_approval()
  from public, anon, authenticated;

drop trigger if exists myshift_leave_request_requires_approval_insert
  on public.organization_work_entries;
create trigger myshift_leave_request_requires_approval_insert
  before insert on public.organization_work_entries
  for each row
  execute function private.myshift_force_leave_request_approval();

drop trigger if exists myshift_leave_request_requires_approval_update
  on public.organization_work_entries;
create trigger myshift_leave_request_requires_approval_update
  before update of category on public.organization_work_entries
  for each row
  execute function private.myshift_force_leave_request_approval();

comment on function private.myshift_force_leave_request_approval() is
  'MYSHIFT: szabadság- és betegszabadság-bejegyzés csak vezetői jóváhagyás után lehet végleges; a normál munkaidő-jóváhagyási kapcsolótól függetlenül.';
