-- Minimal Supabase-compatible PostgreSQL fixture for the shared-vehicle migration.
-- This runs only inside an ephemeral GitHub Actions PostgreSQL service.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end
$$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  email text
);
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;

create table if not exists public.organizations (
  id uuid primary key,
  name text not null,
  slug text not null unique,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  work_approval_required boolean not null default false
);
create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null,
  status text not null default 'active',
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  work_group_id uuid
);
create table if not exists public.myshift_platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

-- Match the production membership read boundary used by shared-vehicle RLS.
alter table public.organization_members enable row level security;
drop policy if exists fixture_membership_self_read on public.organization_members;
create policy fixture_membership_self_read
on public.organization_members for select to authenticated
using (user_id = auth.uid());
grant select on public.organization_members to authenticated;

create or replace function public.myshift_is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.myshift_platform_admins
    where user_id = auth.uid()
  )
$$;

create or replace function public.myshift_is_org_manager(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = p_organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and (
        m.role in ('company_owner','company_admin','admin')
        or coalesce(m.permissions ->> 'company_owner','false') = 'true'
      )
  )
$$;

insert into auth.users(id,email) values
 ('11111111-1111-4111-8111-111111111111','owner@example.test'),
 ('22222222-2222-4222-8222-222222222222','driver@example.test'),
 ('33333333-3333-4333-8333-333333333333','platform@example.test'),
 ('44444444-4444-4444-8444-444444444444','company-a@example.test'),
 ('55555555-5555-4555-8555-555555555555','company-b@example.test')
on conflict (id) do nothing;

insert into public.organizations(id,name,slug) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','MYSHIFT Teszt A','myshift-test-a'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','MYSHIFT Teszt B','myshift-test-b')
on conflict (id) do nothing;

insert into public.organization_members(organization_id,user_id,role,status) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','44444444-4444-4444-8444-444444444444','company_admin','active'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','55555555-5555-4555-8555-555555555555','company_admin','active')
on conflict do nothing;

insert into public.myshift_platform_admins(user_id)
values ('33333333-3333-4333-8333-333333333333')
on conflict do nothing;
