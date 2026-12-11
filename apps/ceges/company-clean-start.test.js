"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const corePromise = import("../../supabase/functions/reset-company-workspace/core.js");
const functionSource = fs.readFileSync(path.join(__dirname, "..", "..", "supabase", "functions", "reset-company-workspace", "index.ts"), "utf8");
const companySource = fs.readFileSync(path.join(__dirname, "company.js"), "utf8");
const serviceWorker = fs.readFileSync(path.join(__dirname, "service-worker.js"), "utf8");

const org = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const project = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const file = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

test("company clean-start requires an active company manager and never elevates platform-admin status", async () => {
  const core = await corePromise;
  for (const role of ["admin", "company_admin", "company_owner"]) {
    assert.equal(core.isCompanyCleanStartManager({ status: "active", role }), true);
  }
  assert.equal(core.isCompanyCleanStartManager({ status: "active", role: "worker", permissions: { company_owner: true } }), true);
  assert.equal(core.isCompanyCleanStartManager({ status: "active", role: "worker" }), false);
  assert.equal(core.isCompanyCleanStartManager({ status: "suspended", role: "company_owner" }), false);
  assert.equal(core.isCompanyCleanStartManager({ status: "active", role: "worker", isPlatformAdmin: true }), false);
});

test("clean-start preserves the protected Műhely base project", async () => {
  const core = await corePromise;
  assert.equal(core.isCompanyCleanStartBaseProject("Műhely"), true);
  assert.equal(core.isCompanyCleanStartBaseProject("  MŰHELY  "), true);
  assert.equal(core.isCompanyCleanStartBaseProject("Műhely 2"), false);
  assert.equal(core.isCompanyCleanStartBaseProject("Új projekt"), false);
});

test("company clean-start marker is stable, organization-scoped and a valid UUID", async () => {
  const core = await corePromise;
  const first = await core.companyCleanStartMarkerId(org);
  const second = await core.companyCleanStartMarkerId(org);
  const other = await core.companyCleanStartMarkerId("dddddddd-dddd-4ddd-8ddd-dddddddddddd");
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(first, second);
  assert.notEqual(first, other);
});

test("JOB FILE storage paths are constrained to exactly one organization/project/file UUID", async () => {
  const core = await corePromise;
  const valid = org + "/" + project + "/" + file;
  assert.equal(core.assertCompanyJobFilePath(org, valid), valid);
  assert.throws(() => core.assertCompanyJobFilePath(org, "dddddddd-dddd-4ddd-8ddd-dddddddddddd/" + project + "/" + file));
  assert.throws(() => core.assertCompanyJobFilePath(org, org + "/" + project + "/../" + file));
  assert.throws(() => core.assertCompanyJobFilePath(org, org + "/" + project + "/" + file + "/extra"));
});

test("JOB FILE listing traverses only project folders and paginates file objects", async () => {
  const core = await corePromise;
  const projectTwo = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const names = Array.from({ length: 1001 }, (_, index) =>
    index === 0 ? file : (index + 1).toString(16).padStart(8, "0") + "-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
  );
  const calls = [];
  const bucket = {
    async list(prefix, options) {
      calls.push({ prefix, offset: options.offset, limit: options.limit });
      if (prefix === org) return { data: [{ name: project, id: null }, { name: projectTwo, id: null }], error: null };
      if (prefix === org + "/" + projectTwo) return { data: [], error: null };
      const offset = options.offset;
      return {
        data: names.slice(offset, offset + 1000).map(name => ({ name, id: "storage-object" })),
        error: null
      };
    }
  };
  const paths = await core.listCompanyJobFileStoragePaths(bucket, org);
  assert.equal(paths.length, 1001);
  assert.ok(paths.every(item => item.startsWith(org + "/" + project + "/")));
  assert.ok(calls.some(call => call.prefix === org + "/" + project && call.offset === 1000));
});

test("JOB FILE listing fails closed on unexpected nested folders", async () => {
  const core = await corePromise;
  const bucket = {
    async list(prefix) {
      if (prefix === org) return { data: [{ name: project, id: null }], error: null };
      return { data: [{ name: "nested", id: null }], error: null };
    }
  };
  await assert.rejects(() => core.listCompanyJobFileStoragePaths(bucket, org), /könyvtárszerkezete/);
});

