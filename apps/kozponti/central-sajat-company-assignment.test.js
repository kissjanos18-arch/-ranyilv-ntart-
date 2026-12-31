"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "central.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");

test("KÖZPONTI manages a separate one-company SAJÁT classification", () => {
  assert.match(source, /myshift_platform_sajat_company_overview/);
  assert.match(source, /myshift_platform_set_sajat_user_company/);
  assert.match(source, /SAJÁT QR-cégbesorolás/);
  assert.match(source, /companyAssignments/);
  assert.match(source, /organization_id/);
});

test("central company assignment does not mutate CÉGES memberships", () => {
  assert.match(source, /myshift_platform_set_sajat_user_company/);
  assert.doesNotMatch(source, /\.from\(["']organization_members["']\)\.insert/);
  assert.doesNotMatch(source, /\.from\(["']organization_members["']\)\.update/);
});

test("the existing platform-admin access boundary remains in place", () => {
  assert.match(source, /myshift_is_platform_admin/);
  assert.match(source, /isCurrentAdminContext/);
  assert.match(source, /central-account-action/);
});

test("platform admins can create a company for the separate SAJÁT QR classification", () => {
  assert.match(source, /myshift_platform_create_sajat_qr_company/);
  assert.match(source, /createSajatQrCompany/);
  assert.match(html, /id="central-company-create-form"/);
  assert.match(html, /id="central-company-new-name"/);
  assert.match(html, /Cég létrehozása/);
  assert.match(source, /CÉGES-fiókhozzáférést nem adtunk/);
});
