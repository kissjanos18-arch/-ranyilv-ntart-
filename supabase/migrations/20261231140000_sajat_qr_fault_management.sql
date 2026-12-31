-- SAJÁT MYSHIFT – QR-eszközök és nyilvános hibabejelentések alapja
-- Additív, külön jóváhagyásig NEM telepítendő migráció.
-- Nem olvas, mozgat vagy módosít meglévő SAJÁT JOB FILE / GARAGE adatot.

create table if not exists public.sajat_qr_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  resource_type text not null check (resource_type in ('vehicle','project','job_file','product')),
  resource_id text not null check (length(btrim(resource_id)) between 1 and 200),
  item_name text not null check (length(btrim(item_name)) between 1 and 160),
  label text not null check (length(btrim(label)) between 1 and 120),
  company_name text check (company_name is null or length(company_name) <= 120),
  project_number text check (project_number is null or length(project_number) <= 80),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  active boolean not null default true,
  technical_details text not null default '' check (length(technical_details) <= 8000),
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

-- Személyenkénti olvasási állapot a SAJÁT QR-hibajegy beérkezőkhöz.
create table if not exists public.sajat_qr_fault_report_reads (
  report_id uuid not null references public.sajat_qr_fault_reports(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key(report_id,user_id)
);
create index if not exists sajat_qr_fault_report_reads_user_idx
  on public.sajat_qr_fault_report_reads(user_id, read_at desc);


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
alter table public.sajat_qr_fault_report_reads enable row level security;
alter table public.sajat_qr_public_rate_limits enable row level security;

revoke all on public.sajat_qr_assets, public.sajat_qr_responsibles,
  public.sajat_qr_access_grants, public.sajat_qr_documents,
  public.sajat_qr_fault_reports, public.sajat_qr_fault_report_reads, public.sajat_qr_public_rate_limits
  from anon, authenticated;
grant select, update, delete on public.sajat_qr_assets to authenticated;
grant select, delete on public.sajat_qr_responsibles to authenticated;
grant select, insert, update, delete on public.sajat_qr_access_grants to authenticated;
grant select, insert, delete on public.sajat_qr_documents to authenticated;
grant select on public.sajat_qr_fault_reports, public.sajat_qr_fault_report_reads to authenticated;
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


create policy sajat_qr_fault_report_reads_own on public.sajat_qr_fault_report_reads
  for select to authenticated using (user_id = auth.uid());

revoke all on function public.sajat_qr_consume_public_rate_limit(text,timestamptz,integer,integer) from public, anon, authenticated;
grant execute on function public.sajat_qr_consume_public_rate_limit(text,timestamptz,integer,integer) to service_role;
revoke all on function public.myshift_can_access_sajat_qr(uuid) from public, anon;
grant execute on function public.myshift_can_access_sajat_qr(uuid) to authenticated, service_role;


alter table public.sajat_qr_assets add column if not exists technical_details text not null default '' check (length(technical_details) <= 8000);

-- QR-létrehozás és felelős-hozzárendelés atomikusan történik.
-- A felelősnek létező, SAJÁT munkaterület-hozzáféréssel rendelkező fióknak kell lennie.
create or replace function public.sajat_qr_create_asset(
  p_resource_type text,
  p_resource_id text,
  p_item_name text,
  p_label text,
  p_company_name text,
  p_project_number text,
  p_token_hash text,
  p_responsible_email text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_responsible uuid;
  v_asset uuid;
begin
  if v_owner is null or not public.myshift_has_personal_workspace_access() then
    raise exception 'SAJÁT workspace access required' using errcode = '42501';
  end if;
  if p_resource_type not in ('vehicle','project','job_file','product')
     or length(btrim(coalesce(p_resource_id,''))) not between 1 and 200
     or length(btrim(coalesce(p_item_name,''))) not between 1 and 160
     or length(btrim(coalesce(p_label,''))) not between 1 and 120
     or p_token_hash !~ '^[0-9a-f]{64}$'
     or length(btrim(coalesce(p_responsible_email,''))) not between 3 and 254 then
    raise exception 'Invalid QR asset details' using errcode = '22023';
  end if;
  select u.id into v_responsible
  from auth.users u
  join myshift_private.myshift_personal_workspace_access a on a.user_id = u.id
  where lower(u.email) = lower(btrim(p_responsible_email))
  limit 1;
  if v_responsible is null then
    raise exception 'A felelős e-mail címe nem tartozik aktív SAJÁT MYSHIFT-fiókhoz.' using errcode = '22023';
  end if;
  insert into public.sajat_qr_assets(
    owner_id,resource_type,resource_id,item_name,label,company_name,project_number,token_hash
  ) values (
    v_owner,p_resource_type,btrim(p_resource_id),btrim(p_item_name),btrim(p_label),
    nullif(btrim(coalesce(p_company_name,'')),''),nullif(btrim(coalesce(p_project_number,'')),''),p_token_hash
  ) returning id into v_asset;
  insert into public.sajat_qr_responsibles(qr_asset_id,owner_id,responsible_user_id)
  values(v_asset,v_owner,v_responsible);
  insert into public.sajat_qr_access_grants(qr_asset_id,owner_id,grantee_user_id,permission)
  values(v_asset,v_owner,v_responsible,'read');
  return v_asset;
end;
$function$;

create or replace function public.sajat_qr_add_responsible(
  p_qr_asset_id uuid,
  p_responsible_email text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_responsible uuid;
begin
  if v_owner is null or not public.myshift_has_personal_workspace_access() then
    raise exception 'SAJÁT workspace access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.sajat_qr_assets a where a.id = p_qr_asset_id and a.owner_id = v_owner and a.active) then
    raise exception 'QR asset not found' using errcode = '42501';
  end if;
  select u.id into v_responsible
  from auth.users u
  join myshift_private.myshift_personal_workspace_access a on a.user_id = u.id
  where lower(u.email) = lower(btrim(coalesce(p_responsible_email,'')))
  limit 1;
  if v_responsible is null then
    raise exception 'A felelős e-mail címe nem tartozik aktív SAJÁT MYSHIFT-fiókhoz.' using errcode = '22023';
  end if;
  insert into public.sajat_qr_responsibles(qr_asset_id,owner_id,responsible_user_id)
  values(p_qr_asset_id,v_owner,v_responsible) on conflict(qr_asset_id,responsible_user_id) do nothing;
  insert into public.sajat_qr_access_grants(qr_asset_id,owner_id,grantee_user_id,permission,revoked_at)
  values(p_qr_asset_id,v_owner,v_responsible,'read',null)
  on conflict(qr_asset_id,grantee_user_id) do update set revoked_at = null;
  return v_responsible;
end;
$function$;

revoke all on function public.sajat_qr_create_asset(text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.sajat_qr_create_asset(text,text,text,text,text,text,text,text) to authenticated;
revoke all on function public.sajat_qr_add_responsible(uuid,text) from public, anon;
grant execute on function public.sajat_qr_add_responsible(uuid,text) to authenticated;


create or replace function public.sajat_qr_remove_responsible(
  p_qr_asset_id uuid,
  p_responsible_user_id uuid
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare v_owner uuid := auth.uid(); v_count integer;
begin
  if v_owner is null or not public.myshift_has_personal_workspace_access()
     or not exists(select 1 from public.sajat_qr_assets a where a.id=p_qr_asset_id and a.owner_id=v_owner) then
    raise exception 'QR asset owner access required' using errcode = '42501';
  end if;
  select count(*) into v_count from public.sajat_qr_responsibles
    where qr_asset_id=p_qr_asset_id and responsible_user_id<>p_responsible_user_id;
  if v_count < 1 then
    raise exception 'Legalább egy felelősnek minden QR-kódhoz tartoznia kell.' using errcode = '22023';
  end if;
  delete from public.sajat_qr_responsibles
    where qr_asset_id=p_qr_asset_id and responsible_user_id=p_responsible_user_id and owner_id=v_owner;
  update public.sajat_qr_access_grants set revoked_at=now()
    where qr_asset_id=p_qr_asset_id and owner_id=v_owner and grantee_user_id=p_responsible_user_id;
  return true;
end;
$function$;
revoke all on function public.sajat_qr_remove_responsible(uuid,uuid) from public, anon;
grant execute on function public.sajat_qr_remove_responsible(uuid,uuid) to authenticated;



create or replace function public.sajat_qr_mark_report_read(p_report_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not exists (
    select 1 from public.sajat_qr_fault_reports r
    where r.id = p_report_id and (
      r.owner_id = auth.uid()
      or exists (
        select 1 from public.sajat_qr_responsibles x
        where x.qr_asset_id = r.qr_asset_id and x.responsible_user_id = auth.uid()
      )
      or exists (
        select 1 from public.sajat_qr_access_grants g
        where g.qr_asset_id = r.qr_asset_id and g.grantee_user_id = auth.uid() and g.revoked_at is null
      )
    )
  ) then
    raise exception 'Hibajegy-hozzáférés szükséges.' using errcode = '42501';
  end if;
  insert into public.sajat_qr_fault_report_reads(report_id,user_id,read_at)
  values(p_report_id,auth.uid(),now())
  on conflict(report_id,user_id) do update set read_at = excluded.read_at;
  return true;
end;
$function$;
revoke all on function public.sajat_qr_mark_report_read(uuid) from public, anon;
grant execute on function public.sajat_qr_mark_report_read(uuid) to authenticated;

create or replace function public.sajat_qr_update_details(
  p_qr_asset_id uuid,
  p_technical_details text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.myshift_has_personal_workspace_access()
     or length(coalesce(p_technical_details,'')) > 8000 then
    raise exception 'Érvénytelen vagy jogosulatlan művelet.' using errcode = '42501';
  end if;
  update public.sajat_qr_assets
    set technical_details = coalesce(p_technical_details,''), updated_at = now()
    where id = p_qr_asset_id and owner_id = auth.uid();
  if not found then raise exception 'QR asset not found' using errcode = '42501'; end if;
  return true;
end;
$function$;
revoke all on function public.sajat_qr_update_details(uuid,text) from public, anon;
grant execute on function public.sajat_qr_update_details(uuid,text) to authenticated;

create or replace function public.sajat_qr_rotate_token(
  p_qr_asset_id uuid,
  p_token_hash text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.myshift_has_personal_workspace_access()
     or p_token_hash !~ '^[0-9a-f]{64}
-- A fényképek nem nyilvánosak; csak a szerveroldali Edge Function használhatja.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'sajat-qr-fault-photos',
  'sajat-qr-fault-photos',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp','image/heic']
)
on conflict(id) do nothing;

-- A munkalapok és műszaki dokumentumok külön privát tárhelyen maradnak.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'sajat-qr-documents',
  'sajat-qr-documents',
  false,
  10485760,
  array[
    'application/pdf','image/jpeg','image/png','image/webp','image/heic',
    'text/plain','text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict(id) do nothing;
 then
    raise exception 'Érvénytelen vagy jogosulatlan QR-művelet.' using errcode = '42501';
  end if;
  update public.sajat_qr_assets
    set token_hash = p_token_hash, active = true, updated_at = now()
    where id = p_qr_asset_id and owner_id = auth.uid();
  if not found then raise exception 'QR asset not found' using errcode = '42501'; end if;
  return true;
end;
$function$;
revoke all on function public.sajat_qr_rotate_token(uuid,text) from public, anon;
grant execute on function public.sajat_qr_rotate_token(uuid,text) to authenticated;


-- A fényképek nem nyilvánosak; csak a szerveroldali Edge Function használhatja.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'sajat-qr-fault-photos',
  'sajat-qr-fault-photos',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp','image/heic']
)
on conflict(id) do nothing;

-- A munkalapok és műszaki dokumentumok külön privát tárhelyen maradnak.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values(
  'sajat-qr-documents',
  'sajat-qr-documents',
  false,
  10485760,
  array[
    'application/pdf','image/jpeg','image/png','image/webp','image/heic',
    'text/plain','text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict(id) do nothing;
