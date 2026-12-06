-- MYSHIFT 196: align vehicle RLS with the established organization manager helper.
-- This includes active company_owner, company_admin, admin and the protected
-- company_owner capability, matching the existing vehicle-management UI.

drop policy if exists organization_vehicles_select_scope on public.organization_vehicles;
create policy organization_vehicles_select_scope
on public.organization_vehicles
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_members m
    where m.organization_id = organization_vehicles.organization_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
  and (
    organization_vehicles.is_active = true
    or public.myshift_is_org_manager(organization_vehicles.organization_id)
  )
);

drop policy if exists organization_vehicles_insert_managers on public.organization_vehicles;
create policy organization_vehicles_insert_managers
on public.organization_vehicles
for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and public.myshift_is_org_manager(organization_id)
);

drop policy if exists organization_vehicles_update_managers on public.organization_vehicles;
create policy organization_vehicles_update_managers
on public.organization_vehicles
for update
to authenticated
using (public.myshift_is_org_manager(organization_id))
with check (public.myshift_is_org_manager(organization_id));

drop policy if exists organization_vehicles_delete_managers on public.organization_vehicles;
create policy organization_vehicles_delete_managers
on public.organization_vehicles
for delete
to authenticated
using (public.myshift_is_org_manager(organization_id));
