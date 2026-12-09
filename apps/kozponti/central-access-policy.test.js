"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const context={};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"central-access-policy.js"),"utf8"),context);
const policy=context.MYSHIFT_CENTRAL_ACCESS;
const test=require("node:test");
test("only an exact true RPC result grants the central UI gate",()=>{
  for(const value of [false,null,undefined,0,1,"true",{},[]])assert.equal(policy.isAcceptedPlatformAdminResult(value),false);
  assert.equal(policy.isAcceptedPlatformAdminResult(true),true);
});
test("stale, invalid or cross-user Auth revisions are rejected",()=>{
  assert.equal(policy.isCurrentAuthRevision(4,4,4,"user-a","user-a"),true);
  for(const args of [[3,4,4,"user-a","user-a"],[4,4,5,"user-a","user-a"],[4,4,4,"user-b","user-a"],[4,4,4,"","user-a"],["4",4,4,"user-a","user-a"]])assert.equal(policy.isCurrentAuthRevision(...args),false);
});
test("session revisions must be safe integers and current",()=>{
  assert.equal(policy.isFreshSessionRevision(8,7,8),true);
  assert.equal(policy.isFreshSessionRevision(7,8,7),false);
  assert.equal(policy.isFreshSessionRevision(8,7,9),false);
  assert.equal(policy.isFreshSessionRevision(NaN,7,8),false);
});

test("platform account actions protect platform admins and deleted accounts",()=>{
  const action=policy.getPlatformUserAccountAction;
  assert.equal(action({is_platform_admin:true,account_status_key:"active"}),null);
  assert.equal(action({is_platform_admin:false,account_status_key:"deleted"}),null);
  assert.equal(action({is_platform_admin:false,account_status_key:"suspended"}),"restore");
  assert.equal(action({is_platform_admin:false,account_status_key:"active"}),"suspend");
  assert.equal(action({is_platform_admin:false,account_status_key:"unknown"}),"suspend");
  assert.equal(action(null),null);
});

test("invitation statuses have stable labels and neutral unknown fallback",()=>{
  assert.deepEqual({...policy.getInvitationStatusMeta("pending")},{label:"Meghívás függőben",kind:"pending"});
  assert.deepEqual({...policy.getInvitationStatusMeta("ACCEPTED")},{label:"Meghívás elfogadva",kind:"active"});
  assert.deepEqual({...policy.getInvitationStatusMeta("expired")},{label:"Meghívás lejárt",kind:"danger"});
  assert.deepEqual({...policy.getInvitationStatusMeta("revoked")},{label:"Meghívás visszavonva",kind:"danger"});
  assert.deepEqual({...policy.getInvitationStatusMeta("unexpected")},{label:"Meghívás állapota ismeretlen",kind:"neutral"});
  assert.deepEqual({...policy.getInvitationStatusMeta(null)},{label:"Meghívás állapota ismeretlen",kind:"neutral"});
});
test("organization overview normalizes untrusted RPC counts and labels",()=>{
  const rows=policy.normalizeOrganizationOverview([
    {id:"org-1",name:"  Minta Kft. ",total_memberships:"8",active_memberships:3,pending_invitations:2},
    {id:7,name:"",total_memberships:-2,active_memberships:"bad",pending_invitations:1.9},
    null
  ]);
  assert.deepEqual(rows.map(x=>({...x})),[
    {id:"org-1",name:"Minta Kft.",total_memberships:8,active_memberships:3,pending_invitations:2},
    {id:"",name:"Névtelen vállalkozás",total_memberships:0,active_memberships:0,pending_invitations:1}
  ]);
  assert.equal(policy.normalizeOrganizationOverview(null).length,0);
});

test("dashboard statistics normalize malformed and negative RPC values",()=>{
 const value=policy.normalizeDashboardStats({registered_users:"12.8",registered_organizations:-4,active_memberships:"bad",pending_invitations:3.9,platform_admins:null,platform_audit_entries:7});
 assert.deepEqual({...value},{registered_users:12,registered_organizations:0,active_memberships:0,pending_invitations:3,platform_admins:0,platform_audit_entries:7});
 assert.equal(policy.normalizeDashboardStats(null).registered_users,0);
});
test("organization overview metadata exposes safe counts and activity state",()=>{
 assert.deepEqual({...policy.getOrganizationOverviewMeta({total_memberships:"9",active_memberships:2,pending_invitations:-1})},{totalMemberships:9,activeMemberships:2,pendingInvitations:0,hasActiveMemberships:true});
 assert.equal(policy.getOrganizationOverviewMeta({active_memberships:"bad"}).hasActiveMemberships,false);
});

