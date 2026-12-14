"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const sql = fs.readFileSync(path.join(__dirname, "20261214100000_myshift_212_shared_vehicle_governance_foundation.sql"), "utf8");

test("shared vehicle foundation is additive and does not migrate personal or company vehicle rows", () => {
  for (const table of ["shared_vehicles", "shared_vehicle_access", "shared_vehicle_requests", "shared_vehicle_odometer_events", "shared_vehicle_audit_log"]) {
    assert.match(sql, new RegExp("create table if not exists public\\." + table));
  }
  assert.doesNotMatch(sql, /drop table|truncate table|delete from public\\.(?:organization_vehicles|organization_drives|personal_vehicles)/i);
  assert.doesNotMatch(sql, /insert into public\\.shared_vehicles[\\s\\S]*?select[\\s\\S]*?organization_vehicles/i);
});

test("plate matching is normalized but intentionally not globally unique", () => {
  assert.match(sql, /normalized_plate text generated always as/);
  assert.match(sql, /shared_vehicles_plate_lookup_idx/);
  assert.doesNotMatch(sql, /create unique index[^;]*on public\\.shared_vehicles\\s*\\(normalized_plate/i);
  assert.match(sql, /a rendszám önmagában nem bizonyítja/i);
});

test("shared vehicle ownership is exactly one private user or company", () => {
  assert.match(sql, /shared_vehicles_exactly_one_owner/);
  assert.match(sql, /owner_user_id uuid references auth\\.users/);
  assert.match(sql, /owner_organization_id uuid references public\\.organizations/);
  assert.match(sql, /myshift_is_org_manager\\(owner_organization_id\\)/);
});

test("all shared vehicle tables enable RLS and use scoped read policies", () => {
  for (const table of ["shared_vehicles", "shared_vehicle_access", "shared_vehicle_requests", "shared_vehicle_odometer_events", "shared_vehicle_audit_log"]) {
    assert.match(sql, new RegExp("alter table public\\." + table + " enable row level security", "i"));
  }
  assert.match(sql, /myshift_can_access_shared_vehicle\\(id\\)/);
  assert.match(sql, /requester_user_id = auth\\.uid\\(\\)/);
  assert.match(sql, /myshift_is_platform_admin\\(\\)/);
});

test("direct writes to grants, requests, odometer events and audit log are not exposed", () => {
  assert.match(sql, /revoke all on public\\.shared_vehicle_access from anon, authenticated/i);
  assert.match(sql, /revoke all on public\\.shared_vehicle_requests from anon, authenticated/i);
  assert.match(sql, /revoke all on public\\.shared_vehicle_odometer_events from anon, authenticated/i);
  assert.match(sql, /revoke all on public\\.shared_vehicle_audit_log from anon, authenticated/i);
  assert.match(sql, /grant select on public\\.shared_vehicle_requests to authenticated/i);
});

test("access requests are created through a server-validated RPC and cross-company approvals require platform admin", () => {
  assert.match(sql, /function public\\.myshift_request_shared_vehicle_access/);
  assert.match(sql, /public\\.myshift_is_org_manager\\(p_requester_organization_id\\)/);
  assert.match(sql, /function public\\.myshift_review_shared_vehicle_request/);
  assert.match(sql, /if v_cross_company then[\\s\\S]*?myshift_is_platform_admin/);
  assert.match(sql, /owner_user_id <> auth\\.uid\\(\\)/);
});

test("odometer writes are serialized, monotonic and idempotent", () => {
  assert.match(sql, /function public\\.myshift_record_shared_vehicle_odometer/);
  assert.match(sql, /for update/);
  assert.match(sql, /unique \(vehicle_id, idempotency_key\)/);
  assert.match(sql, /p_odometer_km < v_vehicle\\.current_odometer_km/);
  assert.match(sql, /myshift_can_write_shared_vehicle\\(p_vehicle_id\\)/);
  assert.match(sql, /previous_odometer_km/);
});

test("shared vehicle owner identity cannot be reassigned through ordinary client updates", () => {
  assert.match(sql, /myshift_guard_shared_vehicle_identity/);
  assert.match(sql, /new\\.owner_user_id is distinct from old\\.owner_user_id/);
  assert.match(sql, /new\\.owner_organization_id is distinct from old\\.owner_organization_id/);
});

test("platform-admin access remains based on the existing server-side platform-admin function", () => {
  assert.match(sql, /public\\.myshift_is_platform_admin\\(\\)/);
  assert.doesNotMatch(sql, /company_owner.*platform_admin|platform_admin.*company_owner/i);
});
