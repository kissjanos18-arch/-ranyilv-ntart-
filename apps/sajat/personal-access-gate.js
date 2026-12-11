/* MYSHIFT SAJÁT – server-backed personal workspace access gate. */
(function(root){
  "use strict";
  function createPersonalWorkspaceAccessGate(options){
    const o=options&&typeof options==="object"?options:{};
    if(typeof o.rpc!=="function"||typeof o.getUserId!=="function"||typeof o.isCurrent!=="function")throw new TypeError("Personal access gate dependencies are required.");
    let cachedUserId="",cachedAccess=null;
    function sessionKey(){return typeof o.getSessionKey==="function"?o.getSessionKey():null;}
    function isCurrent(userId,key){return o.isCurrent(userId,key)&&(typeof o.getSessionKey!=="function"||o.getSessionKey()===key);}
    function notify(userId,hasAccess,error){
      if(typeof o.onChange==="function")o.onChange(Object.freeze({userId,hasAccess,error:error||null}));
    }
    async function check(force=false){
      const userId=o.getUserId();
      if(!userId)return Object.freeze({ok:false,hasAccess:false,code:"session-required"});
      const key=sessionKey();
      if(!force&&cachedUserId===userId&&cachedAccess!==null)return Object.freeze({ok:true,hasAccess:cachedAccess,cached:true});
      try{
        const result=await o.rpc("myshift_has_personal_workspace_access");
        if(!isCurrent(userId,key))return Object.freeze({ok:false,hasAccess:false,code:"stale-session"});
        if(result&&result.error)throw result.error;
        const hasAccess=!!(result&&result.data===true);
        cachedUserId=userId;cachedAccess=hasAccess;notify(userId,hasAccess,null);
        return Object.freeze({ok:true,hasAccess,cached:false});
      }catch(error){
        if(!isCurrent(userId,key))return Object.freeze({ok:false,hasAccess:false,code:"stale-session"});
        cachedUserId=userId;cachedAccess=false;notify(userId,false,error);
        return Object.freeze({ok:false,hasAccess:false,code:"access-check-failed",error});
      }
    }
    async function activate(){
      const userId=o.getUserId();
      if(!userId)return Object.freeze({ok:false,code:"session-required"});
      const key=sessionKey();
      try{
        const result=await o.rpc("myshift_activate_personal_workspace");
        if(!isCurrent(userId,key))return Object.freeze({ok:false,code:"stale-session"});
        if(result&&result.error)throw result.error;
        if(result?.data?.success!==true)throw new Error("The server did not confirm personal workspace activation.");
        cachedUserId=userId;cachedAccess=true;notify(userId,true,null);
        return Object.freeze({ok:true,alreadyGranted:result.data.already_granted===true});
      }catch(error){
        if(!isCurrent(userId,key))return Object.freeze({ok:false,code:"stale-session"});
        notify(userId,false,error);
        return Object.freeze({ok:false,code:"activation-failed",error});
      }
    }
    function clear(){cachedUserId="";cachedAccess=null;}
    function getState(){return Object.freeze({userId:cachedUserId,hasAccess:cachedAccess});}
    return Object.freeze({check,activate,clear,getState});
  }
  root.MYSHIFT_PERSONAL_ACCESS_GATE=Object.freeze({createPersonalWorkspaceAccessGate});
})(typeof window!=="undefined"?window:globalThis);