test("account status metadata is centralized with safe unknown fallback",()=>{
 assert.deepEqual({...policy.getAccountStatusMeta("active")},{label:"Aktív fiók",kind:"active",detail:"A fiók használható."});
 assert.deepEqual({...policy.getAccountStatusMeta("SUSPENDED")},{label:"Felfüggesztett",kind:"danger",detail:"A fiókon jelenleg aktív tiltás van."});
 assert.deepEqual({...policy.getAccountStatusMeta("unexpected","Egyedi állapot")},{label:"Egyedi állapot",kind:"neutral",detail:"Az állapot nem állapítható meg."});
});


test("platform user overview normalizes malformed rows and nested collections",()=>{
 const users=policy.normalizePlatformUserOverview({users:[
  {public_id:"MY-1",name:"János",memberships:[{role:"worker"},null,"bad"],invitations:[{status:"pending"},null]},
  null,[],{public_id:7,name:42,memberships:"bad",invitations:null}
 ]});
 assert.equal(users.length,2);
 assert.equal(users[0].name,"János");
 assert.deepEqual(users[0].memberships.map(x=>({...x})),[{role:"worker"}]);
 assert.deepEqual(users[0].invitations.map(x=>({...x})),[{status:"pending"}]);
 assert.equal(users[1].public_id,"");
 assert.equal(users[1].name,"");
 assert.equal(users[1].memberships.length,0);
 assert.equal(users[1].invitations.length,0);
 assert.equal(policy.normalizePlatformUserOverview(null).length,0);
 assert.equal(policy.normalizePlatformUserOverview({users:"invalid"}).length,0);
});


test("platform user role options are unique, trimmed and locale sorted",()=>{
 const roles=policy.getPlatformUserRoleOptions([
  {memberships:[{role:" worker "},{role:"admin"},{role:"worker"},{role:""}]},
  {memberships:[{role:"company_owner"},null]},
  null
 ]);
 assert.deepEqual([...roles],["admin","company_owner","worker"]);
 assert.equal(policy.getPlatformUserRoleOptions(null).length,0);
});
test("platform invitation overview flattens, labels and sorts invitation rows",()=>{
 const rows=policy.normalizePlatformInvitationOverview([
  {name:"Anna",invitations:[{status:"revoked",id:4},null,{status:"PENDING",id:1}]},
  {email:"b@example.com",invitations:[{status:"accepted",id:2},{status:"other",id:5},{status:"expired",id:3}]}
 ]);
 assert.deepEqual(rows.map(row=>[row.id,row.status,row.invitedUser]),[
  [1,"pending","Anna"],[2,"accepted","b@example.com"],[3,"expired","b@example.com"],[4,"revoked","Anna"],[5,"other","b@example.com"]
 ]);
 assert.equal(policy.normalizePlatformInvitationOverview(null).length,0);
});
test("invitation filter keys normalize unknown statuses to a neutral bucket",()=>{
 assert.equal(policy.getInvitationStatusKey("PENDING"),"pending");
 assert.equal(policy.getInvitationStatusKey("unexpected"),"unknown");
 assert.equal(policy.getInvitationStatusKey(null),"unknown");
});


test("platform user membership roles are unique, trimmed and locale sorted",()=>{
 const roles=policy.getPlatformUserMembershipRoles([
  {role:" worker "},{role:"admin"},{role:"worker"},{role:""},null
 ]);
 assert.deepEqual([...roles],["admin","worker"]);
 assert.equal(policy.getPlatformUserMembershipRoles(null).length,0);
});
test("dashboard stat definitions map each dashboard tile to its RPC field",()=>{
 const fields=policy.getDashboardStatDefinitions();
 assert.deepEqual(Array.from(fields,item=>[item.id,item.key]),[
  ["central-stat-users","registered_users"],
  ["central-stat-orgs","registered_organizations"],
  ["central-stat-members","active_memberships"],
  ["central-stat-invites","pending_invitations"],
  ["central-stat-admins","platform_admins"],
  ["central-stat-audit","platform_audit_entries"]
 ]);
});
