-- MYSHIFT 140 – Munkaidő-javítás biztonságos újraküldése és csoportvezetői elbírálása
-- Az elutasított saját bejegyzés javítható, de a módosítás ismét jóváhagyásra vár.
-- A dolgozó a projekt-hozzárendelést sem közvetlenül, sem javítás közben nem módosíthatja.
-- A jóváhagyott javítási kérelmek meglévő folyamata változatlan marad.

create or replace function public.myshift_guard_organization_work_entry_update()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_approval_required boolean;
begin
  if public.myshift_is_organization_restore_context(old.organization_id) then
    return new;
  end if;

  -- A vezető által engedélyezett javítási kérelem kizárólag a jóváhagyási
  -- állapotot állíthatja vissza; a bejegyzés tartalma ekkor még nem változhat.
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
       select 1 from public.organization_work_entry_edit_requests r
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

  -- A vezetői jóváhagyás/elutasítás csak a státuszt változtathatja.
  if old.approval_status = 'pending'
     and new.approval_status in ('approved', 'rejected')
     and old.user_id is distinct from auth.uid()
     and (
       public.myshift_is_org_owner(old.organization_id)
       or public.myshift_is_group_leader_for_work_entry(old.organization_id, old.user_id)
       or (old.project_id is not null and public.myshift_is_project_manager(old.project_id))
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
    raise exception 'Nincs jogosultságod ennek a munkaidő-bejegyzésnek a módosítására.'
      using errcode = '42501';
  end if;

  -- Elutasított saját bejegyzés javítása: újra pending, elbírálói mezők nullázva.
  if old.approval_status = 'rejected' then
    if new.approval_status is distinct from 'pending'
       or new.approved_by is not null
       or new.approved_at is not null
       or new.id is distinct from old.id
       or new.organization_id is distinct from old.organization_id
       or new.user_id is distinct from old.user_id
       or new.project_id is distinct from old.project_id
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at
       or not public.myshift_is_active_org_member(old.organization_id, auth.uid()) then
      raise exception 'Az elutasított bejegyzés csak változatlan projekt-hozzárendeléssel, új jóváhagyásra küldhető vissza.'
        using errcode = '42501';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if old.approval_status <> 'pending' then
    select o.work_approval_required into v_approval_required
    from public.organizations o where o.id = old.organization_id;

    if old.approval_status <> 'approved'
       or old.approved_by is not null
       or v_approval_required is distinct from false then
      raise exception 'Csak függőben lévő bejegyzés, illetve kikapcsolt jóváhagyás mellett automatikusan jóváhagyott saját bejegyzés módosítható.'
        using errcode = '42501';
    end if;
  end if;

  if new.id is distinct from old.id
     or new.organization_id is distinct from old.organization_id
     or new.user_id is distinct from old.user_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.approval_status is distinct from old.approval_status
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at
     or new.project_id is distinct from old.project_id then
    raise exception 'A bejegyzés védett adatai és projekt-hozzárendelése nem módosíthatók.'
      using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

-- A javítási kérelem elbírálása a csoportvezető saját csoportjára is kiterjed.
create or replace function public.myshift_review_work_entry_edit_request(
  p_request_id uuid,
  p_decision text
)
returns public.organization_work_entry_edit_requests
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_request public.organization_work_entry_edit_requests%rowtype;
  v_entry public.organization_work_entries%rowtype;
begin
  if auth.uid() is null then
    raise exception 'A döntéshez be kell jelentkezni.' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Érvénytelen döntés.' using errcode = '22023';
  end if;

  select * into v_request
  from public.organization_work_entry_edit_requests
  where id = p_request_id for update;
  if not found then
    raise exception 'A javítási kérelem nem található.' using errcode = 'P0002';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Ezt a javítási kérelmet már elbírálták.' using errcode = '22023';
  end if;
  if v_request.requested_by = auth.uid() then
    raise exception 'Saját javítási kérelmedet nem bírálhatod el.' using errcode = '42501';
  end if;

  select * into v_entry
  from public.organization_work_entries
  where id = v_request.work_entry_id for update;
  if not found or v_entry.approval_status <> 'approved' or v_entry.approved_by is null then
    raise exception 'A bejegyzés már nem vár javítási döntésre.' using errcode = '22023';
  end if;
  if v_request.organization_id is distinct from v_entry.organization_id
     or v_request.requested_by is distinct from v_entry.user_id then
    raise exception 'A javítási kérelem és a munkaidő-bejegyzés adatai nem egyeznek.' using errcode = '42501';
  end if;

  if not public.myshift_is_org_owner(v_request.organization_id)
     and not public.myshift_is_group_leader_for_work_entry(v_entry.organization_id, v_entry.user_id)
     and (v_entry.project_id is null or not public.myshift_is_project_manager(v_entry.project_id)) then
    raise exception 'Nincs jogosultságod ehhez a javítási kérelemhez.' using errcode = '42501';
  end if;

  update public.organization_work_entry_edit_requests
  set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  where id = p_request_id returning * into v_request;

  if p_decision = 'approved' then
    update public.organization_work_entries
    set approval_status = 'pending', approved_by = null, approved_at = null, updated_at = now()
    where id = v_entry.id;
  end if;
  return v_request;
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
