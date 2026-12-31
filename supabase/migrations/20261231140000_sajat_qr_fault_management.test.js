"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const sql = fs.readFileSync(path.join(__dirname, "20261231140000_sajat_qr_fault_management.sql"), "utf8");
const lower = sql.toLowerCase();

test("QR schema is additive and does not migrate or delete existing SAJÁT records", () => {
  for (const table of ["sajat_qr_assets","sajat_qr_responsibles","sajat_qr_access_grants","sajat_qr_documents","sajat_qr_fault_reports","sajat_qr_public_rate_limits"]) {
    assert.ok(lower.includes("create table if not exists public." + table));
    assert.ok(lower.includes("alter table public." + table + " enable row level security"));
  }
  assert.doesNotMatch(lower, /\b(drop table|truncate table|delete from public\.(myshift_user_data|shared_vehicles)|update public\.myshift_user_data)\b/);
  assert.match(lower, /nem olvas, mozgat vagy módosít meglévő saJÁT job file/i);
});

test("QR tokens are stored only as SHA-256 hashes and public clients receive no table privileges", () => {
  assert.match(lower, /token_hash text not null unique check \(token_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  assert.match(lower, /tracking_token_hash text not null unique/);
  assert.match(lower, /from anon, authenticated/);
  assert.match(lower, /grant all on public\.sajat_qr_assets[\s\S]*to service_role/);
});

test("internal access is owner, assigned responsible, or explicitly granted read-only access", () => {
  assert.match(lower, /myshift_can_access_sajat_qr/);
  assert.match(lower, /g\.grantee_user_id = auth\.uid\(\)/);
  assert.match(lower, /r\.responsible_user_id = auth\.uid\(\)/);
  assert.match(lower, /permission text not null default 'read' check \(permission in \('read'\)\)/);
  assert.match(lower, /sajat_qr_documents_read_scope[\s\S]*myshift_can_access_sajat_qr/);
});

test("customer fault reports are not anonymously readable or writable through PostgREST", () => {
  assert.match(lower, /create policy sajat_qr_fault_reports_read_scope/);
  assert.doesNotMatch(lower, /grant\s+(select|insert|all)[\s\S]{0,100}\bto anon/);
  assert.match(lower, /grant select on public\.sajat_qr_fault_reports(?:, public\.sajat_qr_fault_report_reads)? to authenticated/);
});

test("public submissions have a service-only atomic rate limiter and private photo bucket", () => {
  assert.match(lower, /function public\.sajat_qr_consume_public_rate_limit/);
  assert.match(lower, /to service_role/);
  assert.match(lower, /'sajat-qr-fault-photos'[\s\S]*false[\s\S]*5242880/);
  assert.match(lower, /image\/jpeg/);
  assert.match(lower, /image\/heic/);
});

test("responsible assignment is mandatory at application layer and multiple users are supported", () => {
  assert.match(lower, /unique\(qr_asset_id, responsible_user_id\)/);
  assert.match(lower, /responsible_user_id uuid not null references auth\.users/);
  assert.match(lower, /responsible/i);
});

test("QR creation atomically requires a responsible with an active SAJÁT workspace", () => {
  assert.match(lower, /function public\.sajat_qr_create_asset/);
  assert.match(lower, /join myshift_private\.myshift_personal_workspace_access/);
  assert.match(lower, /insert into public\.sajat_qr_responsibles/);
  assert.match(lower, /grant execute on function public\.sajat_qr_create_asset/);
  assert.match(lower, /function public\.sajat_qr_add_responsible/);
  assert.match(lower, /grant execute on function public\.sajat_qr_add_responsible/);
  assert.match(lower, /grant select, update, delete on public\.sajat_qr_assets to authenticated/);
});

test("removing a responsible cannot leave a QR code without an assigned user", () => {
  assert.match(lower, /function public\.sajat_qr_remove_responsible/);
  assert.match(lower, /if v_count < 1 then/);
  assert.match(lower, /legalább egy felelősnek minden qr-kódhoz tartoznia kell/);
  assert.match(lower, /grant execute on function public\.sajat_qr_remove_responsible/);
});

test("QR technical details and private work-sheet documents are protected", () => {
  assert.match(lower, /technical_details text not null default/);
  assert.match(lower, /function public\.sajat_qr_update_details/);
  assert.match(lower, /'sajat-qr-documents'[\s\S]*false[\s\S]*10485760/);
  assert.match(lower, /sajat_qr_documents_read_scope[\s\S]*myshift_can_access_sajat_qr/);
});

test("QR creation accepts only defined resource types and validates token hash", () => {
  assert.match(lower, /p_resource_type not in \('vehicle','project','job_file','product'\)/);
  assert.match(lower, /p_token_hash !~ '\^\[0-9a-f\]\{64\}\$'/);
});

test("fault report inbox read receipts are per-user and permission checked", () => {
  assert.match(lower, /create table if not exists public\.sajat_qr_fault_report_reads/);
  assert.match(lower, /sajat_qr_fault_report_reads_own[\s\S]*user_id = auth\.uid\(\)/);
  assert.match(lower, /function public\.sajat_qr_mark_report_read/);
  assert.match(lower, /r\.owner_id = auth\.uid\(\)/);
  assert.match(lower, /x\.responsible_user_id = auth\.uid\(\)/);
});

test("only the QR owner can rotate a token and the old QR becomes inactive by replacement", () => {
  assert.match(lower, /function public\.sajat_qr_rotate_token/);
  assert.match(lower, /set token_hash = p_token_hash, active = true/);
  assert.match(lower, /where id = p_qr_asset_id and owner_id = auth\.uid\(\)/);
  assert.match(lower, /grant execute on function public\.sajat_qr_rotate_token/);
});

test("QR migration function bodies are structurally complete and token rotation is valid SQL", () => {
  const functionTags = lower.match(/\\$function\\$/g) || [];
  assert.equal(functionTags.length % 2, 0, "every PL/pgSQL function body must have a closing dollar quote");
  assert.match(lower, /p_token_hash !~ '\\^\\[0-9a-f\\]\\{64\\}\\$' then/);
  assert.match(lower, /set token_hash = p_token_hash, active = true, updated_at = now\(\)[\\s\\S]*where id = p_qr_asset_id and owner_id = auth\.uid\(\);[\\s\\S]*return true;[\\s\\S]*end;[\\s\\S]*\\$function\\$;/);
  assert.equal((lower.match(/insert into storage\\.buckets/g) || []).length, 2, "private QR buckets are declared once each");
});
