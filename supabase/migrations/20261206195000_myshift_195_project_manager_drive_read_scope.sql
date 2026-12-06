-- MYSHIFT 195: project managers can read only driving records and GPS sessions
-- belonging to projects for which they are an active project manager.

drop policy if exists organization_drives_select_scope on public.organization_drives;
create policy organization_drives_select_scope
on public.organization_drives
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_members caller
    where caller.organization_id = organization_drives.organization_id
      and caller.user_id = (select auth.uid())
      and caller.status = 'active'
  )
  and (
    organization_drives.user_id = (select auth.uid())
    or public.myshift_is_org_manager(organization_drives.organization_id)
    or exists (
      select 1
      from public.organization_members caller
      where caller.organization_id = organization_drives.organization_id
        and caller.user_id = (select auth.uid())
        and caller.status = 'active'
        and caller.role = 'office_admin'
    )
    or (
      organization_drives.project_id is not null
      and public.myshift_is_project_manager(organization_drives.project_id)
    )
    or exists (
      select 1
      from public.organization_members caller
      join public.organization_members target
        on target.organization_id = caller.organization_id
       and target.status = 'active'
       and target.work_group_id = caller.work_group_id
      where caller.organization_id = organization_drives.organization_id
        and caller.user_id = (select auth.uid())
        and caller.status = 'active'
        and caller.role = 'group_leader'
        and caller.work_group_id is not null
        and target.user_id = organization_drives.user_id
    )
  )
);

drop policy if exists organization_drive_sessions_select_scope on public.organization_drive_sessions;
create policy organization_drive_sessions_select_scope
on public.organization_drive_sessions
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_members caller
    where caller.organization_id = organization_drive_sessions.organization_id
      and caller.user_id = (select auth.uid())
      and caller.status = 'active'
  )
  and (
    organization_drive_sessions.user_id = (select auth.uid())
    or public.myshift_is_org_manager(organization_drive_sessions.organization_id)
    or (
      organization_drive_sessions.project_id is not null
      and public.myshift_is_project_manager(organization_drive_sessions.project_id)
    )
    or exists (
      select 1
      from public.organization_members caller
      join public.organization_members target
        on target.organization_id = caller.organization_id
       and target.status = 'active'
       and target.work_group_id = caller.work_group_id
      where caller.organization_id = organization_drive_sessions.organization_id
        and caller.user_id = (select auth.uid())
        and caller.status = 'active'
        and caller.role = 'group_leader'
        and caller.work_group_id is not null
        and target.user_id = organization_drive_sessions.user_id
    )
  )
);

drop policy if exists organization_drive_gps_points_select_scope on public.organization_drive_gps_points;
create policy organization_drive_gps_points_select_scope
on public.organization_drive_gps_points
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_drive_sessions s
    join public.organization_members caller
      on caller.organization_id = s.organization_id
     and caller.user_id = (select auth.uid())
     and caller.status = 'active'
    where s.id = organization_drive_gps_points.session_id
      and s.organization_id = organization_drive_gps_points.organization_id
      and s.user_id = organization_drive_gps_points.user_id
      and (
        s.user_id = (select auth.uid())
        or public.myshift_is_org_manager(s.organization_id)
        or (
          s.project_id is not null
          and public.myshift_is_project_manager(s.project_id)
        )
        or (
          caller.role = 'group_leader'
          and caller.work_group_id is not null
          and exists (
            select 1
            from public.organization_members target
            where target.organization_id = s.organization_id
              and target.user_id = s.user_id
              and target.status = 'active'
              and target.work_group_id = caller.work_group_id
          )
        )
      )
  )
);
