"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const sql = fs.readFileSync(path.join(__dirname, "20261231170000_sajat_qr_company_responsibles.sql"), "utf8");
const lower = sql.toLowerCase();

test("central SAJÁT company assignment is separate from CÉGES membership", () => {
  assert.match(lower, /create table if not exists public\.myshift_sajat_user_company_assignments/);
  assert.match(lower, /user_id uuid primary key/);
  assert.match(lower, /organization_id uuid not null references public\.organizations/);
  assert.match(lower, /alter table public\.myshift_sajat_user_company_assignments enable row level security/);
  assert.match(lower, /revoke all on public\.myshift_sajat_user_company_assignments from anon, authenticated/);
  assert.doesNotMatch(lower, /insert into public\.organization_members|update public\.organization_members/);
});

test("only platform administrators can set or inspect central SAJÁT company assignments", () => {
  assert.match(lower, /function public\.myshift_platform_set_sajat_user_company/);
  assert.match(lower, /if not public\.myshift_is_platform_admin\(\) then/);
  assert.match(lower, /function public\.myshift_platform_sajat_company_overview/);
  assert.match(lower, /grant execute on function public\.myshift_platform_set_sajat_user_company\(uuid,uuid\) to authenticated/);
});

test("a SAJÁT account can see only named users assigned to its one company", () => {
  assert.match(lower, /function public\.myshift_sajat_company_users/);
  assert.match(lower, /where a\.user_id = auth\.uid\(\)/);
  assert.match(lower, /a\.organization_id = v_company_id/);
  assert.match(lower, /'user_id', u\.id/);
  assert.match(lower, /'name', coalesce/);
  assert.doesNotMatch(lower, /'email', u\.email/);
  assert.match(lower, /myshift_has_personal_workspace_access/);
});

test("QR assets retain their creation-time company so later reassignment cannot mix teams", () => {
  assert.ok(lower.includes("add column if not exists company_id uuid references public.organizations"));
  assert.match(lower, /token_hash,company_id/);
  assert.match(lower, /p_token_hash,v_company_id/);
  assert.ok(lower.includes("coalesce(asset.company_id, assignment.organization_id)"));
});

test("QR creation validates all selected responsible users belong to the same assigned company", () => {
  assert.match(lower, /function public\.sajat_qr_create_asset_by_users/);
  assert.match(lower, /p_responsible_user_ids uuid\[\]/);
  assert.match(lower, /a\.organization_id = v_company_id/);
  assert.match(lower, /insert into public\.sajat_qr_responsibles/);
  assert.match(lower, /insert into public\.sajat_qr_access_grants/);
  assert.match(lower, /function public\.sajat_qr_add_responsibles_by_users/);
});

test("all new privileged RPCs revoke public and anonymous execution", () => {
  for (const fn of [
    "myshift_platform_sajat_company_overview",
    "myshift_platform_set_sajat_user_company",
    "myshift_sajat_company_users",
    "sajat_qr_create_asset_by_users",
    "sajat_qr_add_responsibles_by_users"
  ]) {
    assert.match(lower, new RegExp("revoke all on function public\\." + fn));
    assert.match(lower, new RegExp("grant execute on function public\\." + fn));
  }
});

test("the migration is additive and does not change existing company membership or personal data", () => {
  assert.doesNotMatch(lower, /\b(drop table|truncate table|delete from public\.(myshift_user_data|organization_members)|update public\.(myshift_user_data|organization_members))\b/);
  const tags = lower.match(/\$function\$/g) || [];
  assert.equal(tags.length % 2, 0);
});