test("JOB FILE removal uses Storage API in batches and validates every path", async () => {
  const core = await corePromise;
  const paths = Array.from({ length: 1001 }, (_, index) =>
    org + "/" + project + "/" + (index + 1).toString(16).padStart(8, "0") + "-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
  );
  const batches = [];
  const bucket = { async remove(batch) { batches.push(batch); return { data: batch, error: null }; } };
  const removed = await core.removeCompanyJobFileStoragePaths(bucket, org, paths);
  assert.equal(removed, 1001);
  assert.deepEqual(batches.map(batch => batch.length), [1000, 1]);
  await assert.rejects(() => core.removeCompanyJobFileStoragePaths(bucket, org, [project + "/" + file + "/" + file]), /tárhelyútvonala/);
});

test("server reset touches only operational records and keeps organization, membership, payroll and other company data", async () => {
  const core = await corePromise;
  assert.deepEqual(core.COMPANY_CLEAN_START_DELETE_TABLES, [
    "organization_work_entry_edit_requests",
    "organization_work_entries",
    "organization_job_files",
    "organization_job_folders",
    "organization_projects"
  ]);
  for (const preserved of [
    "organizations", "organization_members", "organization_invitations",
    "organization_work_groups", "organization_payroll_settings",
    "organization_payroll_monthly_adjustments", "organization_vehicles",
    "organization_drives", "organization_drive_sessions",
    "organization_drive_gps_points", "organization_shift_assignments",
    "organization_notifications"
  ]) assert.ok(core.COMPANY_CLEAN_START_PRESERVED_TABLES.includes(preserved));
  assert.match(functionSource, /\.from\(table\)\.delete\(\)\.eq\("organization_id", organizationId\)/);
  assert.match(functionSource, /COMPANY_CLEAN_START_DELETE_TABLES\\.filter/);
  assert.match(functionSource, /isCompanyCleanStartBaseProject/);
  assert.match(functionSource, /Fotók/);
  assert.match(functionSource, /Munkalapok/);
  assert.match(functionSource, /\.from\("organization_projects"\)\.delete\(\)/);
  assert.doesNotMatch(functionSource, /\.from\("organization_members"\)\.delete\(/);
  assert.doesNotMatch(functionSource, /\.from\("organizations"\)\.delete\(/);
  assert.doesNotMatch(functionSource, /\.from\("organization_payroll_settings"\)\.delete\(/);
  assert.doesNotMatch(functionSource, /\.from\("organization_drives"\)\.delete\(/);
  assert.match(functionSource, /organization_audit_log/);
  assert.match(functionSource, /COMPANY_CLEAN_START_AUDIT_TABLES/);
});

test("company workspace blocks old-data views until the server confirms clean start", () => {
  const selectStart = companySource.indexOf("async function myshiftCompanySelectOrganization(");
  const cleanStartCall = companySource.indexOf("await myshiftCompanyEnsureCleanStart(organizationId,isCurrent)", selectStart);
  const firstWorkLoad = companySource.indexOf("await myshiftCompanyLoadWorkEntries()", selectStart);
  const firstAuditLoad = companySource.indexOf("await myshiftCompanyLoadAudit(organizationId)", selectStart);
  assert.ok(selectStart >= 0 && cleanStartCall > selectStart);
  assert.ok(firstWorkLoad > cleanStartCall);
  assert.ok(firstAuditLoad > cleanStartCall);
  assert.match(companySource, /functions\.invoke\("reset-company-workspace"/);
  assert.match(functionSource, /company-clean-start-admin-required/);
  assert.match(serviceWorker, /const CACHE_VERSION = "v29";/);
});

test("clean-start server checks active company manager and does not use platform-admin as company authority", () => {
  assert.match(functionSource, /isCompanyCleanStartManager\(membership\)/);
  assert.match(functionSource, /select\("role,permissions,status"\)/);
  assert.match(functionSource, /organization_members/);
  assert.doesNotMatch(functionSource, /myshift_is_platform_admin/);
  assert.match(functionSource, /getUserById\(actor\.id\)/);
});

test("company clean-start uses the Storage API, removes only the organization prefix and verifies the bucket is empty", () => {
  assert.match(functionSource, /admin\.storage\.from\(JOB_FILE_BUCKET\)/);
  assert.match(functionSource, /listCompanyJobFileStoragePaths\(bucket, organizationId\)/);
  assert.match(functionSource, /removeCompanyJobFileStoragePaths\(bucket, organizationId, storagePaths\)/);
  assert.match(functionSource, /remainingStorage\.length/);
  assert.doesNotMatch(functionSource, /\.from\("storage\.objects"\)\.delete/);
});
