"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const utils=require("./personal-company-utils.js");

test("invitation state prioritizes accepted and revoked markers",()=>{
  assert.deepEqual(utils.getInvitationState({accepted_at:"2026-01-01",expires_at:"2099-01-01"},0),{status:"accepted",label:"Elfogadva",pending:false});
  assert.deepEqual(utils.getInvitationState({revoked_at:"2026-01-01",expires_at:"2099-01-01"},0),{status:"revoked",label:"Visszavonva",pending:false});
});
test("invitation state distinguishes pending and expired invitations",()=>{
  assert.deepEqual(utils.getInvitationState({expires_at:"2026-12-10T00:00:00Z"},0),{status:"pending",label:"Függőben",pending:true});
  assert.deepEqual(utils.getInvitationState({expires_at:"2020-01-01T00:00:00Z"},Date.parse("2026-01-01")),{status:"expired",label:"Lejárt",pending:false});
});
test("missing and invalid expiry values fail closed as expired",()=>{
  assert.equal(utils.getInvitationState({},0).pending,false);
  assert.equal(utils.getInvitationState({expires_at:"invalid"},0).status,"expired");
  assert.equal(utils.getInvitationState(null,0).status,"expired");
});
test("expiry boundary is no longer pending at the exact expiration instant",()=>{
  const expiry=Date.parse("2026-12-10T00:00:00Z");
  assert.equal(utils.getInvitationState({expires_at:"2026-12-10T00:00:00Z"},expiry).pending,false);
});
