(function(root){
  "use strict";
  function getInvitationStatus(invitation,now){
    const row=invitation&&typeof invitation==="object"?invitation:{};
    const current=Number.isFinite(Number(now))?Number(now):Date.now();
    if(row.accepted_at)return "accepted";
    if(row.revoked_at)return "revoked";
    const expires=Date.parse(row.expires_at||"");
    return Number.isFinite(expires)&&expires>current?"pending":"expired";
  }
  function isProtectedMember(member){return !!member&&(["admin","company_admin","company_owner"].includes(member.role)||member.permissions?.company_owner===true);}
  const api=Object.freeze({getInvitationStatus,isProtectedMember});
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.MYSHIFT_COMPANY_INVITATION_UTILS=api;
})(typeof window!=="undefined"?window:globalThis);
