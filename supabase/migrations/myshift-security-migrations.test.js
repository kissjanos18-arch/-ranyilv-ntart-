"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const migrations = path.join(__dirname);
const invitationSql = fs.readFileSync(
  path.join(migrations, "20261209220000_myshift_209_invitation_accept_active_auth_gate.sql"),
  "utf8"
);
const jobFileSql = fs.readFileSync(
  path.join(migrations, "20261208000000_myshift_210_job_file_table_privilege_lockdown.sql"),
  "utf8"
);

test("invitation acceptance SECURITY DEFINER RPC is executable only by service_role", () => {
  assert.match(invitationSql, /SECURITY DEFINER/);
  assert.match(invitationSql, /SET search_path TO ''/);
  assert.match(invitationSql, /COALESCE\(auth\.role\(\), ''\) <> 'service_role'/);
  assert.match(
    invitationSql,
    /REVOKE ALL PRIVILEGES ON FUNCTION public\.myshift_accept_company_invitation\(uuid, uuid, text\)\s+FROM PUBLIC, anon, authenticated;/i
  );
  assert.match(
    invitationSql,
    /GRANT EXECUTE ON FUNCTION public\.myshift_accept_company_invitation\(uuid, uuid, text\)\s+TO service_role;/i
  );
});

test("JOB FILE tables revoke broad roles and grant only RLS-governed CRUD to authenticated", () => {
  assert.match(
    jobFileSql,
    /REVOKE ALL PRIVILEGES ON TABLE\s+public\.organization_job_folders,\s+public\.organization_job_files\s+FROM PUBLIC, anon, authenticated;/i
  );
  assert.match(
    jobFileSql,
    /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE\s+public\.organization_job_folders,\s+public\.organization_job_files\s+TO authenticated;/i
  );
  assert.doesNotMatch(jobFileSql, /GRANT\s+[^;]*\bTRUNCATE\b/i);
});
