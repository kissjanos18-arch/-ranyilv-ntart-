-- SAJÁT MYSHIFT Web Push subscriptions. Review-only; not applied to production.
create table if not exists public.sajat_push_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 endpoint text not null unique check(endpoint like 'https://%'),
 subscription jsonb not null,
 timezone text not null default 'Europe/Budapest',
 last_missing_work_reminder_date date,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists sajat_push_subscriptions_user_id_idx on public.sajat_push_subscriptions(user_id);
alter table public.sajat_push_subscriptions enable row level security;
revoke all on public.sajat_push_subscriptions from public,anon;
grant select,insert,update,delete on public.sajat_push_subscriptions to authenticated;
drop policy if exists "SAJÁT push own select" on public.sajat_push_subscriptions;
create policy "SAJÁT push own select" on public.sajat_push_subscriptions for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists "SAJÁT push own insert" on public.sajat_push_subscriptions;
create policy "SAJÁT push own insert" on public.sajat_push_subscriptions for insert to authenticated with check(user_id=(select auth.uid()));
drop policy if exists "SAJÁT push own update" on public.sajat_push_subscriptions;
create policy "SAJÁT push own update" on public.sajat_push_subscriptions for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
drop policy if exists "SAJÁT push own delete" on public.sajat_push_subscriptions;
create policy "SAJÁT push own delete" on public.sajat_push_subscriptions for delete to authenticated using(user_id=(select auth.uid()));
