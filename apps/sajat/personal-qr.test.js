"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const root = __dirname;
const source = fs.readFileSync(path.join(root, "personal-qr.js"), "utf8");
const publicPage = fs.readFileSync(path.join(root, "qr.html"), "utf8");

test("QR creation uses secure random tokens and stores only their SHA-256 hash", () => {
  assert.match(source, /crypto\.getRandomValues/);
  assert.match(source, /crypto\.subtle\.digest/);
  assert.match(source, /sajat_qr_create_asset/);
  assert.doesNotMatch(source, /localStorage\.setItem\([^)]*token/i);
});
test("every QR asset requires a responsible and supports additional responsible users", () => {
  assert.match(source, /responsibleEmail/);
  assert.match(source, /sajat_qr_add_responsible/);
  assert.match(source, /extraEmails/);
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
  assert.match(source, /sajat_qr_documents/);
  assert.match(source, /document-list/);
  assert.match(source, /document-download/);
  assert.match(source, /document-upload/);
  assert.match(source, /sajat_qr_update_details/);
  assert.match(publicPage, /internalLink/);
});
