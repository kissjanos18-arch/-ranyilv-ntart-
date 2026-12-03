-- MYSHIFT Céges – Irodai ügyintéző teljes céges vezetési napló olvasási joga
-- Supabase SQL Editor mentési név: MYSHIFT_93__Irodai_ugyintezo_vezetesi_naplo_olvasas
--
-- Az Irodai ügyintéző a saját szervezet összes dolgozójának útjait láthatja.
-- Ez kizárólag SELECT jogosultság: más dolgozó bejegyzését nem módosíthatja és nem törölheti.
-- A dolgozók, csoportvezetők és vezetői szerepkörök eddigi szabályai változatlanok.

drop policy if exists organization_drives_select_scope on public.organization_drives;

create policy organization_drives_select_scope
on public.organization_drives
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_members m
    where m.organization_id = organization_drives.organization_id
      and m.user_id = auth.uid()
  )
  and (
    organization_drives.user_id = auth.uid()
    or exists (
      select 1
      from public.organization_members m
      where m.organization_id = organization_drives.organization_id
        and m.user_id = auth.uid()
        and (
          m.role in ('company_owner', 'company_admin', 'admin', 'office_admin')
          or (
            m.role = 'group_leader'
            and exists (
              select 1
              from public.organization_members own_member
              where own_member.organization_id = m.organization_id
                and own_member.user_id = auth.uid()
                and own_member.work_group_id is not null
                and own_member.work_group_id = (
                  select target_member.work_group_id
                  from public.organization_members target_member
                  where target_member.organization_id = organization_drives.organization_id
                    and target_member.user_id = organization_drives.user_id
                )
            )
          )
        )
      )
    )
  )
);
