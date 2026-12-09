"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const utils=require("./company-invitation-utils.js");

test("shared invitation status prioritizes accepted and revoked markers",()=>{
 const now=Date.parse("2026-12-09T12:00:00Z");
 assert.equal(utils.getInvitationStatus({accepted_at:"2026-12-01",revoked_at:"2026-12-02",expires_at:"2026-12-20"},now),"accepted");
 assert.equal(utils.getInvitationStatus({revoked_at:"2026-12-02",expires_at:"2026-12-20"},now),"revoked");
});
test("shared invitation status distinguishes pending and expired invitations",()=>{
 const now=Date.parse("2026-12-09T12:00:00Z");
 assert.equal(utils.getInvitationStatus({expires_at:"2026-12-20T12:00:00Z"},now),"pending");
 assert.equal(utils.getInvitationStatus({expires_at:"2026-12-09T12:00:00Z"},now),"expired");
 assert.equal(utils.getInvitationStatus({expires_at:"invalid"},now),"expired");
 assert.equal(utils.getInvitationStatus({},now),"expired");
 assert.equal(utils.getInvitationStatus(null,now),"expired");
});
test("shared invitation status expires at the exact boundary",()=>{
 const expires=Date.parse("2026-12-10T00:00:00Z");
 assert.equal(utils.getInvitationStatus({expires_at:"2026-12-10T00:00:00Z"},expires),"expired");
 assert.equal(utils.getInvitationStatus({expires_at:"2026-12-10T00:00:00Z"},expires-1),"pending");
});

test("shared protected-member policy protects administrative and owner identities",()=>{
 assert.equal(utils.isProtectedMember({role:"admin"}),true);
 assert.equal(utils.isProtectedMember({role:"company_admin"}),true);
 assert.equal(utils.isProtectedMember({role:"company_owner"}),true);
 assert.equal(utils.isProtectedMember({role:"worker",permissions:{company_owner:true}}),true);
 assert.equal(utils.isProtectedMember({role:"worker"}),false);
 assert.equal(utils.isProtectedMember(null),false);
});
