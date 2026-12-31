-- SAJÁT QR: központi cégbesorolás és név szerinti felelős-választás.
-- Külön besorolás: nem hoz létre organization_members tagságot és nem ad CÉGES-hozzáférést.

create table if not exists public.myshift_sajat_user_company_assignments (
  user_id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  assigned_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists myshift_sajat_user_company_org_idx
  on public.myshift_sajat_user_company_assignments(organization_id, user_id);

-- A QR eszköz cége a létrehozáskor rögzül; későbbi felhasználói átsorolás
-- nem keverheti össze az adott QR felelőseit több vállalkozásból.
alter table public.sajat_qr_assets
  add column if not exists company_id uuid references public.organizations(id) on delete set null;
create index if not exists sajat_qr_assets_company_idx
  on public.sajat_qr_assets(company_id) where company_id is not null;

alter table public.myshift_sajat_user_company_assignments enable row level security;
revoke all on public.myshift_sajat_user_company_assignments from anon, authenticated;

create or replace function public.myshift_platform_sajat_company_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if not public.myshift_is_platform_admin() then
    raise exception 'Nincs jogosultság a központi adminisztrációhoz'
      using errcode = '42501';
  end if;
  return jsonb_build_object(
    'companies', coalesce((
      select jsonb_agg(jsonb_build_object('id',o.id,'name',o.name) order by o.name)
      from public.organizations o
    ), '[]'::jsonb),
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', access.user_id,
        'public_id', p.public_id,
        'organization_id', a.organization_id,
        'organization_name', o.name
      ) order by o.name nulls last, p.public_id)
      from myshift_private.myshift_personal_workspace_access access
      join public.myshift_platform_user_ids p on p.user_id = access.user_id
      left join public.myshift_sajat_user_company_assignments a on a.user_id = access.user_id
      left join public.organizations o on o.id = a.organization_id
    ), '[]'::jsonb),
    'generated_at', now()
  );
end;
$function$;

