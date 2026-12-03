-- 53_MYSHIFT_Ceges_berbeallitasok_es_havi_beradatok
-- Supabase SQL Editor: isolated company payroll data with role-based RLS.
create table if not exists public.organization_payroll_settings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  user_id uuid not null,
  hourly_rate numeric(12,2) not null default 0 check (hourly_rate >= 0),
  pay_basis text not null default 'net' check (pay_basis in ('net','gross')),
  overtime_percent numeric(6,2) not null default 150 check (overtime_percent between 100 and 500),
  sick_leave_percent numeric(6,2) not null default 70 check (sick_leave_percent between 0 and 100),
  holiday_percent numeric(6,2) not null default 100 check (holiday_percent between 100 and 500),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_payroll_settings_org_user_key unique (organization_id,user_id),
  constraint organization_payroll_settings_member_fk foreign key (organization_id,user_id)
    references public.organization_members(organization_id,user_id) on delete cascade
);
create table if not exists public.organization_payroll_monthly_adjustments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  user_id uuid not null,
  payroll_month date not null check (extract(day from payroll_month)=1),
  overtime_hours numeric(8,2) not null default 0 check (overtime_hours between 0 and 744),
  holiday_hours numeric(8,2) not null default 0 check (holiday_hours between 0 and 744),
  other_allowance numeric(12,2) not null default 0 check (other_allowance >= 0),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_payroll_monthly_adjustments_org_user_month_key unique (organization_id,user_id,payroll_month),
  constraint organization_payroll_monthly_adjustments_member_fk foreign key (organization_id,user_id)
    references public.organization_members(organization_id,user_id) on delete cascade
);
alter table public.organization_payroll_settings enable row level security;
alter table public.organization_payroll_monthly_adjustments enable row level security;

drop policy if exists "MYSHIFT: vezetői céges bérbeállítás olvasás" on public.organization_payroll_settings;
create policy "MYSHIFT: vezetői céges bérbeállítás olvasás"
on public.organization_payroll_settings for select to authenticated
using (exists (
  select 1 from public.organization_members m
  where m.organization_id=organization_payroll_settings.organization_id
    and m.user_id=auth.uid() and m.status='active'
    and (m.role in ('admin','company_admin','company_owner') or m.permissions->>'company_owner'='true')
));
drop policy if exists "MYSHIFT: vezetői céges bérbeállítás írás" on public.organization_payroll_settings;
create policy "MYSHIFT: vezetői céges bérbeállítás írás"
on public.organization_payroll_settings for all to authenticated
using (exists (
  select 1 from public.organization_members m
  where m.organization_id=organization_payroll_settings.organization_id
    and m.user_id=auth.uid() and m.status='active'
    and (m.role in ('admin','company_admin','company_owner') or m.permissions->>'company_owner'='true')
))
with check (
  updated_by=auth.uid() and exists (
    select 1 from public.organization_members m
    where m.organization_id=organization_payroll_settings.organization_id
      and m.user_id=auth.uid() and m.status='active'
      and (m.role in ('admin','company_admin','company_owner') or m.permissions->>'company_owner'='true')
  )
);

drop policy if exists "MYSHIFT: vezetői havi béradat olvasás" on public.organization_payroll_monthly_adjustments;
create policy "MYSHIFT: vezetői havi béradat olvasás"
on public.organization_payroll_monthly_adjustments for select to authenticated
using (exists (
  select 1 from public.organization_members m
  where m.organization_id=organization_payroll_monthly_adjustments.organization_id
    and m.user_id=auth.uid() and m.status='active'
    and (m.role in ('admin','company_admin','company_owner') or m.permissions->>'company_owner'='true')
));
drop policy if exists "MYSHIFT: vezetői havi béradat írás" on public.organization_payroll_monthly_adjustments;
create policy "MYSHIFT: vezetői havi béradat írás"
on public.organization_payroll_monthly_adjustments for all to authenticated
using (exists (
  select 1 from public.organization_members m
  where m.organization_id=organization_payroll_monthly_adjustments.organization_id
    and m.user_id=auth.uid() and m.status='active'
    and (m.role in ('admin','company_admin','company_owner') or m.permissions->>'company_owner'='true')
))
with check (
  updated_by=auth.uid() and exists (
    select 1 from public.organization_members m
    where m.organization_id=organization_payroll_monthly_adjustments.organization_id
      and m.user_id=auth.uid() and m.status='active'
      and (m.role in ('admin','company_admin','company_owner') or m.permissions->>'company_owner'='true')
  )
);
grant select,insert,update,delete on public.organization_payroll_settings to authenticated;
grant select,insert,update,delete on public.organization_payroll_monthly_adjustments to authenticated;
