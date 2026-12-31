-- SAJÁT MYSHIFT – QR-eszközök és nyilvános hibabejelentések alapja
-- Additív, külön jóváhagyásig NEM telepítendő migráció.
-- Nem olvas, mozgat vagy módosít meglévő SAJÁT JOB FILE / GARAGE adatot.

create table if not exists public.sajat_qr_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  resource_type text not null check (resource_type in ('vehicle','project','job_file')),
  resource_id text not null check (length(btrim(resource_id)) between 1 and 200),
  item_name text not null check (length(btrim(item_name)) between 1 and 160),
  label text not null check (length(btrim(label)) between 1 and 120),
  company_name text check (company_name is null or length(company_name) <= 120),
  project_number text check (project_number is null or length(project_number) <= 80),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sajat_qr_assets_owner_idx
  on public.sajat_qr_assets(owner_id, created_at desc);

create table if not exists public.sajat_qr_responsibles (
  id uuid primary key default gen_random_uuid(),
  qr_asset_id uuid not null references public.sajat_qr_assets(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  responsible_user_id uuid not null references auth.users(id) on delete cascade,
  assigned_at timestamptz not null default now(),
  unique(qr_asset_id, responsible_user_id)
);
create index if not exists sajat_qr_responsibles_user_idx
  on public.sajat_qr_responsibles(responsible_user_id, qr_asset_id);

create table if not exists public.sajat_qr_access_grants (
  id uuid primary key default gen_random_uuid(),
  qr_asset_id uuid not null references public.sajat_qr_assets(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  grantee_user_id uuid not null references auth.users(id) on delete cascade,
  permission text not null default 'read' check (permission in ('read')),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique(qr_asset_id, grantee_user_id)
);
create index if not exists sajat_qr_access_grants_user_idx
  on public.sajat_qr_access_grants(grantee_user_id, qr_asset_id)
  where revoked_at is null;

create table if not exists public.sajat_qr_documents (
  id uuid primary key default gen_random_uuid(),
  qr_asset_id uuid not null references public.sajat_qr_assets(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (length(btrim(file_name)) between 1 and 240),
  content_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now()
);
create index if not exists sajat_qr_documents_asset_idx
  on public.sajat_qr_documents(qr_asset_id, created_at desc);

create table if not exists public.sajat_qr_fault_reports (
  id uuid primary key default gen_random_uuid(),
  qr_asset_id uuid not null references public.sajat_qr_assets(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  description text not null check (length(btrim(description)) between 5 and 4000),
  photo_path text,
  status text not null default 'new' check (status in ('new','accepted','in_progress','waiting_parts','resolved','closed')),
  tracking_token_hash text not null unique check (tracking_token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sajat_qr_fault_reports_owner_idx
  on public.sajat_qr_fault_reports(owner_id, created_at desc);
create index if not exists sajat_qr_fault_reports_asset_idx
  on public.sajat_qr_fault_reports(qr_asset_id, created_at desc);

-- Privát, csak Edge Function/service_role által kezelt sebességkorlátozó.
create table if not exists public.sajat_qr_public_rate_limits (
  bucket_key text primary key check (bucket_key ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  hits integer not null check (hits >= 0)
);

create or replace function public.sajat_qr_consume_public_rate_limit(
  p_bucket_key text,
  p_now timestamptz,
  p_limit integer,
  p_window_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare v_hits integer;
begin
  if p_bucket_key !~ '^[0-9a-f]{64}$' or p_limit < 1 or p_window_seconds < 1 then
    return false;
  end if;
  insert into public.sajat_qr_public_rate_limits(bucket_key,window_started_at,hits)
  values(p_bucket_key,p_now,1)
  on conflict(bucket_key) do update
    set window_started_at = case
          when public.sajat_qr_public_rate_limits.window_started_at
               <= p_now - make_interval(secs => p_window_seconds) then p_now
          else public.sajat_qr_public_rate_limits.window_started_at end,
        hits = case
          when public.sajat_qr_public_rate_limits.window_started_at
               <= p_now - make_interval(secs => p_window_seconds) then 1
          else public.sajat_qr_public_rate_limits.hits + 1 end
  returning hits into v_hits;
  return v_hits <= p_limit;
end;
$function$;

create or replace function public.myshift_can_access_sajat_qr(p_qr_asset_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.sajat_qr_assets a
    where a.id = p_qr_asset_id and a.active
      and (
        a.owner_id = auth.uid()
        or exists (
          select 1 from public.sajat_qr_access_grants g
          where g.qr_asset_id = a.id and g.grantee_user_id = auth.uid()
            and g.revoked_at is null
        )
        or exists (
          select 1 from public.sajat_qr_responsibles r
          where r.qr_asset_id = a.id and r.responsible_user_id = auth.uid()
        )
      )
  );
$function$;

alter table public.sajat_qr_assets enable row level security;
alter table public.sajat_qr_responsibles enable row level security;
alter table public.sajat_qr_access_grants enable row level security;
alter table public.sajat_qr_documents enable row level security;
alter table public.sajat_qr_fault_reports enable row level security;
alter table public.sajat_qr_public_rate_limits enable row level security;

revoke all on public.sajat_qr_assets, public.sajat_qr_responsibles,
  public.sajat_qr_access_grants, public.sajat_qr_documents,
  public.sajat_qr_fault_reports, public.sajat_qr_public_rate_limits
  from anon, authenticated;
grant select, insert, update, delete on public.sajat_qr_assets to authenticated;
grant select, insert, delete on public.sajat_qr_responsibles to authenticated;
grant select, insert, update, delete on public.sajat_qr_access_grants to authenticated;
grant select, insert, delete on public.sajat_qr_documents to authenticated;
grant select on public.sajat_qr_fault_reports to authenticated;
grant all on public.sajat_qr_assets, public.sajat_qr_responsibles,
  public.sajat_qr_access_grants, public.sajat_qr_documents,
  public.sajat_qr_fault_reports, public.sajat_qr_public_rate_limits to service_role;

create policy sajat_qr_assets_read_scope on public.sajat_qr_assets
  for select to authenticated using (owner_id = auth.uid() or public.myshift_can_access_sajat_qr(id));
create policy sajat_qr_assets_owner_insert on public.sajat_qr_assets
  for insert to authenticated with check (
    owner_id = auth.uid() and public.myshift_has_personal_workspace_access()
  );
create policy sajat_qr_assets_owner_update on public.sajat_qr_assets
  for update to authenticated using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and public.myshift_has_personal_workspace_access());
create policy sajat_qr_assets_owner_delete on public.sajat_qr_assets
  for delete to authenticated using (owner_id = auth.uid());

create policy sajat_qr_responsibles_read_scope on public.sajat_qr_responsibles
  for select to authenticated using (
    owner_id = auth.uid() or responsible_user_id = auth.uid()
  );
create policy sajat_qr_responsibles_owner_insert on public.sajat_qr_responsibles
  for insert to authenticated with check (
    owner_id = auth.uid() and exists (
      select 1 from public.sajat_qr_assets a
      where a.id = qr_asset_id and a.owner_id = auth.uid()
    )
  );
create policy sajat_qr_responsibles_owner_delete on public.sajat_qr_responsibles
  for delete to authenticated using (owner_id = auth.uid());

create policy sajat_qr_grants_read_scope on public.sajat_qr_access_grants
  for select to authenticated using (owner_id = auth.uid() or grantee_user_id = auth.uid());
create policy sajat_qr_grants_owner_insert on public.sajat_qr_access_grants
  for insert to authenticated with check (
    owner_id = auth.uid() and exists (
      select 1 from public.sajat_qr_assets a
      where a.id = qr_asset_id and a.owner_id = auth.uid()
    )
  );
create policy sajat_qr_grants_owner_update on public.sajat_qr_access_grants
  for update to authenticated using (owner_id = auth.uid())
  with check (owner_id = auth.uid());
create policy sajat_qr_grants_owner_delete on public.sajat_qr_access_grants
  for delete to authenticated using (owner_id = auth.uid());

create policy sajat_qr_documents_read_scope on public.sajat_qr_documents
  for select to authenticated using (owner_id = auth.uid() or public.myshift_can_access_sajat_qr(qr_asset_id));
create policy sajat_qr_documents_owner_insert on public.sajat_qr_documents
  for insert to authenticated with check (
    owner_id = auth.uid() and public.myshift_has_personal_workspace_access()
    and exists (select 1 from public.sajat_qr_assets a where a.id = qr_asset_id and a.owner_id = auth.uid())
  );
create policy sajat_qr_documents_owner_delete on public.sajat_qr_documents
  for delete to authenticated using (owner_id = auth.uid());

create policy sajat_qr_fault_reports_read_scope on public.sajat_qr_fault_reports
  for select to authenticated using (
    owner_id = auth.uid() or exists (
      select 1 from public.sajat_qr_responsibles r
      where r.qr_asset_id = sajat_qr_fault_reports.qr_asset_id
        and r.responsible_user_id = auth.uid()
    )
  );

revoke all on function public.sajat_qr_consume_public_rate_limit(text,timestamptz,integer,integer) from public, anon, authenticated;
grant execute on function public.sajat_qr_consume_public_rate_limit(text,timestamptz,integer,integer) to service_role;
revoke all on function public.myshift_can_access_sajat_qr(uuid) from public, anon;
grant execute on function public.myshift_can_access_sajat_qr(uuid) to authenticated, service_role;

-- A fényképek nem nyilvánosak; csak a szerveroldali Edge Function használhatja.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'sajat-qr-fault-photos',
  'sajat-qr-fault-photos',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp']
)
on conflict(id) do nothing;
