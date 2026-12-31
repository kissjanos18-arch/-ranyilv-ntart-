"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const sql = fs.readFileSync(path.join(__dirname, "20261231180000_sajat_qr_company_creation.sql"), "utf8").toLowerCase();

test("only platform administrators can create QR classification companies", () => {
  assert.match(sql, /function public\.myshift_platform_create_sajat_qr_company\(p_name text\)/);
  assert.match(sql, /if not public\.myshift_is_platform_admin\(\) then/);
  assert.match(sql, /length\(v_name\) not between 2 and 120/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /lower\(btrim\(o\.name\)\) = lower\(v_name\)/);
});
test("company creation does not grant CÉGES membership or modify existing memberships", () => {
  assert.match(sql, /insert into public\.organizations\(name, slug, created_by\)/);
  assert.doesNotMatch(sql, /insert into public\.organization_members|update public\.organization_members/);
  assert.match(sql, /szándékosan nem készül organization_members rekord/);
});
test("anonymous and public execution are revoked; authenticated execution remains available", () => {
  assert.match(sql, /revoke all on function public\.myshift_platform_create_sajat_qr_company\(text\) from public, anon/);
  assert.match(sql, /grant execute on function public\.myshift_platform_create_sajat_qr_company\(text\) to authenticated/);
});
