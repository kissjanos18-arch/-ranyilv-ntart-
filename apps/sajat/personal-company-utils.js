(function(root){
  "use strict";
  function getInvitationState(invitation,now){
    const row=invitation&&typeof invitation==="object"?invitation:{};
    const current=Number.isFinite(Number(now))?Number(now):Date.now();
    if(row.accepted_at)return {status:"accepted",label:"Elfogadva",pending:false};
    if(row.revoked_at)return {status:"revoked",label:"Visszavonva",pending:false};
    const expires=Date.parse(row.expires_at||"");
    if(Number.isFinite(expires)&&expires>current)return {status:"pending",label:"Függőben",pending:true};
    return {status:"expired",label:"Lejárt",pending:false};
  }
  const api=Object.freeze({getInvitationState});
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.MYSHIFT_PERSONAL_COMPANY_UTILS=api;
})(typeof window!=="undefined"?window:globalThis);
