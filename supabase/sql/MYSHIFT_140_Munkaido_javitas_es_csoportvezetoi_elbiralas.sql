-- MYSHIFT 140 – Munkaidő-javítási folyamat és csoportvezetői elbírálás
-- Az elutasított saját bejegyzés javítás után ismét függőben lévővé válhat.
-- A dolgozó nem módosíthatja a bejegyzés projekt-hozzárendelését.
-- A csoportvezető a saját munkacsoportja javítási kérelmeit is elbírálhatja.

create or replace function public.myshift_guard_organization_work_entry_update()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_approval_required boolean;
begin
  if public.myshift_is_organization_restore_context(old.organization_id) then
    return new;
  end if;

  -- Jóváhagyott bejegyzés javítási kérelem utáni visszaállítása függőbe.
  -- A dolgozó által szerkeszthető mezők ekkor még változatlanok.
  if old.approval_status = 'approved'
     and new.approval_status = 'pending'
     and old.approved_by is not null
     and new.approved_by is null
     and new.approved_at is null
     and new.id is not distinct from old.id
     and new.organization_id is not distinct from old.organization_id
     and new.user_id is not distinct from old.user_id
     and new.project_id is not distinct from old.project_id
     and new.work_date is not distinct from old.work_date
     and new.category is not distinct from old.category
     and new.start_time is not distinct from old.start_time
     and new.end_time is not distinct from old.end_time
     and new.break_minutes is not distinct from old.break_minutes
     and new.leave_hours is not distinct from old.leave_hours
     and new.note is not distinct from old.note
     and new.created_by is not distinct from old.created_by
     and new.created_at is not distinct from old.created_at
     and exists (
       select 1
       from public.organization_work_entry_edit_requests r
       where r.work_entry_id = old.id
         and r.status = 'approved'
         and r.reviewed_by = auth.uid()
         and r.reviewed_at is not null
         and r.reviewed_at > old.approved_at
         and r.organization_id = old.organization_id
         and r.requested_by = old.user_id
     )
  then
    new.updated_at := now();
    return new;
  end if;

  -- Elutasított saját bejegyzés újraküldése.
  -- A projekt és a rekordazonosító védett; csak a tartalmi mezők javíthatók.
  if old.approval_status = 'rejected'
     and new.approval_status = 'pending'
     and old.user_id = auth.uid()
     and old.approved_by is not null
     and old.approved_at is not null
     and new.approved_by is null
     and new.approved_at is null
     and new.id is not distinct from old.id
     and new.organization_id is not distinct from old.organization_id
     and new.user_id is not distinct from old.user_id
     and new.project_id is not distinct from old.project_id
     and new.created_by is not distinct from old.created_by
     and new.created_at is not distinct from old.created_at
  then
    new.updated_at := now();
    return new;
  end if;

  -- Vezetői jóváhagyás/elutasítás: a bejegyzés tartalma nem módosítható.
  if old.approval_status = 'pending'
     and new.approval_status in ('approved', 'rejected')
     and old.user_id is distinct from auth.uid()
     and (
       public.myshift_is_org_owner(old.organization_id)
       or public.myshift_is_group_leader_for_work_entry(old.organization_id, old.user_id)
       or (
         old.project_id is not null
         and public.myshift_is_project_manager(old.project_id)
       )
     )
     and new.approved_by = auth.uid()
     and new.approved_at is not null
     and new.id is not distinct from old.id
     and new.organization_id is not distinct from old.organization_id
     and new.user_id is not distinct from old.user_id
     and new.project_id is not distinct from old.project_id
     and new.work_date is not distinct from old.work_date
     and new.category is not distinct from old.category
     and new.start_time is not distinct from old.start_time
     and new.end_time is not distinct from old.end_time
     and new.break_minutes is not distinct from old.break_minutes
     and new.leave_hours is not distinct from old.leave_hours
     and new.note is not distinct from old.note
     and new.created_by is not distinct from old.created_by
     and new.created_at is not distinct from old.created_at
  then
    new.updated_at := now();
    return new;
  end if;

  if auth.uid() is distinct from old.user_id then
    raise exception
      'Nincs jogosultságod ennek a munkaidő-bejegyzésnek a módosítására.'
      using errcode = '42501';
  end if;

  if old.approval_status <> 'pending' then
    select o.work_approval_required
    into v_approval_required
    from public.organizations as o
    where o.id = old.organization_id;

    if old.approval_status <> 'approved'
       or old.approved_by is not null
       or v_approval_required is distinct from false then
      raise exception
        'Csak függőben lévő bejegyzés, illetve kikapcsolt jóváhagyás mellett automatikusan jóváhagyott saját bejegyzés módosítható.'
        using errcode = '42501';
    end if;
  end if;

  if new.id is distinct from old.id
     or new.organization_id is distinct from old.organization_id
     or new.user_id is distinct from old.user_id
     or new.project_id is distinct from old.project_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.approval_status is distinct from old.approval_status
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at
  then
    raise exception
      'A bejegyzés védett adatai nem módosíthatók.'
      using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

-- A javítási kérelmeket a saját munkacsoport érintett dolgozóinak
-- csoportvezetője is olvashatja. A tényleges döntést az RPC újra ellenőrzi.
drop policy if exists "MYSHIFT: javítási kérelmek olvasása"
  on public.organization_work_entry_edit_requests;

create policy "MYSHIFT: javítási kérelmek olvasása"
  on public.organization_work_entry_edit_requests
  for select
  to authenticated
  using (
    requested_by = (select auth.uid())
    or public.myshift_is_org_owner(organization_id)
    or (
      work_entry_id is not null
      and exists (
        select 1
        from public.organization_work_entries e
        where e.id = organization_work_entry_edit_requests.work_entry_id
          and e.organization_id = organization_work_entry_edit_requests.organization_id
          and (
            (e.project_id is not null and public.myshift_is_project_manager(e.project_id))
            or public.myshift_is_group_leader_for_work_entry(e.organization_id, e.user_id)
          )
      )
    )
  );
