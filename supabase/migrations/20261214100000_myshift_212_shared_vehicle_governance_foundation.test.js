"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const sql = fs.readFileSync(path.join(__dirname, "20261214100000_myshift_212_shared_vehicle_governance_foundation.sql"), "utf8");
const lower = sql.toLowerCase();

test("shared vehicle foundation is additive and leaves existing personal/company vehicle data untouched", () => {
  for (const table of ["shared_vehicles", "shared_vehicle_access", "shared_vehicle_requests", "shared_vehicle_odometer_events", "shared_vehicle_audit_log"]) {
    assert.ok(lower.includes("create table if not exists public." + table));
    assert.ok(lower.includes("alter table public." + table + " enable row level security"));
  }
  assert.ok(!lower.includes("drop table"));
  assert.ok(!lower.includes("truncate table"));
  assert.ok(!lower.includes("delete from public.organization_vehicles"));
  assert.ok(!lower.includes("delete from public.organization_drives"));
  assert.ok(!lower.includes("insert into public.shared_vehicles"));
});

test("plate matching is normalized but not a globally unique vehicle key", () => {
  assert.ok(lower.includes("normalized_plate text generated always as"));
  assert.ok(lower.includes("shared_vehicles_plate_lookup_idx"));
  assert.ok(!lower.includes("create unique index if not exists shared_vehicles_plate"));
  assert.ok(lower.includes("a rendszám önmagában nem bizonyítja"));
});

test("each shared vehicle has exactly one private-user or company owner", () => {
  assert.ok(lower.includes("shared_vehicles_exactly_one_owner"));
  assert.ok(lower.includes("owner_user_id uuid references auth.users"));
  assert.ok(lower.includes("owner_organization_id uuid references public.organizations"));
  assert.ok(lower.includes("myshift_is_org_manager(owner_organization_id)"));
});

test("RLS and least-privilege grants protect access, requests, odometer events and audit history", () => {
  for (const table of ["shared_vehicle_access", "shared_vehicle_requests", "shared_vehicle_odometer_events", "shared_vehicle_audit_log"]) {
    assert.ok(lower.includes("revoke all on public." + table + " from anon, authenticated"));
    assert.ok(lower.includes("grant select on public." + table + " to authenticated"));
  }
  assert.ok(lower.includes("owner_user_id = auth.uid()"));
  assert.ok(lower.includes("myshift_can_access_shared_vehicle(vehicle_id)"));
  assert.ok(lower.includes("requester_user_id = auth.uid()"));
  assert.ok(lower.includes("myshift_is_platform_admin()"));
});

test("access requests use server-side approval and cross-company approval requires platform admin", () => {
  assert.ok(lower.includes("function public.myshift_request_shared_vehicle_access"));
  assert.ok(lower.includes("myshift_is_org_manager(p_requester_organization_id)"));
  assert.ok(lower.includes("function public.myshift_review_shared_vehicle_request"));
  assert.ok(lower.includes("if v_cross_company then"));
  assert.ok(lower.includes("különböző vállalatok közötti megosztást csak a platform-főadmin"));
  assert.ok(lower.includes("owner_user_id <> auth.uid()"));
});

test("vehicle creation and metadata changes are automatically audit logged", () => {
  assert.ok(lower.includes("function public.myshift_audit_shared_vehicle_change"));
  assert.ok(lower.includes("'vehicle_created'"));
  assert.ok(lower.includes("'vehicle_updated'"));
  assert.ok(lower.includes("after insert or update on public.shared_vehicles"));
});

test("pending access requests can be cancelled by their requester or organization manager", () => {
  assert.ok(lower.includes("function public.myshift_cancel_shared_vehicle_request"));
  assert.ok(lower.includes("access_request_cancelled"));
  assert.ok(lower.includes("kérelmező vagy a kérelmező cég vezetője"));
});

test("access revocation is server-authorized and audit logged", () => {
  assert.ok(lower.includes("function public.myshift_revoke_shared_vehicle_access"));
  assert.ok(lower.includes("set status = 'revoked'"));
  assert.ok(lower.includes("'access_revoked'"));
});

test("deleted users do not leave stale direct grants, while historical actor ids remain auditable", () => {
  assert.ok(lower.includes("user_id uuid references auth.users(id) on delete cascade"));
  assert.ok(lower.includes("requester_user_id uuid references auth.users(id) on delete set null"));
  assert.ok(lower.includes("kérelmező fiókja már nem aktív"));
  assert.ok(lower.includes("owner_user_id uuid, -- retained as an ownership reference; account deletion must not be blocked"));
  assert.ok(!lower.includes("owner_user_id uuid references auth.users(id) on delete restrict"));
});

test("odometer writes are serialized, monotonic and idempotent", () => {
  assert.ok(lower.includes("function public.myshift_record_shared_vehicle_odometer"));
  assert.ok(lower.includes("for update"));
  assert.ok(lower.includes("unique (vehicle_id, idempotency_key)"));
  assert.ok(lower.includes("v_odometer_km := round(p_odometer_km, 1)"));
  assert.ok(lower.includes("v_odometer_km < v_vehicle.current_odometer_km"));
  assert.ok(lower.includes("myshift_can_write_shared_vehicle(p_vehicle_id)"));
  assert.ok(lower.includes("previous_odometer_km"));
});

test("ordinary client updates cannot transfer shared vehicle ownership", () => {
  assert.ok(lower.includes("myshift_guard_shared_vehicle_identity"));
  assert.ok(lower.includes("new.owner_user_id is distinct from old.owner_user_id"));
  assert.ok(lower.includes("new.owner_organization_id is distinct from old.owner_organization_id"));
});

test("platform-admin governance reuses the existing platform-admin authority without changing company roles", () => {
  assert.ok(lower.includes("public.myshift_is_platform_admin()"));
  assert.ok(!lower.includes("company_owner = true"));
});
