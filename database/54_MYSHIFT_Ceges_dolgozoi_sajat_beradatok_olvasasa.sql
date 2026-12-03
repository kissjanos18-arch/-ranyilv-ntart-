-- 54_MYSHIFT_Ceges_dolgozoi_sajat_beradatok_olvasasa
-- A dolgozó kizárólag a saját szervezeti bérbeállításait és havi korrekcióit olvashatja.
-- A meglévő vezetői SELECT/írási szabályok változatlanok maradnak.
drop policy if exists "MYSHIFT: dolgozó saját céges bérbeállítás olvasás" on public.organization_payroll_settings;
create policy "MYSHIFT: dolgozó saját céges bérbeállítás olvasás"
on public.organization_payroll_settings for select to authenticated
using (
  user_id = auth.uid()
  and exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_payroll_settings.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
);

drop policy if exists "MYSHIFT: dolgozó saját havi béradat olvasás" on public.organization_payroll_monthly_adjustments;
create policy "MYSHIFT: dolgozó saját havi béradat olvasás"
on public.organization_payroll_monthly_adjustments for select to authenticated
using (
  user_id = auth.uid()
  and exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_payroll_monthly_adjustments.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
);
