/*
 * MYSHIFT shared browser runtime – shared identity and Supabase client.
 * This module intentionally contains no personal-data sync, local backup,
 * organization authorization, or platform-admin authorization logic.
 * Each PWA must still enforce its own server-side RLS/RPC access rules.
 */
(function(){
 "use strict";
 const config=Object.freeze({
  supabaseUrl:"https://xhyhubjhpcnhnolbeguj.supabase.co",
  supabasePublishableKey:"sb_publishable_fiRS2YdOZ3ikm0UwNuVCeA_vsg_w4iJ"
 });
 const state={client:null,session:null,user:null,ready:false,initializing:null,sessionRevision:0};
 const listeners=new Set();
 const emit=()=>{for(const listener of listeners){try{listener({client:state.client,session:state.session,user:state.user,ready:state.ready});}catch(error){console.error("MYSHIFT runtime listener:",error);}}};
 function getClient(){
  if(state.client)return state.client;
  if(!window.supabase?.createClient)throw new Error("A Supabase klienskönyvtár nem töltődött be.");
  // A Supabase JS kliens alapértelmezett localStorage auth tárolója közös
  // azonos origin alatt, ezért az alkalmazások ugyanazt a sessiont látják.
  state.client=window.supabase.createClient(config.supabaseUrl,config.supabasePublishableKey);
  state.client.auth.onAuthStateChange((_event,session)=>{
   state.sessionRevision++;
   state.session=session||null;state.user=session?.user||null;state.ready=true;emit();
  });
  return state.client;
 }
 async function initialize(){
  if(state.ready)return {client:state.client,session:state.session,user:state.user};
  if(state.initializing)return state.initializing;
  state.initializing=(async()=>{
   const client=getClient();
   const revisionAtStart=state.sessionRevision;
   const {data,error}=await client.auth.getSession();
   if(error)throw error;
   // Ne írja felül a frissebb auth-eseményt egy korábban indult session-lekérés.
   if(state.sessionRevision===revisionAtStart){
    state.session=data?.session||null;state.user=state.session?.user||null;state.ready=true;emit();
   }
   return {client:state.client,session:state.session,user:state.user};
  })();
  try{return await state.initializing;}finally{state.initializing=null;}
 }
 async function signIn(email,password){
  const client=getClient();const {data,error}=await client.auth.signInWithPassword({email,password});
  if(error)throw error;state.session=data.session||null;state.user=data.user||null;state.ready=true;emit();return data;
 }
 async function signOut(){
  const client=getClient();const {error}=await client.auth.signOut();
  if(error)throw error;state.session=null;state.user=null;state.ready=true;emit();
 }
 function subscribe(listener){
  if(typeof listener!=="function")throw new TypeError("A runtime listenernek függvénynek kell lennie.");
  listeners.add(listener);
  if(state.ready)listener({client:state.client,session:state.session,user:state.user,ready:true});
  return ()=>listeners.delete(listener);
 }
 window.MYSHIFT_RUNTIME=Object.freeze({getClient,initialize,signIn,signOut,subscribe,get user(){return state.user;},get session(){return state.session;},get ready(){return state.ready;}});
})();