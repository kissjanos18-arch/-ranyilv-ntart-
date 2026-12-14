/*
 * MYSHIFT shared browser runtime – shared identity and Supabase client.
 * No personal-data sync, local backup, organization authorization, or
 * platform-admin authorization belongs here. Each PWA must enforce its own
 * server-side RLS/RPC access rules.
 */
(function(){
 "use strict";
 const config=Object.freeze({
  supabaseUrl:"https://xhyhubjhpcnhnolbeguj.supabase.co",
  supabasePublishableKey:"sb_publishable_fiRS2YdOZ3ikm0UwNuVCeA_vsg_w4iJ"
 });
 const state={client:null,session:null,user:null,ready:false,initializing:null,sessionRevision:0};
 const listeners=new Set();
 function snapshot(event){
  return {client:state.client,session:state.session,user:state.user,ready:state.ready,event:event||"STATE_CHANGED",revision:state.sessionRevision};
 }
 function emit(event){
  const current=snapshot(event);
  for(const listener of listeners){
   try{listener(current);}
   catch(error){console.error("MYSHIFT runtime listener:",error);}
  }
 }
 function publish(session,event){
  state.sessionRevision++;
  state.session=session||null;
  state.user=state.session?.user||null;
  state.ready=true;
  emit(event);
 }
 function isCurrentRevision(revision,lastRevision){
  return Number.isSafeInteger(revision)&&revision>=lastRevision&&revision===state.sessionRevision;
 }
 function getClient(){
  if(state.client)return state.client;
  if(!window.supabase?.createClient)throw new Error("A Supabase klienskönyvtár nem töltődött be.");
  // A SAJÁT alkalmazás a Supabase JS alapértelmezett Auth-kulcsát tartja
  // meg a korábbi személyes munkamenet folytonosságához.
  // A CÉGES és KÖZPONTI külön Auth-kulcsot kap, így ugyanazon origin alatt
  // nem írják felül egymás frissítési tokenjeit. Ezek a kulcsok nem jelentenek
  // böngésző-origin szintű biztonsági határt; az adatvédelmet a szerveroldali
  // Supabase RLS/RPC/Edge Function jogosultságok biztosítják.
  const root=document.documentElement;
  const isCompany=root.classList.contains("myshift-app-ceges");
  const isCentral=root.classList.contains("myshift-app-kozponti");
  const isPersonal=root.classList.contains("myshift-app-sajat");
  if(Number(isCompany)+Number(isCentral)+Number(isPersonal)!==1){
   throw new Error("A MYSHIFT alkalmazástípus nem azonosítható; az auth-tároló biztonságosan nem indítható.");
  }
  // Mindhárom PWA explicit, stabil Auth-tárolót használ. A SAJÁT kulcsa
  // a Supabase korábbi alapértelmezett kulcsával egyezik, ezért a meglévő
  // személyes munkamenet folytonossága megmarad.
  const clientOptions={
   auth:{
    storageKey:isPersonal?"sb-xhyhubjhpcnhnolbeguj-auth-token":isCompany?"myshift-company-auth-token":"myshift-central-auth-token",
    persistSession:true,
    autoRefreshToken:true,
    detectSessionInUrl:true
   }
  };
  state.client=window.supabase.createClient(config.supabaseUrl,config.supabasePublishableKey,clientOptions);
  state.client.auth.onAuthStateChange((event,session)=>publish(session,event));
  return state.client;
 }
 async function initialize(){
  if(state.ready)return snapshot("INITIALIZED");
  if(state.initializing)return state.initializing;
  state.initializing=(async()=>{
   const client=getClient();
   const revisionAtStart=state.sessionRevision;
   const {data,error}=await client.auth.getSession();
   if(error)throw error;
   // Egy közben érkezett auth esemény mindig erősebb, mint a régebbi getSession válasz.
   if(state.sessionRevision===revisionAtStart)publish(data?.session||null,"INITIAL_SESSION");
   return snapshot("INITIALIZED");
  })();
  try{return await state.initializing;}
  finally{state.initializing=null;}
 }
 async function signIn(email,password){
  const client=getClient();
  const revisionAtStart=state.sessionRevision;
  const {data,error}=await client.auth.signInWithPassword({email,password});
  if(error)throw error;
  // Az onAuthStateChange rendszerint már publikálta az eredményt. Csak akkor
  // használjuk a választestet, ha közben nem érkezett frissebb auth esemény.
  if(state.sessionRevision===revisionAtStart)publish(data?.session||null,"SIGNED_IN");
  return data;
 }
 async function signUp(email,password,options){return getClient().auth.signUp({email,password,options:options||{}});}
 async function resetPasswordForEmail(email,options){return getClient().auth.resetPasswordForEmail(email,options||{});}
 async function updateUser(attributes){return getClient().auth.updateUser(attributes||{});}
 async function signOut(options){
  const client=getClient();
  const revisionAtStart=state.sessionRevision;
  const {error}=await client.auth.signOut(options||{});
  if(error)throw error;
  if(state.sessionRevision===revisionAtStart)publish(null,"SIGNED_OUT");
 }
 function subscribe(listener){
  if(typeof listener!=="function")throw new TypeError("A runtime listenernek függvénynek kell lennie.");
  listeners.add(listener);
  if(state.ready){
   try{listener(snapshot("SUBSCRIBED"));}
   catch(error){console.error("MYSHIFT runtime listener:",error);}
  }
  return ()=>listeners.delete(listener);
 }
 window.MYSHIFT_RUNTIME=Object.freeze({
  getClient,initialize,signIn,signUp,resetPasswordForEmail,updateUser,signOut,subscribe,isCurrentRevision,
  get user(){return state.user;},
  get session(){return state.session;},
  get ready(){return state.ready;},
  get revision(){return state.sessionRevision;}
 });
})();
