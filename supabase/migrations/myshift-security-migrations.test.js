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
const personalAccessSql = fs.readFileSync(
  path.join(migrations, "20261208100000_myshift_210_personal_workspace_access_foundation.sql"),
  "utf8"
);
const personalEnforcementSql = fs.readFileSync(
  path.join(migrations, "20261208110000_myshift_211_personal_workspace_access_enforcement.sql"),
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


test("personal workspace access foundation is private and preserves existing Auth accounts",()=>{
  assert.match(personalAccessSql,/CREATE TABLE IF NOT EXISTS myshift_private\.myshift_personal_workspace_access/i);
  assert.match(personalAccessSql,/user_id uuid PRIMARY KEY REFERENCES auth\.users\(id\) ON DELETE CASCADE/i);
  assert.match(personalAccessSql,/ALTER TABLE myshift_private\.myshift_personal_workspace_access\s+ENABLE ROW LEVEL SECURITY/i);
  assert.match(personalAccessSql,/REVOKE ALL ON TABLE myshift_private\.myshift_personal_workspace_access\s+FROM PUBLIC, anon, authenticated, service_role/i);
  assert.match(personalAccessSql,/INSERT INTO myshift_private\.myshift_personal_workspace_access[\s\S]*?FROM auth\.users AS u[\s\S]*?ON CONFLICT \(user_id\) DO NOTHING/i);
  assert.doesNotMatch(personalAccessSql,/\bDELETE\s+FROM\s+auth\.users\b|\bUPDATE\s+auth\.users\b/i);
});

test("personal workspace access check is self-scoped and executable only by authenticated users",()=>{
  assert.match(personalEnforcementSql,/CREATE OR REPLACE FUNCTION public\.myshift_has_personal_workspace_access\(\)[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path TO ''/i);
  assert.match(personalEnforcementSql,/WHERE access\.user_id = auth\.uid\(\)/i);
  assert.match(personalEnforcementSql,/REVOKE ALL ON FUNCTION public\.myshift_has_personal_workspace_access\(\)\s+FROM PUBLIC, anon/i);
  assert.match(personalEnforcementSql,/GRANT EXECUTE ON FUNCTION public\.myshift_has_personal_workspace_access\(\)\s+TO authenticated/i);
});

test("personal workspace activation can grant only the caller's own access",()=>{
  assert.match(personalEnforcementSql,/CREATE OR REPLACE FUNCTION public\.myshift_activate_personal_workspace\(\)[\s\S]*?v_user_id uuid := auth\.uid\(\)/i);
  assert.match(personalEnforcementSql,/INSERT INTO myshift_private\.myshift_personal_workspace_access\s+\(user_id, granted_at, grant_source\)\s+VALUES\s+\(v_user_id, pg_catalog\.now\(\), 'self_activation'\)/i);
  assert.match(personalEnforcementSql,/REVOKE ALL ON FUNCTION public\.myshift_activate_personal_workspace\(\)\s+FROM PUBLIC, anon/i);
  assert.match(personalEnforcementSql,/GRANT EXECUTE ON FUNCTION public\.myshift_activate_personal_workspace\(\)\s+TO authenticated/i);
  assert.doesNotMatch(personalEnforcementSql,/myshift_activate_personal_workspace\([^)]*p_user_id/i);
});

test("personal work data RLS requires both caller ownership and personal workspace access",()=>{
  const policies=personalEnforcementSql.match(/CREATE POLICY "MYSHIFT: saját adatok [^"]+"[\s\S]*?;/gi)||[];
  assert.equal(policies.length,4);
  for(const policy of policies){
    assert.match(policy,/user_id = \(SELECT auth\.uid\(\)\)/i);
    assert.match(policy,/public\.myshift_has_personal_workspace_access\(\)/i);
  }
});
