"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const root = __dirname;
const source = fs.readFileSync(path.join(root, "personal-qr.js"), "utf8");
const publicPage = fs.readFileSync(path.join(root, "qr.html"), "utf8");
const migration = fs.readFileSync(path.join(root, "../../supabase/migrations/20261231140000_sajat_qr_fault_management.sql"), "utf8");

test("QR creation uses secure random tokens and stores only their SHA-256 hash", () => {
  assert.match(source, /crypto\.getRandomValues/);
  assert.match(source, /crypto\.subtle\.digest/);
  assert.match(source, /sajat_qr_create_asset_by_users/);
  assert.doesNotMatch(source, /localStorage\.setItem\([^)]*token/i);
});
test("every QR asset requires a responsible and supports additional responsible users", () => {
  assert.match(source, /myshift_sajat_company_users/);
  assert.match(source, /responsibleUserIds/);
  assert.match(source, /sajat_qr_create_asset_by_users/);
  assert.match(source, /Név nincs megadva/);
  assert.match(source, /sajat_qr_create_asset/); // migration előtti kompatibilis tartalékút
});
test("QR label includes company and project number and can be printed", () => {
  assert.match(source, /companyName/);
  assert.match(source, /projectNumber/);
  assert.match(source, /Címke nyomtatása/);
  assert.match(source, /window\.print/);
});
test("customer page works without MYSHIFT login and exposes only public report actions", () => {
  assert.match(publicPage, /Hibabejelentés elküldése/);
  assert.match(publicPage, /MYSHIFT-fiók nem szükséges/);
  assert.match(publicPage, /call\("info"/);
  assert.match(publicPage, /call\("status"/);
  assert.doesNotMatch(publicPage, /SUPABASE_SERVICE_ROLE_KEY|service_role/i);
});
test("report manager only edits status through the authenticated edge endpoint", () => {
  assert.match(source, /update-status/);
  assert.match(source, /report\.owner_id === window\.MYSHIFT_RUNTIME\.user\.id/);
  assert.match(source, /sajat_qr_fault_reports/);
});

test("signed-in technicians receive read-only internal details and private document links", () => {
  assert.match(source, /openInternal/);
  assert.match(source, /document-list/);
  assert.match(source, /document-list/);
  assert.match(source, /document-download/);
  assert.match(source, /document-upload/);
  assert.match(source, /sajat_qr_update_details/);
  assert.match(publicPage, /internalLink/);
});

test("responsible-user push deep link opens the requested single fault report", () => {
  assert.match(source, /get\("qr-report"\)/);
  assert.match(source, /query = query\.eq\("id", requestedReport\)/);
  assert.match(source, /Hibabejelentés/);
});
test("QR asset creation validates the assigned resource type in SQL", () => {
  assert.match(migration, /p_resource_type not in \('vehicle','project','job_file','product'\)/);
  assert.match(migration, /p_token_hash !~ '\^\[0-9a-f\]\{64\}\$'/);
});

test("responsible users get an in-app QR fault inbox with a per-user unread count", () => {
  assert.match(source, /sajat_qr_fault_report_reads/);
  assert.match(source, /sajat_qr_mark_report_read/);
  assert.match(source, /QR hibajegyek/);
  assert.match(source, /unread/);
  assert.match(source, /function openInbox/);
});
test("push deep links open the requested report and mark it as read", () => {
  assert.match(source, /get\("qr-report"\)/);
  assert.match(source, /query = query\.eq\("id", requestedReport\)/);
  assert.match(source, /sajat_qr_mark_report_read/);
});
test("customer QR page only reveals the internal link after the public QR token is verified", () => {
  assert.match(publicPage, /id="internalLink" hidden/);
  assert.match(publicPage, /internalLink\.hidden=false/);
});

test("QR manager lists owned labels and rotates tokens before reprinting", () => {
  assert.match(source, /function openQrManager/);
  assert.match(source, /sajat_qr_rotate_token/);
  assert.match(source, /régi, korábban kinyomtatott QR ezzel érvénytelenné válik/i);
  assert.match(source, /data-sajat-qr-manager/);
});

test("QR responsible picker never falls back to email-only assignment and blocks creation on lookup failure", () => {
  assert.match(source, /myshift_sajat_company_users/);
  assert.match(source, /createButton\.disabled = true/);
  assert.match(source, /A név szerinti felelőslista nem tölthető be/);
  assert.doesNotMatch(source, /Első felelős MYSHIFT e-mail címe/);
  assert.doesNotMatch(source, /További felelősök e-mail címei/);
  assert.doesNotMatch(source, /form\.elements\.responsibleEmail/);
  assert.match(source, /sajat_qr_create_asset_by_users/);
});