create or replace function public.myshift_platform_set_sajat_user_company(
  p_user_id uuid,
  p_organization_id uuid
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not public.myshift_is_platform_admin() then
    raise exception 'Nincs jogosultság a központi adminisztrációhoz'
      using errcode = '42501';
  end if;
  if p_user_id is null then
    raise exception 'Hiányzó felhasználó' using errcode = '22023';
  end if;
  if not exists (
    select 1 from myshift_private.myshift_personal_workspace_access a
    where a.user_id = p_user_id
  ) then
    raise exception 'A felhasználó nem rendelkezik aktív SAJÁT-hozzáféréssel'
      using errcode = '22023';
  end if;
  if p_organization_id is null then
    delete from public.myshift_sajat_user_company_assignments
    where user_id = p_user_id;
    return true;
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'A kiválasztott vállalkozás nem található' using errcode = '22023';
  end if;
  insert into public.myshift_sajat_user_company_assignments(user_id,organization_id,assigned_by)
  values (p_user_id,p_organization_id,auth.uid())
  on conflict(user_id) do update
    set organization_id = excluded.organization_id,
        assigned_by = excluded.assigned_by,
        updated_at = now();
  return true;
end;
$function$;

create or replace function public.myshift_sajat_company_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_company_id uuid;
  v_company_name text;
begin
  if auth.uid() is null or not public.myshift_has_personal_workspace_access() then
    raise exception 'SAJÁT workspace access required' using errcode = '42501';
  end if;
  select a.organization_id, o.name into v_company_id, v_company_name
  from public.myshift_sajat_user_company_assignments a
  join public.organizations o on o.id = a.organization_id
  where a.user_id = auth.uid();
  if v_company_id is null then
    return jsonb_build_object('company', null, 'users', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'company', jsonb_build_object('id',v_company_id,'name',v_company_name),
    'users', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', u.id,
        'name', coalesce(
          nullif(trim(d.data #>> '{settings,name}'),''),
          nullif(trim(u.raw_user_meta_data->>'name'),''),
          nullif(trim(u.raw_user_meta_data->>'full_name'),''),
          'Név nincs megadva'
        )
      ) order by coalesce(
          nullif(trim(d.data #>> '{settings,name}'),''),
          nullif(trim(u.raw_user_meta_data->>'name'),''),
          nullif(trim(u.raw_user_meta_data->>'full_name'),''),
          'Név nincs megadva'
        ))
      from public.myshift_sajat_user_company_assignments a
      join auth.users u on u.id = a.user_id
      join myshift_private.myshift_personal_workspace_access access on access.user_id = u.id
      left join public.myshift_user_data d on d.user_id = u.id
      where a.organization_id = v_company_id
        and u.deleted_at is null
        and (u.banned_until is null or u.banned_until <= now())
        and u.is_anonymous = false
        and u.email_confirmed_at is not null
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function public.sajat_qr_create_asset_by_users(
  p_resource_type text,
  p_resource_id text,
  p_item_name text,
  p_label text,
  p_company_name text,
  p_project_number text,
  p_token_hash text,
  p_responsible_user_ids uuid[]
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_company_id uuid;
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
     or coalesce(cardinality(p_responsible_user_ids),0) < 1
     or cardinality(p_responsible_user_ids) > 50 then
    raise exception 'Érvénytelen QR-adatok vagy felelőslista' using errcode = '22023';
  end if;
  select organization_id into v_company_id
  from public.myshift_sajat_user_company_assignments where user_id = v_owner;
  if v_company_id is null then
    raise exception 'A SAJÁT-fiókhoz előbb céget kell rendelni a KÖZPONTI felületen.' using errcode = '42501';
  end if;
  if exists (
    select 1
    from unnest(p_responsible_user_ids) selected(user_id)
    left join public.myshift_sajat_user_company_assignments a
      on a.user_id = selected.user_id and a.organization_id = v_company_id
    left join myshift_private.myshift_personal_workspace_access access
      on access.user_id = selected.user_id
    left join auth.users u on u.id = selected.user_id
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and u.is_anonymous = false
      and u.email_confirmed_at is not null
    where selected.user_id is null or a.user_id is null or access.user_id is null or u.id is null
  ) then
    raise exception 'Csak ugyanahhoz a céghez rendelt, aktív SAJÁT-felhasználó választható felelősnek.'
      using errcode = '42501';
  end if;
  insert into public.sajat_qr_assets(
    owner_id,resource_type,resource_id,item_name,label,company_name,project_number,token_hash,company_id
  ) values (
    v_owner,p_resource_type,btrim(p_resource_id),btrim(p_item_name),btrim(p_label),
    nullif(btrim(coalesce(p_company_name,'')),''),nullif(btrim(coalesce(p_project_number,'')),''),p_token_hash,v_company_id
  ) returning id into v_asset;
  insert into public.sajat_qr_responsibles(qr_asset_id,owner_id,responsible_user_id)
  select v_asset,v_owner,selected.user_id
  from (select distinct unnest(p_responsible_user_ids) as user_id) selected
  on conflict(qr_asset_id,responsible_user_id) do nothing;
  insert into public.sajat_qr_access_grants(qr_asset_id,owner_id,grantee_user_id,permission)
  select v_asset,v_owner,selected.user_id,'read'
  from (select distinct unnest(p_responsible_user_ids) as user_id) selected
  on conflict(qr_asset_id,grantee_user_id) do update set revoked_at = null;
  return v_asset;
end;
$function$;

create or replace function public.sajat_qr_add_responsibles_by_users(
  p_qr_asset_id uuid,
  p_responsible_user_ids uuid[]
) returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_company_id uuid;
  v_added integer;
begin
  if v_owner is null or not public.myshift_has_personal_workspace_access() then
    raise exception 'SAJÁT workspace access required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_responsible_user_ids),0) < 1 or cardinality(p_responsible_user_ids) > 50 then
    raise exception 'Legalább egy felelőst válassz ki.' using errcode = '22023';
  end if;
  select coalesce(asset.company_id, assignment.organization_id) into v_company_id
  from public.sajat_qr_assets asset
  left join public.myshift_sajat_user_company_assignments assignment on assignment.user_id = v_owner
  where asset.id = p_qr_asset_id and asset.owner_id = v_owner and asset.active;
  if v_company_id is null then
    raise exception 'QR-eszköz vagy cég-hozzárendelés nem található.' using errcode = '42501';
  end if;
  if exists (
    select 1
    from unnest(p_responsible_user_ids) selected(user_id)
    left join public.myshift_sajat_user_company_assignments a
      on a.user_id = selected.user_id and a.organization_id = v_company_id
    left join myshift_private.myshift_personal_workspace_access access
      on access.user_id = selected.user_id
    left join auth.users u on u.id = selected.user_id
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and u.is_anonymous = false
      and u.email_confirmed_at is not null
    where selected.user_id is null or a.user_id is null or access.user_id is null or u.id is null
  ) then
    raise exception 'Csak ugyanahhoz a céghez rendelt, aktív SAJÁT-felhasználó választható felelősnek.'
      using errcode = '42501';
  end if;
  update public.sajat_qr_assets set company_id = v_company_id
  where id = p_qr_asset_id and owner_id = v_owner and company_id is null;
  insert into public.sajat_qr_responsibles(qr_asset_id,owner_id,responsible_user_id)
  select p_qr_asset_id,v_owner,selected.user_id
  from (select distinct unnest(p_responsible_user_ids) as user_id) selected
  on conflict(qr_asset_id,responsible_user_id) do nothing;
  get diagnostics v_added = row_count;
  insert into public.sajat_qr_access_grants(qr_asset_id,owner_id,grantee_user_id,permission,revoked_at)
  select p_qr_asset_id,v_owner,selected.user_id,'read',null
  from (select distinct unnest(p_responsible_user_ids) as user_id) selected
  on conflict(qr_asset_id,grantee_user_id) do update set revoked_at = null;
  return v_added;
end;
$function$;

revoke all on function public.myshift_platform_sajat_company_overview() from public, anon;
revoke all on function public.myshift_platform_set_sajat_user_company(uuid,uuid) from public, anon;
revoke all on function public.myshift_sajat_company_users() from public, anon;
revoke all on function public.sajat_qr_create_asset_by_users(text,text,text,text,text,text,text,uuid[]) from public, anon;
revoke all on function public.sajat_qr_add_responsibles_by_users(uuid,uuid[]) from public, anon;
grant execute on function public.myshift_platform_sajat_company_overview() to authenticated;
grant execute on function public.myshift_platform_set_sajat_user_company(uuid,uuid) to authenticated;
grant execute on function public.myshift_sajat_company_users() to authenticated;
grant execute on function public.sajat_qr_create_asset_by_users(text,text,text,text,text,text,text,uuid[]) to authenticated;
grant execute on function public.sajat_qr_add_responsibles_by_users(uuid,uuid[]) to authenticated;
