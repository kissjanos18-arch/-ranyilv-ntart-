/*
 * MYSHIFT CÉGES – standalone classic-script runtime.
 * This module is loaded only by apps/ceges/index.html, after the company workspace
 * markup has been mounted and the shared runtime/helpers are available.
 *
 * Runtime dependencies:
 * - apps/shared/runtime.js: authenticated Supabase session and client
 * - apps/shared/dom.js: $ and myshiftFetchAllRows
 * - apps/ceges/index.html: myshiftSupabase, myshiftCloudUser, myshiftIsPlatformAdmin,
 *   myshiftCloudStatus and the standalone shell navigation
 * - Leaflet L for the company project map and GPS drive map
 *
 * Keep as a classic script while the extracted workspace uses inline HTML handlers.
 * The original company source remains in the SAJÁT PWA until the full three-app
 * separation and final regression pass are complete.
 */
let myshiftCompanyOrganizations=[];
let myshiftCompanyMemberships=[];
let myshiftCompanyOrganizationId="";
let myshiftCompanyMemberNames={};
let myshiftCompanyAccessCheckRunning=false;
let myshiftCompanyAccessCheckGeneration=0;
let myshiftCompanyAccessRevoked=false;
let myshiftCompanyAccessPollTimer=null;
let myshiftCompanyBootstrapRunning=false;
let myshiftCompanySessionGeneration=0;
let myshiftCompanyWorkspaceGeneration=0;
function myshiftCompanyIsCurrentWorkspace(generation,organizationId,userId,authRevision){
 return generation===myshiftCompanyWorkspaceGeneration&&myshiftCompanyOrganizationId===organizationId&&myshiftCloudUser?.id===userId&&window.MYSHIFT_RUNTIME?.revision===authRevision;
}
function myshiftCompanyResetSessionState(){
 myshiftCompanySessionGeneration++;
 myshiftCompanyWorkspaceGeneration++;
 myshiftCompanyBootstrapRunning=false;
 myshiftCompanyAccessRevoked=false;
 myshiftCompanyAccessCheckRunning=false;
 myshiftCompanyAccessCheckGeneration++;
 myshiftCompanyAcceptInFlight=false;
 myshiftCompanyAcceptGeneration++;
 myshiftCompanyOrganizations=[];
 myshiftCompanyMemberships=[];
 myshiftCompanyOrganizationId="";
 myshiftCompanyMemberNames={};
 myshiftIsPlatformAdmin=false;
 if(myshiftCompanyAccessPollTimer){clearInterval(myshiftCompanyAccessPollTimer);myshiftCompanyAccessPollTimer=null;}
 if(window.myshiftCompanyNotificationPoll){clearInterval(window.myshiftCompanyNotificationPoll);window.myshiftCompanyNotificationPoll=null;}
 window.myshiftCompanyUnreadNotificationCount=null;
}
async function myshiftCompanyBootstrap(preferredOrganizationId=""){
 // Az új bootstrap mindig felülírja a korábbi generációt. A régi, még futó
 // hálózati válaszok a generációellenőrzések miatt nem írhatják felül az újat.
 const sessionGeneration=++myshiftCompanySessionGeneration;
 const bootstrapAuthRevision=window.MYSHIFT_RUNTIME?.revision;
 myshiftCompanyBootstrapRunning=true;
 const bootstrapUserId=myshiftCloudUser?.id||"";
 myshiftCompanyAccessRevoked=false;
 try{
  if(!myshiftSupabase||!myshiftCloudUser){
   $("companyAuthPanel")?.classList.remove("hidden");
   const setup=$("companyOrganizationSetup");if(setup)setup.hidden=true;
   $("company-workspace")?.classList.add("hidden");
   return;
  }
  $("companyAuthPanel")?.classList.add("hidden");
  myshiftCloudStatus("Céges tagságok betöltése…");
  await myshiftCompanyAcceptPendingInvite();
  if(sessionGeneration!==myshiftCompanySessionGeneration||myshiftCloudUser?.id!==bootstrapUserId||window.MYSHIFT_RUNTIME?.revision!==bootstrapAuthRevision)return;
  const {data:memberships,error:membershipError}=await myshiftSupabase
   .from("organization_members")
   .select("organization_id,user_id,role,status,permissions,work_group_id")
   .eq("user_id",myshiftCloudUser.id);
  if(sessionGeneration!==myshiftCompanySessionGeneration||myshiftCloudUser?.id!==bootstrapUserId||window.MYSHIFT_RUNTIME?.revision!==bootstrapAuthRevision)return;
  if(membershipError)throw membershipError;
  myshiftCompanyMemberships=(memberships||[]).filter(item=>item.status==="active");
  const organizationIds=[...new Set(myshiftCompanyMemberships.map(item=>item.organization_id).filter(Boolean))];
  if(!organizationIds.length){
   myshiftCompanyOrganizations=[];
   myshiftCompanyOrganizationId="";
   $("company-workspace")?.classList.add("hidden");
   const empty=$("companyOrganizationMessage");
   if(empty)empty.textContent="Ehhez a fiókhoz még nincs aktív céges tagság. Hozz létre céges munkaterületet, vagy kérd meg a cégvezetőt, hogy küldjön meghívót.";
   const setup=$("companyOrganizationSetup");if(setup)setup.hidden=false;
   const app=$("companyAppShell");if(app)app.hidden=false;
   myshiftCloudStatus("Bejelentkezve. Aktív céges tagság még nincs.");
   return;
  }
  const {data:platformAdminResult,error:platformAdminError}=await myshiftSupabase.rpc("myshift_is_platform_admin");
  if(sessionGeneration!==myshiftCompanySessionGeneration||myshiftCloudUser?.id!==bootstrapUserId||window.MYSHIFT_RUNTIME?.revision!==bootstrapAuthRevision)return;
  if(platformAdminError){
   if(String(platformAdminError.code||"")==="MYSHIFT_ACCOUNT_SUSPENDED"||String(platformAdminError.message||"").includes("MYSHIFT_ACCOUNT_SUSPENDED")){
    await window.MYSHIFT_RUNTIME.signOut();
    throw new Error("A fiók hozzáférése felfüggesztés miatt nem engedélyezett.");
   }
   throw platformAdminError;
  }
  myshiftIsPlatformAdmin=platformAdminResult===true;
  const {data:organizations,error:organizationError}=await myshiftSupabase
   .from("organizations")
   .select("id,name,work_approval_required")
   .in("id",organizationIds);
  if(sessionGeneration!==myshiftCompanySessionGeneration||myshiftCloudUser?.id!==bootstrapUserId||window.MYSHIFT_RUNTIME?.revision!==bootstrapAuthRevision)return;
  if(organizationError)throw organizationError;
  const visible=new Map((organizations||[]).map(item=>[item.id,item]));
  myshiftCompanyOrganizations=myshiftCompanyMemberships
   .filter(item=>visible.has(item.organization_id))
   .map(item=>({...visible.get(item.organization_id)}));
  myshiftCompanyMemberships=myshiftCompanyMemberships.filter(item=>visible.has(item.organization_id));
  if(!myshiftCompanyOrganizations.length)throw new Error("A fiókhoz tartozó céges munkaterületek nem érhetők el.");
  const savedKey="myshift_ceges_org_"+myshiftCloudUser.id;
  const legacySavedKey="myshift_company_org_"+myshiftCloudUser.id;
  let saved="";
  try{
   saved=localStorage.getItem(savedKey)||"";
   if(!saved){
    const legacySaved=localStorage.getItem(legacySavedKey)||"";
    if(legacySaved){
     localStorage.setItem(savedKey,legacySaved);
     saved=localStorage.getItem(savedKey)||"";
    }
   }
  }catch(error){console.warn("A céges munkaterület-választás helyi visszaállítása nem sikerült:",error);}
  const selected=preferredOrganizationId&&myshiftCompanyMemberships.some(item=>item.organization_id===preferredOrganizationId)
   ?preferredOrganizationId
   :saved&&myshiftCompanyMemberships.some(item=>item.organization_id===saved)
    ?saved:myshiftCompanyMemberships[0].organization_id;
  const select=$("companyOrganizationSelect");
  if(select){
   select.innerHTML=myshiftCompanyOrganizations.map(org=>'<option value="'+myshiftCompanyEscape(org.id)+'">'+myshiftCompanyEscape(org.name||"Céges munkaterület")+'</option>').join("");
   select.value=selected;
  }
  const setup=$("companyOrganizationSetup");if(setup)setup.hidden=true;
  $("company-workspace")?.classList.remove("hidden");
  await myshiftCompanySelectOrganization(selected);
  if(sessionGeneration!==myshiftCompanySessionGeneration||myshiftCloudUser?.id!==bootstrapUserId||window.MYSHIFT_RUNTIME?.revision!==bootstrapAuthRevision)return;
  if(myshiftCompanyOrganizationId===selected){
   myshiftCompanyShowPage("home");
   myshiftCloudStatus("Céges munkaterület betöltve.");
  }
 }catch(error){
  if(sessionGeneration!==myshiftCompanySessionGeneration)return;
  console.error("MYSHIFT CÉGES indulás:",error);
  myshiftCloudStatus("A céges munkaterület betöltése nem sikerült: "+(error?.message||"Ismeretlen hiba"),true);
  const empty=$("companyOrganizationMessage");
  const setup=$("companyOrganizationSetup");if(setup)setup.hidden=false;
  if(empty)empty.textContent="A céges adatok betöltése nem sikerült. Frissítsd az oldalt, vagy jelentkezz ki és be újra.";
 }finally{
  if(sessionGeneration===myshiftCompanySessionGeneration)myshiftCompanyBootstrapRunning=false;
 }
}

async function myshiftCompanyVerifyActiveAccess(expectedGeneration=myshiftCompanyWorkspaceGeneration){
 if(!myshiftCloudUser||!myshiftSupabase)return false;
 if(myshiftCompanyAccessRevoked)return false;
 const organizationId=myshiftCompanyOrganizationId;
 if(!organizationId)return false;
 const userId=myshiftCloudUser.id;
 const authRevision=window.MYSHIFT_RUNTIME?.revision;
 const accessCheckGeneration=++myshiftCompanyAccessCheckGeneration;
 myshiftCompanyAccessCheckRunning=true;
 try{
  const {data:membership,error}=await myshiftSupabase
   .from("organization_members")
   .select("status")
   .eq("organization_id",organizationId)
   .eq("user_id",userId)
   .maybeSingle();
  if(error)throw error;
  if(!myshiftCompanyIsCurrentWorkspace(expectedGeneration,organizationId,userId,authRevision))return false;
  if(membership?.status==="active")return true;
  myshiftCompanyAccessRevoked=true;
  myshiftCompanyOrganizationId="";
  myshiftCompanyOrganizations=[];
  myshiftCompanyMemberships=[];
  const empty=$("companyWorkspaceEmpty");
  if(empty){empty.classList.remove("hidden");empty.textContent="A céges tagságod nem aktív vagy már nem érvényes. A céges adatokhoz nem férhetsz hozzá.";}
  myshiftCloudStatus("A céges tagság nem aktív. A munkaterület lezárva.",true);
  document.querySelectorAll("#company-workspace .company-route-panel,#company-workspace .panel").forEach(panel=>panel.classList.add("hidden"));
  return false;
 }catch(error){
  if(!myshiftCompanyIsCurrentWorkspace(expectedGeneration,organizationId,userId,authRevision))return false;
  console.warn("MYSHIFT céges tagságellenőrzés sikertelen:",error);
  myshiftCompanyAccessRevoked=true;
  myshiftCompanyOrganizationId="";
  const empty=$("companyWorkspaceEmpty");
  if(empty){empty.classList.remove("hidden");empty.textContent="A céges hozzáférést nem sikerült ellenőrizni. Biztonsági okból a céges munkaterület lezárult.";}
  myshiftCloudStatus("A céges hozzáférés ellenőrzése nem sikerült. Próbáld újra később.",true);
  document.querySelectorAll("#company-workspace .company-route-panel,#company-workspace .panel").forEach(panel=>panel.classList.add("hidden"));
  return false;
 }finally{
  if(accessCheckGeneration===myshiftCompanyAccessCheckGeneration)myshiftCompanyAccessCheckRunning=false;
 }
}
function myshiftCompanyEscape(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function myshiftCompanyRoleLabel(role){return ({admin:"Céges rendszergazda",company_admin:"Céges rendszergazda",company_owner:"Cégvezető",group_leader:"Csoportvezető",manager:"Csoportvezető",worker:"Dolgozó",office_admin:"Irodai ügyintéző",accountant:"Irodai ügyintéző"})[role]||role||"Cégtag";}
async function myshiftCreateCompanyWorkspace(){
 const message=$("companyOrganizationMessage");
 if(!myshiftSupabase||!myshiftCloudUser){
  if(message)message.textContent="A létrehozáshoz előbb jelentkezz be a MYSHIFT Cloud-fiókodba.";
  return;
 }
 const userId=myshiftCloudUser.id;
 const authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCloudUser?.id===userId&&window.MYSHIFT_RUNTIME?.revision===authRevision;
 const input=$("companyWorkspaceNameInput");
 const name=(input?.value||"").trim();
 if(!name){if(input)input.focus();if(message)message.textContent="Add meg a céges munkaterület nevét.";return;}
 const button=$("companyWorkspaceCreateButton");if(button){button.disabled=true;button.textContent="Létrehozás…";}
 if(message)message.textContent="A céges munkaterület és az Admin-tagság létrehozása…";
 try{
  if(!isCurrent())return;
  const {data,error}=await myshiftSupabase.rpc("myshift_create_initial_organization",{p_name:name});
  if(!isCurrent())return;
  if(error)throw error;
  if(!data||(Array.isArray(data)&&!data.length))throw new Error("A szerver nem adott vissza létrehozott céges munkaterületet.");
  const created=Array.isArray(data)?data[0]:data;
  if(!created?.organization_id)throw new Error("A létrehozás eredménye hiányos.");
  if(message)message.textContent="A "+(created.organization_name||name)+" munkaterület létrejött. Admin jogosultság aktív.";
  await myshiftCompanyBootstrap(created.organization_id);
 }catch(error){
  if(!isCurrent())return;
  if(message)message.textContent="A céges munkaterület létrehozása nem sikerült: "+(error?.message||"Ismeretlen hiba");
 }finally{
  if(isCurrent()&&button){button.disabled=false;button.textContent="Céges munkaterület létrehozása";}
 }
}
async function myshiftSelectWorkspace(workspace){
 if(workspace!=="company")return;
 await myshiftCompanyBootstrap();
}
async function myshiftRestoreWorkspace(){
 await myshiftCompanyBootstrap();
}

async function myshiftCompanySetWorkApprovalRequired(required){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const orgId=myshiftCompanyOrganizationId;
 const org=myshiftCompanyOrganizations.find(item=>item.id===orgId);
 const control=$("companyWorkApprovalRequired");
 const status=$("companyWorkApprovalStatus");
 if(!orgId||!org||!control)return;
 const membership=myshiftCompanyMemberships.find(item=>item.organization_id===orgId);
 const isOwner=membership?.role==="company_owner"||membership?.permissions?.company_owner===true;
 if(!isOwner){
  control.checked=org.work_approval_required!==false;
  if(status)status.textContent="A beállítást kizárólag a Cégvezető módosíthatja.";
  return;
 }
 control.disabled=true;
 if(status)status.textContent="Beállítás mentése…";
 try{
  const {data,error}=await myshiftSupabase.rpc("myshift_set_org_work_approval_required",{
   p_organization_id:orgId,
   p_required:!!required
  });
  if(error)throw error;
  if(!isCurrent())return;
  if(data!==true)throw new Error("A szerver nem erősítette meg a beállítás mentését.");
  org.work_approval_required=!!required;
  control.checked=!!required;
  if(status)status.textContent=required
   ?"Az új munkaidő-bejegyzések jóváhagyásra várnak."
   :"Az új munkaidő-bejegyzések automatikusan jóváhagyottak lesznek.";
  await myshiftCompanyLoadAudit(orgId);
  if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;
  control.checked=org.work_approval_required!==false;
  if(status)status.textContent="A beállítás mentése nem sikerült: "+(error?.message||"Ismeretlen hiba");
 }finally{
  if(isCurrent())control.disabled=false;
 }
}
let myshiftCompanyAuditAccess=false;
let myshiftCompanyProjectManagerAccess=false;
async function myshiftCompanySelectOrganization(organizationId){
 if(!organizationId||!myshiftSupabase||!myshiftCloudUser)return;
 const workspaceGeneration=++myshiftCompanyWorkspaceGeneration;
 const userId=myshiftCloudUser.id;
 const authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);
 myshiftCompanyAuditAccess=false;
 myshiftCompanyProjectManagerAccess=false;
 myshiftCompanyOrganizationId=organizationId;
 myshiftCompanyCalendarMembersOrganizationId="";myshiftCompanyCalendarMembers=[];
 if(!await myshiftCompanyVerifyActiveAccess(workspaceGeneration)||!isCurrent())return;
 try{localStorage.setItem("myshift_ceges_org_"+myshiftCloudUser.id,organizationId);}catch(error){console.warn("A céges munkaterület-választás mentése nem sikerült:",error);}
 const org=myshiftCompanyOrganizations.find(item=>item.id===organizationId);
 const membership=myshiftCompanyMemberships.find(item=>item.organization_id===organizationId);
 const garageGroup=document.querySelector(".company-shell-nav .garage-nav-group");
 if(garageGroup)garageGroup.classList.toggle("hidden",!myshiftCompanyCanManageVehicles());
 const inspectionNavButton=document.querySelector('.company-shell-nav button[data-page="inspection-expiries"]');
 if(inspectionNavButton)inspectionNavButton.classList.toggle("hidden",!myshiftCompanyCanViewInspectionDashboard());
 const workGroupsCard=$("companyHomeWorkGroupsCard");
 if(workGroupsCard)workGroupsCard.hidden=!myshiftCompanyCanViewWorkGroups();
 const garageCard=$("companyHomeGarageCard");
 if(garageCard)garageCard.hidden=!myshiftCompanyCanManageVehicles();
 const inspectionCard=$("companyHomeInspectionCard");
 if(inspectionCard)inspectionCard.hidden=!myshiftCompanyCanViewInspectionDashboard();
 const isAdmin=["admin","company_admin"].includes(membership?.role);
 const isOwner=membership?.role==="company_owner"||membership?.permissions?.company_owner===true;
 const isGroupLeader=membership?.role==="group_leader";
 let isProjectManager=false;
 {
  const {data:managerAssignments,error:managerError}=await myshiftSupabase
   .from("organization_project_members")
   .select("project_id")
   .eq("organization_id",organizationId)
   .eq("user_id",myshiftCloudUser.id)
   .eq("project_role","manager")
   .limit(1);
  if(!isCurrent())return;
  if(managerError){
   // Ez csak kiegészítő jogosultság-felderítés. Hiba esetén ne állítsuk le
   // a teljes céges munkaterületet; az oldalak saját RLS-ellenőrzése megmarad.
   console.warn("MYSHIFT projektfelelősi jogosultság ellenőrzése nem sikerült:",managerError);
   isProjectManager=false;
   myshiftCompanyProjectManagerAccess=false;
  }else{
   isProjectManager=!!managerAssignments?.length;
   myshiftCompanyProjectManagerAccess=isProjectManager;
  }
 }
 // A csoportvezető a munkaidő-jóváhagyási RPC/RLS útvonalon kapja meg
 // kizárólag a saját csoportjához tartozó bejegyzéseket; a teljes céges
 // módosítási napló nem része ennek a szerepkörnek.
 const canViewAudit=isAdmin||isOwner;
 myshiftCompanyAuditAccess=canViewAudit;
 const approvalPanel=$("companyApprovalPanel");
 const approvalControl=$("companyWorkApprovalRequired");
 const approvalStatus=$("companyWorkApprovalStatus");
 if(approvalPanel)approvalPanel.classList.toggle("hidden",!isOwner);
 if(approvalControl){
  approvalControl.checked=org?.work_approval_required!==false;
  approvalControl.disabled=!isOwner;
 }
 if(approvalStatus)approvalStatus.textContent=org?.work_approval_required===false
  ?"Az új munkaidő-bejegyzések automatikusan jóváhagyottak."
  :"Az új munkaidő-bejegyzések jóváhagyásra várnak.";
 if($("companyWorkspaceName"))$("companyWorkspaceName").textContent=org?.name||org?.organization_name||org?.company_name||"Céges munkaterület";
 if($("companyWorkspaceRole"))$("companyWorkspaceRole").textContent=(isAdmin?myshiftCompanyRoleLabel(membership?.role):isOwner?"Cégvezető":isProjectManager?"Projektfelelős":myshiftCompanyRoleLabel(membership?.role))+" · céges munkaterület";
 if(!canViewAudit){
  $("companyAuditPanel")?.classList.add("hidden");
  const empty=$("companyWorkspaceEmpty");
  if(empty){empty.classList.remove("hidden");empty.textContent="A módosítási napló megtekintéséhez Cégvezetői vagy Céges rendszergazdai jogosultság szükséges.";}
  // A dolgozó a napló megtekintése nélkül is elérheti a saját munkaidő-bejegyzéseit.
  await myshiftCompanyLoadWorkEntries();
  if(!isCurrent())return;
  await myshiftCompanyLoadCalendar();
  if(!isCurrent())return;
  return;
 }
 $("companyWorkspaceEmpty")?.classList.add("hidden");
 $("companyAuditPanel")?.classList.remove("hidden");
 $("companyMembersPanel")?.classList.toggle("hidden",!(isAdmin||isOwner));
 await myshiftCompanyLoadAudit(organizationId);
 if(!isCurrent())return;
 await myshiftCompanyLoadWorkEntries();
 if(!isCurrent())return;
 await myshiftCompanyLoadCalendar();
 if(!isCurrent())return;
 if(isAdmin||isOwner){await myshiftCompanyLoadMembers();if(!isCurrent())return;}
 await myshiftCompanyCheckInspectionAlerts();
 if(!isCurrent())return;
}
async function myshiftCompanyLoadMembers(){

 const workspaceGeneration=myshiftCompanyWorkspaceGeneration;
 const organizationId=myshiftCompanyOrganizationId;
 const userId=myshiftCloudUser?.id||"";
 const authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);
 if(!isCurrent())return; const target=$("companyMembersList"),orgId=myshiftCompanyOrganizationId;
 if(!target||!orgId||!myshiftSupabase)return;
 const callerMembership=myshiftCompanyMemberships.find(x=>x.organization_id===orgId&&x.status==="active");
 const canViewMembers=!!callerMembership&&(["admin","company_admin","company_owner"].includes(callerMembership.role)||callerMembership.permissions?.company_owner===true);
 const canEditMembers=!!callerMembership&&(["admin","company_admin","company_owner"].includes(callerMembership.role)||callerMembership.permissions?.company_owner===true);
 if(!canViewMembers){target.innerHTML='<div class="company-audit-empty">A munkatárslista megtekintéséhez megfelelő céges jogosultság szükséges.</div>';return;}
 const inviteForm=document.querySelector("#companyMembersPanel .company-invite-form");
 if(inviteForm)inviteForm.hidden=!canEditMembers;
 const inviteRoleSelect=$("companyInviteRole");
 if(inviteRoleSelect)inviteRoleSelect.querySelectorAll('option[value="company_admin"],option[value="company_owner"]').forEach(option=>{option.hidden=!myshiftIsPlatformAdmin;});
 const toolbar=document.querySelector("#companyMembersPanel .company-audit-toolbar p");
 if(toolbar)toolbar.textContent=canEditMembers?"Céges tagságok és szerepkörök kezelése. A módosítások bekerülnek a naplóba.":"A céges tagságok és szerepkörök megtekintése.";
 target.innerHTML='<div class="company-audit-empty">Munkatársak betöltése…</div>';
 const {data:overview,error}=await myshiftSupabase.rpc("myshift_company_members_overview",{p_organization_id:orgId});
 if(!isCurrent())return;
 const data=overview?.members;
 if(error){target.innerHTML='<div class="company-audit-empty">Betöltési hiba: '+myshiftCompanyEscape(error.message)+'</div>';return;}
 let invitations=[];
 if(canEditMembers){
  const {data:rows,error:invitationError}=await myshiftSupabase.from("organization_invitations")
   .select("id,email,role,created_at,expires_at,accepted_at,revoked_at")
   .eq("organization_id",orgId).order("created_at",{ascending:false});
 if(!isCurrent())return;
  if(invitationError){target.innerHTML='<div class="company-audit-empty">A meghívások betöltése nem sikerült: '+myshiftCompanyEscape(invitationError.message)+'</div>';return;}
  invitations=rows||[];
 }
 target.innerHTML=(data||[]).map(m=>{
  const self=m.user_id===myshiftCloudUser?.id;
  const protectedMember=["admin","company_admin","company_owner"].includes(m.role)||m.permissions?.company_owner===true;
  const canManageMember=canEditMembers&&(myshiftIsPlatformAdmin||!protectedMember);
  const roles=self&&m.role==="admin"?[["admin","Céges rendszergazda"],["worker","Dolgozó"],["group_leader","Csoportvezető"],["office_admin","Irodai ügyintéző"]]:[["worker","Dolgozó"],["group_leader","Csoportvezető"],["office_admin","Irodai ügyintéző"]];
  if(myshiftIsPlatformAdmin)roles.push(["company_admin","Céges rendszergazda"],["company_owner","Cégvezető"]);
  if(!roles.some(([v])=>v===m.role))roles.push([m.role,myshiftCompanyRoleLabel(m.role)]);
  const states=[["active","Aktív"],["suspended","Felfüggesztett"]];
  const ro=roles.map(([v,l])=>'<option value="'+v+'"'+(m.role===v?' selected':'')+'>'+l+'</option>').join("");
  const so=states.map(([v,l])=>'<option value="'+v+'"'+(m.status===v?' selected':'')+'>'+l+'</option>').join("");
  const identity=self?(m.name||myshiftCloudUser?.email||"Saját fiók"):(m.name||m.email||"Munkatárs");
  const contact=m.email&&m.email!==(self?myshiftCloudUser?.email:"")?m.email:"";
  const ownerControl=myshiftIsPlatformAdmin&&self?'<label class="company-owner-capability"><input type="checkbox" '+(m.permissions?.company_owner===true?"checked":"")+' onchange="myshiftCompanySetOwnerCapability(\''+myshiftCompanyEscape(m.user_id)+'\',this.checked)"> Külön Cégvezetői jogosultság</label>':"";
  return '<article class="company-member-item"><div class="company-member-identity"><strong>'+myshiftCompanyEscape(identity)+'</strong><small>'+(contact?myshiftCompanyEscape(contact)+' · ':'')+(self?'Saját fiók · ':'')+'Tagság kezdete: '+myshiftCompanyEscape(m.created_at?new Date(m.created_at).toLocaleDateString("hu-HU"):"—")+'</small></div><div class="company-member-controls"><select aria-label="Szerepkör" '+(self||!canManageMember?'disabled':'')+' onchange="myshiftCompanyUpdateMember(\''+myshiftCompanyEscape(m.id)+'\',\'role\',this.value)">'+ro+'</select><select aria-label="Tagság állapota" '+(self||!canManageMember?'disabled':'')+' onchange="myshiftCompanyUpdateMember(\''+myshiftCompanyEscape(m.id)+'\',\'status\',this.value)">'+so+'</select></div>'+ownerControl+'</article>';
 }).join("")+
 '<section class="company-members-invitations"><h4>Meghívások ('+(invitations||[]).length+')</h4>'+
 ((invitations||[]).map(invite=>{
  const pending=!invite.accepted_at&&!invite.revoked_at&&new Date(invite.expires_at).getTime()>Date.now();
  const state=invite.accepted_at?"Elfogadva":invite.revoked_at?"Visszavonva":pending?"Függőben":"Lejárt";
  const action=pending&&canEditMembers?'<button type="button" class="company-invite-revoke" onclick="myshiftCompanyRevokeInvitation(\''+myshiftCompanyEscape(invite.id)+'\')">Visszavonás</button>':"";
  return '<article class="company-member-item"><div class="company-member-identity"><strong>'+myshiftCompanyEscape(invite.email)+'</strong><small>'+myshiftCompanyEscape(invite.role)+' · '+state+' · Lejár: '+myshiftCompanyEscape(new Date(invite.expires_at).toLocaleDateString("hu-HU"))+'</small></div>'+action+'</article>';
 }).join("")||'<div class="company-audit-empty">Nincs meghívás.</div>')+'</section>';
}
async function myshiftCompanyRevokeInvitation(invitationId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!invitationId||!myshiftSupabase||!organizationId)return;
 if(!confirm("Biztosan visszavonod ezt a meghívást? A meghívott többé nem fogadhatja el."))return;
 const status=$("companyMembersStatus");
 if(status)status.textContent="Meghívás visszavonása…";
 try{
  const {data,error}=await myshiftSupabase.rpc("myshift_revoke_company_invitation",{p_invitation_id:invitationId});
  if(error)throw error;
  if(!isCurrent())return;
  if(data!==true)throw new Error("A szerver nem erősítette meg a visszavonást.");
  if(status)status.textContent="A meghívást visszavontuk.";
  await myshiftCompanyLoadMembers();
  if(!isCurrent())return;
  await myshiftCompanyLoadAudit(organizationId);
  if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;
  if(status)status.textContent="A meghívás visszavonása nem sikerült: "+(error.message||"Ismeretlen hiba");
 }
}
async function myshiftCompanySendInvite(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const email=$("companyInviteEmail")?.value.trim();
 const role=$("companyInviteRole")?.value||"worker";
 const button=$("companyInviteButton"),status=$("companyInviteStatus");
 if(!email){if(status)status.textContent="Add meg a munkatárs e-mail-címét.";return;}
 if(!myshiftCompanyOrganizationId||!myshiftCompanyCanManageMembers()){if(status)status.textContent="Csak aktív Céges rendszergazda vagy Cégvezető küldhet meghívót.";return;}
 if(button)button.disabled=true;
 if(status)status.textContent="Meghívó küldése…";
 try{
  const {data,error}=await myshiftSupabase.functions.invoke("manage-company-invitation",{body:{action:"invite",organization_id:organizationId,email,role}});
  if(!isCurrent())return;
  if(error)throw error;
  if(data?.error)throw new Error(data.error);
  if($("companyInviteEmail"))$("companyInviteEmail").value="";
  if(status)status.textContent="A meghívó elküldve. Lejárat: "+new Date(data.expires_at).toLocaleString("hu-HU")+".";
  await myshiftCompanyLoadMembers();
  if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;if(status)status.textContent="A meghívó küldése nem sikerült: "+(error.message||"Ismeretlen hiba");}
 finally{if(isCurrent()&&button)button.disabled=false;}
}
let myshiftCompanyAcceptInFlight=false;
let myshiftCompanyAcceptGeneration=0;
function myshiftCompanyClearInviteToken(){
 const params=new URLSearchParams(location.search);
 if(!params.has("company_invite"))return;
 params.delete("company_invite");
 const cleanUrl=location.pathname+(params.toString()?"?"+params.toString():"")+location.hash;
 history.replaceState({},document.title,cleanUrl);
}
async function myshiftCompanyAcceptPendingInvite(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
if(window.MYSHIFT_APP_KIND==="sajat")return;

 if(myshiftCompanyAcceptInFlight)return;
 const acceptGeneration=++myshiftCompanyAcceptGeneration;
 const params=new URLSearchParams(location.search),inviteToken=params.get("company_invite");
 if(!myshiftSupabase||!myshiftCloudUser)return;
 const invitationId=myshiftCloudUser.user_metadata?.myshift_company_invitation_id||"";
 if(!inviteToken&&!invitationId)return;
 myshiftCompanyAcceptInFlight=true;
 try{
  const body={action:"accept"};
  if(inviteToken)body.token=inviteToken;else body.invitation_id=invitationId;
  const {data,error}=await myshiftSupabase.functions.invoke("manage-company-invitation",{body});
  if(!isCurrent())return;
  if(error)throw error;
  if(data?.error)throw new Error(data.error);
  myshiftCompanyClearInviteToken();
  if(data?.already_accepted){
   // A korábban elfogadott meghívás ne írja felül a felhasználó
   // által választott munkaterületet minden újranyitáskor.
   if(inviteToken){await myshiftSelectWorkspace("company",{restore:true});
  if(!isCurrent())return;}
   else{
    const {error:metadataError}=await myshiftSupabase.auth.updateUser({data:{myshift_company_invitation_id:null}});
    if(!isCurrent())return;
    if(metadataError)console.warn("MYSHIFT: az elfogadott meghívás metaadatának törlése nem sikerült:",metadataError);
   }
   return;
  }
  // Friss meghívás elfogadásakor egyszer váltunk át a céges felületre,
  // majd eltávolítjuk az egyszer használatos meghívásazonosítót.
  if(!inviteToken){
   const {error:metadataError}=await myshiftSupabase.auth.updateUser({data:{myshift_company_invitation_id:null}});
   if(!isCurrent())return;
   if(metadataError)console.warn("MYSHIFT: a meghívás metaadatának törlése nem sikerült:",metadataError);
  }
  alert("A céges meghívást elfogadtad. A munkaterület most betöltődik.");
  await myshiftSelectWorkspace("company",{restore:true});
  if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;alert("A meghívás elfogadása nem sikerült: "+(error.message||"Ismeretlen hiba"));}
 finally{if(acceptGeneration===myshiftCompanyAcceptGeneration)myshiftCompanyAcceptInFlight=false;}
}
async function myshiftCompanySetOwnerCapability(userId,enabled){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const orgId=myshiftCompanyOrganizationId;
 if(!myshiftIsPlatformAdmin||!myshiftCloudUser||userId!==myshiftCloudUser.id||!orgId||!myshiftSupabase)return;
 const target=$("companyMembersList");
 if(target)target.querySelectorAll(".company-owner-capability input").forEach(input=>input.disabled=true);
 try{
  const {error}=await myshiftSupabase.rpc("myshift_set_org_owner_capability",{
   p_organization_id:orgId,
   p_user_id:userId,
   p_enabled:enabled===true
  });
  if(error)throw error;
  if(!isCurrent())return;
  await myshiftCompanyLoadMembers();
  if(!isCurrent())return;
  await myshiftCompanyLoadAudit(orgId);
  if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;
  alert("A külön Cégvezetői jogosultság módosítása nem sikerült: "+(error.message||"Ismeretlen hiba"));
  await myshiftCompanyLoadMembers();
 }finally{
  if(isCurrent()&&target)target.querySelectorAll(".company-owner-capability input").forEach(input=>input.disabled=false);
 }
}
async function myshiftCompanyUpdateMember(id,field,value){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const orgId=myshiftCompanyOrganizationId,status=$("companyMembersStatus");
 if(!myshiftCompanyCanManageMembers()||!["role","status"].includes(field))return;
 if(!(field==="role"?["worker","group_leader","office_admin",...(myshiftIsPlatformAdmin?["company_admin","company_owner"]:[])]:["active","suspended"]).includes(value))return;
 if(status)status.textContent="Módosítás mentése…";
 try{
  const {data:m,error:checkError}=await myshiftSupabase.from("organization_members").select("user_id").eq("id",id).eq("organization_id",orgId).maybeSingle();
  if(!isCurrent())return;
  if(checkError||!m)throw new Error("A tagság ellenőrzése nem sikerült: "+(checkError?.message||"Nem található."));
  if(m.user_id===myshiftCloudUser?.id)throw new Error("A saját Admin-tagságodat innen nem módosíthatod.");
  if(field==="role"&&myshiftIsPlatformAdmin){
   const {data:updatedRole,error}=await myshiftSupabase.rpc("myshift_platform_update_company_member_role_by_id",{p_organization_id:orgId,p_user_id:m.user_id,p_role:value});
   if(!isCurrent())return;
   if(error)throw error;
   if(updatedRole!==value)throw new Error("A szerver nem igazolta vissza a módosított szerepkört.");
  }else{
   const {data:updated,error}=await myshiftSupabase.from("organization_members").update({[field]:value}).eq("id",id).eq("organization_id",orgId).select("id") .maybeSingle();
   if(!isCurrent())return;
   if(error)throw error;
   if(!updated)throw new Error("A módosítás nem mentődött el. A szerver nem adott vissza módosított tagságot; ellenőrizni kell a céges UPDATE jogosultságot.");
  }
  if(status)status.textContent=field==="role"?"A munkatárs szerepköre sikeresen módosult.":"A tagság állapota sikeresen módosult.";
  await myshiftCompanyLoadMembers();
  if(!isCurrent())return;
  await myshiftCompanyLoadAudit(orgId);
  if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;
  if(status)status.textContent="A módosítás nem sikerült: "+(error.message||"Ismeretlen hiba");
  else alert("A módosítás nem sikerült: "+(error.message||"Ismeretlen hiba"));
  await myshiftCompanyLoadMembers();
  if(!isCurrent())return;
 }
}

let myshiftCompanyCalendarMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1);
let myshiftCompanyCalendarEntries=[];
let myshiftCompanyCalendarSelectedDate="";
let myshiftCompanyCalendarMembers=[];
let myshiftCompanyCalendarMembersOrganizationId="";
let myshiftCompanyCalendarSelectedUserId="";
async function myshiftCompanyLoadCalendarMembers(){

 const workspaceGeneration=myshiftCompanyWorkspaceGeneration;
 const organizationId=myshiftCompanyOrganizationId;
 const userId=myshiftCloudUser?.id||"";
 const authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);
 if(!isCurrent())return; const select=$("companyCalendarMemberSelect"),scope=$("companyCalendarScope");
 if(!select||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 if(myshiftCompanyCalendarMembersOrganizationId===myshiftCompanyOrganizationId&&myshiftCompanyCalendarMembers.length){
  if(!myshiftCompanyCalendarMembers.some(x=>x.user_id===myshiftCompanyCalendarSelectedUserId))myshiftCompanyCalendarSelectedUserId=myshiftCloudUser.id;
  select.innerHTML=myshiftCompanyCalendarMembers.map(x=>'<option value="'+myshiftCompanyEscape(x.user_id)+'">'+myshiftCompanyEscape(x.name||"Munkatárs")+(x.status&&x.status!=="active"?" · korábbi munkatárs":"")+(x.user_id===myshiftCloudUser.id?" · Saját naptár":"")+'</option>').join("");
  select.value=myshiftCompanyCalendarSelectedUserId;select.classList.toggle("hidden",myshiftCompanyCalendarMembers.length<2);
  return;
 }
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId&&x.status==="active"),role=membership?.role||"worker";
 const self={user_id:myshiftCloudUser.id,name:myshiftCloudUser.user_metadata?.full_name||myshiftCloudUser.user_metadata?.name||myshiftCloudUser.email||"Saját naptár"};
 let members=[self];
 try{
  const {data,error}=await myshiftSupabase.rpc("myshift_company_work_scope_members",{p_organization_id:myshiftCompanyOrganizationId});
 if(!isCurrent())return;
  if(error)throw error;
  const rows=Array.isArray(data?.members)?data.members:[];
  if(rows.length)members=rows.map(x=>({...x,name:x.name||x.email||"Munkatárs"}));
 }catch(error){console.warn("MYSHIFT: munkatársi naptárkör betöltése nem sikerült:",error?.message||error);}
 if(!members.some(x=>x.user_id===myshiftCloudUser.id))members.unshift(self);
 const unique=new Map();members.forEach(x=>{if(x.user_id&&!unique.has(x.user_id))unique.set(x.user_id,x);});
 myshiftCompanyCalendarMembers=[...unique.values()];myshiftCompanyCalendarMembersOrganizationId=myshiftCompanyOrganizationId;
 if(!myshiftCompanyCalendarMembers.some(x=>x.user_id===myshiftCompanyCalendarSelectedUserId))myshiftCompanyCalendarSelectedUserId=myshiftCloudUser.id;
 select.innerHTML=myshiftCompanyCalendarMembers.map(x=>'<option value="'+myshiftCompanyEscape(x.user_id)+'">'+myshiftCompanyEscape(x.name||"Munkatárs")+(x.user_id===myshiftCloudUser.id?" · Saját naptár":"")+'</option>').join("");
 select.value=myshiftCompanyCalendarSelectedUserId;select.classList.toggle("hidden",myshiftCompanyCalendarMembers.length<2);
 const wide=["admin","company_admin","company_owner","office_admin"].includes(role)||membership?.permissions?.company_owner===true;
 if(scope)scope.textContent=wide?"Céges dolgozók – külön naptárak":role==="group_leader"?"Saját munkacsoport – külön naptárak":myshiftCompanyProjectManagerAccess?"Saját projektek – munkatársak":"Saját céges naptár";
}function myshiftCompanyCalendarMemberChanged(){
 const select=$("companyCalendarMemberSelect"),next=select?.value||myshiftCloudUser?.id||"";
 if(!myshiftCompanyCalendarMembers.some(x=>x.user_id===next))return;
 myshiftCompanyCalendarSelectedUserId=next;void myshiftCompanyLoadCalendar();
}
function myshiftCompanyCategoryToDb(value){
 const map={"Munka":"work","Szabadság":"vacation","Betegszabadság":"sick_leave","Nem dolgoztam":"not_worked",work:"work",vacation:"vacation",sick_leave:"sick_leave",not_worked:"not_worked"};
 return map[String(value||"").trim()]||"";
}
function myshiftCompanyEntryMinutes(entry){
 const category=myshiftCompanyCategoryToDb(entry?.category);
 if(category==="work"){
  const start=String(entry.start_time||"00:00").split(":").map(Number);
  const end=String(entry.end_time||"00:00").split(":").map(Number);
  let startMinutes=start[0]*60+start[1],endMinutes=end[0]*60+end[1];
  if(endMinutes<startMinutes)endMinutes+=1440;
  return Math.max(0,endMinutes-startMinutes-Number(entry.break_minutes||0));
 }
 if(category==="vacation"||category==="sick_leave")return Math.max(0,Number(entry.leave_hours||0)*60);
 return 0;
}
function myshiftCompanyCategoryLabel(value){
 const map={work:"Munka",vacation:"Szabadság",sick_leave:"Betegszabadság",not_worked:"Nem dolgoztam"};
 return map[value]||value||"Munka";
}
function myshiftCompanyDateKey(date){
 return date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");
}
function myshiftCompanyIsValidDateKey(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const [year,month,day]=value.split("-").map(Number);
 const date=new Date(year,month-1,day);
 return date.getFullYear()===year&&date.getMonth()===month-1&&date.getDate()===day;
}
function myshiftCompanyCalendarMove(delta){
 myshiftCompanyCalendarMonth.setMonth(myshiftCompanyCalendarMonth.getMonth()+delta);
 void myshiftCompanyLoadCalendar();
}
function myshiftCompanyWorkCategoryChanged(){
 const category=$("companyWorkCategory")?.value||"Munka";
 const isWork=category==="Munka",isAbsence=category==="Szabadság"||category==="Betegszabadság";
 $("companyWorkStartWrap")?.classList.toggle("hidden",!isWork);
 $("companyWorkEndWrap")?.classList.toggle("hidden",!isWork);
 $("companyWorkBreakWrap")?.classList.toggle("hidden",!isWork);
 $("companyWorkLeaveWrap")?.classList.toggle("hidden",!isAbsence);
 myshiftCompanyWorkLocationChanged();
 const button=$("companyWorkSaveButton"),hint=$("companyWorkLeaveRequestHint");
 if(button)button.textContent=isAbsence?"Távollétigény beküldése":"Céges bejegyzés mentése";
 if(hint)hint.classList.toggle("hidden",!isAbsence);
}
function myshiftCompanySelectCalendarDate(date){
 if(!myshiftCompanyIsValidDateKey(date))return;
 myshiftCompanyCalendarSelectedDate=date;
 myshiftCompanyCalendarMonth=new Date(Number(date.slice(0,4)),Number(date.slice(5,7))-1,1);
 if($("companyWorkDate"))$("companyWorkDate").value=date;
 void myshiftCompanyLoadCalendar();
}

function myshiftCompanyRenderCalendar(){
 const grid=$("companyCalendarGrid"),monthLabel=$("companyCalendarMonth");if(!grid||!monthLabel)return;
 const year=myshiftCompanyCalendarMonth.getFullYear(),month=myshiftCompanyCalendarMonth.getMonth();
 monthLabel.textContent=myshiftCompanyCalendarMonth.toLocaleDateString("hu-HU",{year:"numeric",month:"long"});
 const weekdays=["H","K","Sze","Cs","P","Szo","V"],first=new Date(year,month,1),offset=(first.getDay()+6)%7,days=new Date(year,month+1,0).getDate();
 const entriesByDate=new Map();myshiftCompanyCalendarEntries.forEach(entry=>{const key=entry.work_date;(entriesByDate.get(key)||entriesByDate.set(key,[]).get(key)).push(entry);});
 const categoryClass={work:"work",vacation:"vacation",sick_leave:"sick",not_worked:"off"};
 const categoryLabel={work:"Munka",vacation:"Szabadság",sick_leave:"Betegszabadság",not_worked:"Nem dolgoztam"};
 const statusLabel={pending:"Jóváhagyásra vár",approved:"Jóváhagyva",rejected:"Elutasítva"};
 const workMinutes=entry=>{
  const start=entry.start_time||"00:00",end=entry.end_time||"00:00";
  const startMinutes=Number(start.slice(0,2))*60+Number(start.slice(3,5));
  const endMinutes=Number(end.slice(0,2))*60+Number(end.slice(3,5));
  return Math.max(0,endMinutes-startMinutes-Number(entry.break_minutes||0));
 };
 let html=weekdays.map(day=>'<div class="dayname">'+day+'</div>').join("");
 for(let i=0;i<offset;i++)html+='<div class="calendar-day-empty" aria-hidden="true"></div>';
 for(let day=1;day<=days;day++){
  const key=year+"-"+String(month+1).padStart(2,"0")+"-"+String(day).padStart(2,"0"),items=entriesByDate.get(key)||[],selected=key===myshiftCompanyCalendarSelectedDate;
  const approvedItems=items.filter(x=>x.approval_status==="approved");
  const approvedCategories=approvedItems.map(x=>myshiftCompanyCategoryToDb(x.category));
  const cls=["work","vacation","sick_leave","not_worked"].map(cat=>categoryClass[cat]).find((className,index)=>approvedCategories.includes(["work","vacation","sick_leave","not_worked"][index]))||"";
  const pending=items.some(x=>x.approval_status==="pending"),rejected=items.some(x=>x.approval_status==="rejected"),approved=approvedItems.length>0;
  const state=pending?"pending":rejected?"rejected":approved?"approved":"";
  const today=key===new Date().toISOString().slice(0,10)?"today":"";
  const minutes=approvedItems.filter(x=>myshiftCompanyCategoryToDb(x.category)==="work").reduce((n,x)=>n+workMinutes(x),0);
  const hours=minutes/60;
  const detail=hours>0?'<span class="calendar-day-hours">'+(Number.isInteger(hours)?hours:hours.toFixed(1))+' óra</span>':"";
  const dot=state?'<span class="company-calendar-status-dot '+state+'" aria-hidden="true"></span>':"";
  const title=items.length?items.map(x=>(categoryLabel[myshiftCompanyCategoryToDb(x.category)]||myshiftCompanyCategoryLabel(x.category))+" · "+(statusLabel[x.approval_status]||x.approval_status||"")).join(", "):"Nincs bejegyzés";
  html+='<button type="button" class="day '+cls+' '+today+' '+(selected?"selected":"")+'" onclick="myshiftCompanySelectCalendarDate(\''+key+'\')" title="'+myshiftCompanyEscape(title)+'" aria-label="'+key+' — '+myshiftCompanyEscape(title)+'" aria-pressed="'+selected+'"><span class="calendar-day-number">'+day+'</span>'+detail+dot+'</button>';
 }
 grid.innerHTML=html;
 const monthEntries=myshiftCompanyCalendarEntries.filter(e=>e.approval_status==="approved");
 const worked=monthEntries.filter(e=>myshiftCompanyCategoryToDb(e.category)==="work");
 const vacations=monthEntries.filter(e=>myshiftCompanyCategoryToDb(e.category)==="vacation");
 const sickLeaves=monthEntries.filter(e=>myshiftCompanyCategoryToDb(e.category)==="sick_leave");
 const totalMinutes=worked.reduce((n,e)=>n+workMinutes(e),0),totalHours=totalMinutes/60;
 const workDays=new Set(worked.map(e=>e.work_date)).size;
 const vacationDays=new Set(vacations.map(e=>e.work_date)).size;
 const sickDays=new Set(sickLeaves.map(e=>e.work_date)).size;
 const pendingCount=myshiftCompanyCalendarEntries.filter(e=>e.approval_status==="pending").length;
 const metrics=$("companyCalendarMetrics");
 if(metrics)metrics.innerHTML=
  '<div class="company-calendar-metric work"><small>Ledolgozott idő</small><strong>'+(Number.isInteger(totalHours)?totalHours:totalHours.toFixed(1))+' óra</strong></div>'+
  '<div class="company-calendar-metric days"><small>Munkanapok</small><strong>'+workDays+' nap</strong></div>'+
  '<div class="company-calendar-metric vacation"><small>Szabadság</small><strong>'+vacationDays+' nap</strong></div>'+
  '<div class="company-calendar-metric sick"><small>Betegszabadság</small><strong>'+sickDays+' nap</strong></div>'+
  '<div class="company-calendar-metric pending"><small>Jóváhagyásra vár</small><strong>'+pendingCount+' db</strong></div>';
 const selected=myshiftCompanyCalendarSelectedDate||myshiftCompanyDateKey(new Date()),items=entriesByDate.get(selected)||[],target=$("companyCalendarDayEntries");
 if(target)target.innerHTML='<div class="company-audit-item"><strong>'+new Date(selected+"T12:00:00").toLocaleDateString("hu-HU",{year:"numeric",month:"long",day:"numeric"})+'</strong>'+(items.length?items.map(e=>{
  const category=myshiftCompanyCategoryToDb(e.category),minutes=myshiftCompanyEntryMinutes(e);
  const person=myshiftCompanyMemberNames[e.created_by||e.user_id]||myshiftCompanyMemberNames[e.user_id]||"Dolgozó";
  const status=statusLabel[e.approval_status]||e.approval_status||"";
  return '<div class="company-audit-meta" style="margin-top:9px"><strong>'+myshiftCompanyEscape(person)+'</strong> · '+myshiftCompanyEscape(categoryLabel[category]||myshiftCompanyCategoryLabel(e.category))+' · '+myshiftCompanyEscape([e.start_time,e.end_time].filter(Boolean).join("–")||"Időpont nélkül")+' · '+(minutes/60).toLocaleString("hu-HU",{maximumFractionDigits:1})+' óra · '+myshiftCompanyEscape(status)+'</div>';
 }).join(""):'<div class="company-audit-meta" style="margin-top:7px">Erre a napra még nincs céges bejegyzés.</div>')+'</div>';
 if($("companyWorkDate")&&myshiftCompanyCalendarSelectedDate)$("companyWorkDate").value=myshiftCompanyCalendarSelectedDate;
}
async function myshiftCompanyLoadCalendar(){

 const workspaceGeneration=myshiftCompanyWorkspaceGeneration;
 const organizationId=myshiftCompanyOrganizationId;
 const userId=myshiftCloudUser?.id||"";
 const authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);
 if(!isCurrent())return; const grid=$("companyCalendarGrid");
 if(!myshiftCompanyOrganizationId||!myshiftSupabase||!myshiftCloudUser){if(grid)grid.innerHTML='<div class="company-audit-empty">Jelentkezz be a céges naptár megnyitásához.</div>';return;}
 await myshiftCompanyLoadCalendarMembers();
 if(!isCurrent())return;
 const selectedUserId=myshiftCompanyCalendarSelectedUserId||myshiftCloudUser.id;
 if(!myshiftCompanyCalendarMembers.some(x=>x.user_id===selectedUserId)){if(grid)grid.innerHTML='<div class="company-audit-empty">Ehhez a naptárhoz nincs megtekintési jogosultság.</div>';return;}
 const year=myshiftCompanyCalendarMonth.getFullYear(),month=myshiftCompanyCalendarMonth.getMonth();
 const from=myshiftCompanyDateKey(new Date(year,month,1));
 const to=myshiftCompanyDateKey(new Date(year,month+1,0));
 if(grid)grid.innerHTML='<div class="company-audit-empty" style="grid-column:1/-1">Naptár betöltése…</div>';
 const {data,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries")
  .select("id,user_id,created_by,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status")
  .eq("organization_id",myshiftCompanyOrganizationId).eq("user_id",selectedUserId).gte("work_date",from).lte("work_date",to)
  .order("work_date",{ascending:true}).order("id",{ascending:true}));
 if(!isCurrent())return;
 if(error){if(grid)grid.innerHTML='<div class="company-audit-empty" style="grid-column:1/-1">A céges naptár betöltése nem sikerült: '+myshiftCompanyEscape(error.message)+'</div>';return;}
 myshiftCompanyCalendarEntries=data||[];
 await myshiftCompanyLoadWorkEntryProjects();
 if(!isCurrent())return;
 if(!myshiftCompanyCalendarSelectedDate||!myshiftCompanyCalendarSelectedDate.startsWith(year+"-"+String(month+1).padStart(2,"0"))){
  myshiftCompanyCalendarSelectedDate=myshiftCompanyDateKey(new Date());
  if(!myshiftCompanyCalendarSelectedDate.startsWith(year+"-"+String(month+1).padStart(2,"0")))myshiftCompanyCalendarSelectedDate=from;
 }
 myshiftCompanyRenderCalendar();
}
function myshiftCompanyWorkLocationChanged(){
 const isWork=($("companyWorkCategory")?.value||"Munka")==="Munka";
 const wrap=$("companyWorkProjectWrap"),select=$("companyWorkProject");
 if(wrap)wrap.classList.toggle("hidden",!isWork);
 // A projekt minden céges munkanapnál opcionális, helyszíntől függetlenül.
 if(select)select.required=false;
}
async function myshiftCompanyLoadWorkEntryProjects(){

 const workspaceGeneration=myshiftCompanyWorkspaceGeneration;
 const organizationId=myshiftCompanyOrganizationId;
 const userId=myshiftCloudUser?.id||"";
 const authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);
 if(!isCurrent())return; const select=$("companyWorkProject");
 if(!select||!myshiftSupabase||!myshiftCompanyOrganizationId||!myshiftCloudUser)return;
 select.innerHTML="";select.disabled=true;select.required=false;
 try{
  // A projekt minden munkavégzési helyen opcionális; csak a dolgozóhoz rendelt aktív projektek jelennek meg.
  const {data:assignments,error:assignmentError}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_project_members")
   .select("project_id").eq("organization_id",myshiftCompanyOrganizationId).eq("user_id",myshiftCloudUser.id));
 if(!isCurrent())return;
  if(assignmentError)throw assignmentError;
  const assignedIds=[...new Set((assignments||[]).map(item=>item.project_id).filter(Boolean))];
  const placeholder=document.createElement("option");placeholder.value="";placeholder.textContent="Nincs projekt / nem tartozik projekthez";
  select.appendChild(placeholder);
  if(!assignedIds.length){select.disabled=false;myshiftCompanyWorkLocationChanged();return;}
  const {data:projects,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_projects")
   .select("id,name,status").eq("organization_id",myshiftCompanyOrganizationId).eq("status","active")
   .in("id",assignedIds).order("name",{ascending:true}).order("id",{ascending:true}));
 if(!isCurrent())return;
  if(error)throw error;
  const active=(projects||[]).filter(project=>project.status==="active"&&assignedIds.includes(project.id));
  active.forEach(project=>{
   const option=document.createElement("option");option.value=project.id;
   option.textContent=project.name||"Névtelen projekt";select.appendChild(option);
  });
  select.disabled=false;
  myshiftCompanyWorkLocationChanged();
 }catch(error){
  if(!isCurrent())return;
  select.disabled=false;
  select.innerHTML="";
  const option=document.createElement("option");option.value="";option.textContent="Projektlista nem elérhető – projekt nélkül is menthető";select.appendChild(option);
  const status=$("companyWorkSaveStatus");if(status)status.textContent="A projektlista nem tölthető be: "+(error?.message||"Ismeretlen hiba")+". A projekt nélküli rögzítés továbbra is lehetséges.";
 }
}

async function myshiftCompanySaveWorkEntry(event){
 event?.preventDefault();
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const status=$("companyWorkSaveStatus"),button=$("companyWorkSaveButton");
 if(!myshiftSupabase||!myshiftCloudUser||!organizationId){if(status)status.textContent="A céges bejelentkezés vagy munkaterület hiányzik.";return;}
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===organizationId&&x.status==="active");
 if(!membership){if(status)status.textContent="Nincs aktív céges tagságod.";return;}
 const date=$("companyWorkDate")?.value||"",category=$("companyWorkCategory")?.value||"";
 if(!myshiftCompanyIsValidDateKey(date)||!["Munka","Szabadság","Betegszabadság","Nem dolgoztam"].includes(category)){if(status)status.textContent="Ellenőrizd a dátumot és a nap típusát.";return;}
 const isWork=category==="Munka";
 const start=isWork?$("companyWorkStart")?.value||"":null,end=isWork?$("companyWorkEnd")?.value||"":null;
 const breakMinutes=isWork?Number($("companyWorkBreak")?.value||0):0;
 const leaveHours=category==="Szabadság"||category==="Betegszabadság"?Number($("companyWorkLeave")?.value||0):0;
 if(isWork){
  const validTime=value=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value||"");
  if(!validTime(start)||!validTime(end)){if(status)status.textContent="Adj meg érvényes kezdési és befejezési időpontot.";return;}
  const startMinutes=Number(start.slice(0,2))*60+Number(start.slice(3,5));
  const endMinutes=Number(end.slice(0,2))*60+Number(end.slice(3,5));
  if(endMinutes<=startMinutes){if(status)status.textContent="A befejezésnek későbbinek kell lennie a kezdésnél. Éjszakába nyúló műszakot külön napokra kell bontani.";return;}
  if(!Number.isInteger(breakMinutes)||breakMinutes<0||breakMinutes>endMinutes-startMinutes){if(status)status.textContent="A szünet nem lehet negatív vagy hosszabb a munkaidőnél.";return;}
 }
 if((category==="Szabadság"||category==="Betegszabadság")&&(!Number.isFinite(leaveHours)||leaveHours<0||leaveHours>24)){if(status)status.textContent="A távolléti órák 0 és 24 között lehetnek.";return;}
 const workLocation=isWork?($("companyWorkLocation")?.value||"workshop"):"";
 if(isWork&&!["workshop","site"].includes(workLocation)){if(status)status.textContent="Válaszd ki, hogy a műhelyben vagy külső helyszínen dolgoztál.";return;}
 const projectSelect=$("companyWorkProject");
 const hasAssignedActiveProject=isWork&&workLocation==="workshop"&&!!projectSelect&&[...projectSelect.options].some(option=>!!option.value);
 const selectedProjectId=isWork?(projectSelect?.value||null):null;
 if(hasAssignedActiveProject&&!selectedProjectId){if(status)status.textContent="Műhelymunka esetén válassz a hozzád rendelt aktív projektek közül, ha van ilyen projekt.";return;}
 const payload={organization_id:organizationId,user_id:myshiftCloudUser.id,created_by:myshiftCloudUser.id,work_date:date,category:myshiftCompanyCategoryToDb(category),start_time:start,end_time:end,break_minutes:breakMinutes,leave_hours:leaveHours,note:($("companyWorkNote")?.value||"").trim(),project_id:selectedProjectId,work_location:workLocation||null};
 if(button){button.disabled=true;button.textContent="Mentés…";}
 if(status)status.textContent="Céges bejegyzés mentése…";
 try{
  const {data:existingEntries,error:existingError}=await myshiftSupabase.from("organization_work_entries").select("id,approval_status")
   .eq("organization_id",organizationId).eq("user_id",myshiftCloudUser.id).eq("work_date",date).limit(2);
  if(existingError)throw existingError;
  if(!isCurrent())return;
  if(existingEntries?.length)throw new Error(existingEntries.length>1
   ?"Erre a napra már több céges bejegyzés is található. Új mentés helyett ellenőrzés szükséges."
   :"Erre a napra már van céges bejegyzés. A meglévő bejegyzést keresd meg a céges munkaidő-listában, és a jogosultságod szerint javítsd vagy kérj javítást.");
  const {error}=await myshiftSupabase.from("organization_work_entries").insert(payload);
  if(!isCurrent())return;
  if(error){if(error.code==="23505")throw new Error("Erre a napra már van céges munkaidő-bejegyzés. A duplikált mentést az adatbázis is megakadályozta.");throw error;}
  myshiftCompanyCalendarMonth=new Date(Number(date.slice(0,4)),Number(date.slice(5,7))-1,1);
  myshiftCompanyCalendarSelectedDate=date;
  if($("companyWorkNote"))$("companyWorkNote").value="";
  if($("companyWorkProject"))void myshiftCompanyLoadWorkEntryProjects();
  if(status)status.textContent=(category==="Szabadság"||category==="Betegszabadság")?"A távollétigény elküldve. Jóváhagyásig nem végleges.":"A céges bejegyzés elmentve. A jóváhagyási szabály érvényesült."
  await myshiftCompanyLoadCalendar();
  if(!isCurrent())return;await myshiftCompanyLoadWorkEntries();
  if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;if(status)status.textContent="A mentés nem sikerült: "+(error?.message||"Ismeretlen hiba");}
 finally{if(isCurrent()&&button){button.disabled=false;button.textContent="Céges bejegyzés mentése";}}
}

async function myshiftCompanyLoadWorkEntries(){

 const workspaceGeneration=myshiftCompanyWorkspaceGeneration;
 const organizationId=myshiftCompanyOrganizationId;
 const userId=myshiftCloudUser?.id||"";
 const authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);
 if(!isCurrent())return; const orgId=myshiftCompanyOrganizationId;
 const target=$("companyWorkEntriesList");
 const archiveTarget=$("companyReviewedArchivePanel");
 const requestsTarget=$("companyEditRequestsList");
 const requestsPanel=$("companyEditRequestsPanel");
 if(!orgId||!target||!myshiftSupabase)return;
 target.innerHTML='<div class="company-audit-empty">Munkaidő-bejegyzések betöltése…</div>';
 if(archiveTarget){archiveTarget.classList.add("hidden");archiveTarget.innerHTML="";}
 const {data:entries,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries")
  .select("id,user_id,created_by,project_id,work_location,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status,approved_by,created_at")
  .eq("organization_id",orgId).order("work_date",{ascending:false}).order("id",{ascending:true}));
 if(!isCurrent())return;
 if(error){target.innerHTML='<div class="company-audit-empty">A bejegyzések betöltése nem sikerült: '+myshiftCompanyEscape(error.message)+'</div>';if(archiveTarget){archiveTarget.classList.add("hidden");archiveTarget.innerHTML="";}return;}
 const approvalMembership=myshiftCompanyMemberships.find(x=>x.organization_id===orgId);
 const isApprovalOwner=approvalMembership?.role==="company_owner"||approvalMembership?.permissions?.company_owner===true;
 myshiftCompanyMemberNames={};
 if(["admin","company_admin","company_owner"].includes(approvalMembership?.role)||isApprovalOwner){const {data:memberOverview}=await myshiftSupabase.rpc("myshift_company_members_overview",{p_organization_id:orgId});
 if(!isCurrent())return;(memberOverview?.members||[]).forEach(member=>{const label=member.name||member.email||"Dolgozó";if(member.user_id)myshiftCompanyMemberNames[member.user_id]=label;});}
 const isApprovalGroupLeader=approvalMembership?.role==="group_leader";
 let managerProjectIds=new Set();
 if(!isApprovalOwner){
  const {data:managerAssignments}=await myshiftSupabase.from("organization_project_members").select("project_id")
   .eq("organization_id",orgId).eq("user_id",myshiftCloudUser.id).eq("project_role","manager");
 if(!isCurrent())return;
  managerProjectIds=new Set((managerAssignments||[]).map(item=>item.project_id).filter(Boolean));
 }
 if(!entries?.length){target.innerHTML='<div class="company-audit-empty">Még nincs megjeleníthető munkaidő-bejegyzés.</div>';}
 else{
  const labels={pending:"Jóváhagyásra vár",approved:"Jóváhagyva",rejected:"Elutasítva"};
  const renderEntry=e=>{

   const own=e.user_id===myshiftCloudUser?.id;
   const status=labels[e.approval_status]||e.approval_status||"Ismeretlen";
   const date=e.work_date?new Date(e.work_date+"T12:00:00").toLocaleDateString("hu-HU"):"—";
   const time=[e.start_time||"",e.end_time||""].filter(Boolean).join("–");
   const creator=myshiftCompanyMemberNames[e.created_by||e.user_id]||myshiftCompanyMemberNames[e.user_id]||"Dolgozó";
   const durationMinutes=myshiftCompanyEntryMinutes(e);
   const durationText=(durationMinutes/60).toLocaleString("hu-HU",{maximumFractionDigits:1});
   const canDirectEdit=own&&(e.approval_status==="pending"||e.approval_status==="rejected"||(e.approval_status==="approved"&&e.approved_by===null&&myshiftCompanyOrganizations.find(o=>o.id===orgId)?.work_approval_required===false));
   const edit=canDirectEdit?'<button type="button" class="secondary" onclick="myshiftCompanyEditWorkEntry(\''+myshiftCompanyEscape(e.id)+'\')">Bejegyzés javítása</button>':"";
   const repair=own&&e.approval_status==="approved"&&!!e.approved_by
    ?'<button type="button" class="secondary" onclick="myshiftCompanyRequestEntryEdit(\''+myshiftCompanyEscape(e.id)+'\')">Javítás kérése</button>':"";
   const isApprovalManager=["admin","company_admin"].includes(approvalMembership?.role);
   const canApprove=approvalMembership?.role!=="office_admin"&&!own&&e.approval_status==="pending"&&(isApprovalOwner||isApprovalManager||isApprovalGroupLeader||(!!e.project_id&&managerProjectIds.has(e.project_id)));
   const isAbsence=e.category==="vacation"||e.category==="sick_leave";
   const approvalActions=canApprove
    ?'<button type="button" onclick="myshiftCompanyReviewWorkEntry(\''+myshiftCompanyEscape(e.id)+'\',\'approved\')">' +(isAbsence?"Távollét jóváhagyása":"Jóváhagyás")+'</button><button type="button" class="secondary" onclick="myshiftCompanyReviewWorkEntry(\''+myshiftCompanyEscape(e.id)+'\',\'rejected\')">' +(isAbsence?"Távollét elutasítása":"Elutasítás")+'</button>':"";

   const projectName=myshiftCompanyProjects?.find(project=>project.id===e.project_id)?.name||"Projekt nincs megadva";
   const locationLabel=e.work_location==="workshop"?"Műhelyben":e.work_location==="site"?"Helyszínen":"Helyszín nincs megadva";
   return '<article class="company-audit-item"><div class="company-audit-item-head"><strong>'+myshiftCompanyEscape(date)+' · '+myshiftCompanyEscape(myshiftCompanyCategoryLabel(e.category))+'</strong><span>'+myshiftCompanyEscape(status)+'</span></div><div class="company-audit-meta">'+myshiftCompanyEscape(time||"Időpont nincs megadva")+' · '+myshiftCompanyEscape(durationText)+' óra · '+myshiftCompanyEscape(projectName)+' · '+myshiftCompanyEscape(locationLabel)+' · Rögzítette: '+myshiftCompanyEscape(creator)+(own?' · Saját bejegyzés':'')+'</div>'+'<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">'+edit+repair+approvalActions+'</div></article>';
  
  };
  const pendingEntries=entries.filter(e=>e.approval_status==="pending");
  const reviewedEntries=entries.filter(e=>e.approval_status==="rejected"||(e.approval_status==="approved"&&e.approved_by!==null));
  const pendingHtml=pendingEntries.length?pendingEntries.map(renderEntry).join(""):'<div class="company-audit-empty">Nincs függőben lévő munkaidő-bejegyzés.</div>';
  target.innerHTML=pendingHtml;
  if(archiveTarget){
   archiveTarget.classList.toggle("hidden",reviewedEntries.length===0);
   archiveTarget.innerHTML=reviewedEntries.length?'<div class="company-reviewed-archive-heading"><div class="company-reviewed-archive-kicker">MUNKAIDŐ · ARCHÍVUM</div><div class="company-reviewed-archive-heading-row"><span class="company-audit-heading-icon" aria-hidden="true"></span><h3>Elbírált kérelmek</h3><span class="company-reviewed-archive-meta">'+reviewedEntries.length+' bejegyzés</span></div><p>A jóváhagyott és elutasított kérelmek külön gyűjteménye.</p></div><details class="company-reviewed-archive"><summary><span class="company-reviewed-archive-toggle-label">Korábbi kérelmek megtekintése</span><i class="company-reviewed-archive-chevron" aria-hidden="true"></i></summary><div class="company-reviewed-archive-list">'+reviewedEntries.map(renderEntry).join("")+'</div></details>':"";
  }
 }
 if(!requestsPanel||!requestsTarget)return;
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===orgId);
 const isReviewOwner=membership?.role==="company_owner"||membership?.permissions?.company_owner===true;
 const isOfficeAdmin=approvalMembership?.role==="office_admin";
 const isApprovalManager=["admin","company_admin"].includes(approvalMembership?.role);
 const canReadRequests=isOfficeAdmin||isReviewOwner||isApprovalManager||isApprovalGroupLeader||managerProjectIds.size>0;
 requestsPanel.classList.toggle("hidden",!canReadRequests);
 if(!canReadRequests)return;
 requestsTarget.innerHTML='<div class="company-audit-empty">Javítási kérelmek betöltése…</div>';
 const {data:requests,error:requestError}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entry_edit_requests")
  .select("id,work_entry_id,requested_by,reason,status,created_at")
  .eq("organization_id",orgId).eq("status","pending").order("created_at",{ascending:true}).order("id",{ascending:true}));
 if(!isCurrent())return;
 if(requestError){requestsTarget.innerHTML='<div class="company-audit-empty">A kérelmek betöltése nem sikerült: '+myshiftCompanyEscape(requestError.message)+'</div>';return;}
 if(!requests?.length){requestsTarget.innerHTML='<div class="company-audit-empty">Nincs függőben lévő javítási kérelem.</div>';return;}
 const entryIds=requests.map(r=>r.work_entry_id).filter(Boolean);
 const {data:requestEntries,error:entryError}=await myshiftSupabase.from("organization_work_entries")
  .select("id,project_id,user_id").eq("organization_id",orgId).in("id",entryIds);
 if(!isCurrent())return;
 if(entryError){requestsTarget.innerHTML='<div class="company-audit-empty">A kérelmekhez tartozó bejegyzések betöltése nem sikerült: '+myshiftCompanyEscape(entryError.message)+'</div>';return;}
 const projectByEntry=new Map((requestEntries||[]).map(e=>[e.id,e.project_id]));
 const userByEntry=new Map((requestEntries||[]).map(e=>[e.id,e.user_id]));
 let groupMemberIds=new Set();
 if(isApprovalGroupLeader){
  const {data:scopeData,error:scopeError}=await myshiftSupabase.rpc("myshift_company_work_scope_members",{p_organization_id:orgId});
 if(!isCurrent())return;
  if(scopeError){requestsTarget.innerHTML='<div class="company-audit-empty">A munkacsoport jogosultságainak ellenőrzése nem sikerült: '+myshiftCompanyEscape(scopeError.message)+'</div>';return;}
  groupMemberIds=new Set((scopeData?.members||[]).map(member=>member.user_id).filter(userId=>userId&&userId!==myshiftCloudUser?.id));
 }
 const reviewableRequests=isOfficeAdmin?requests:requests.filter(r=>isReviewOwner||isApprovalManager||(isApprovalGroupLeader&&groupMemberIds.has(userByEntry.get(r.work_entry_id)))||(!!projectByEntry.get(r.work_entry_id)&&managerProjectIds.has(projectByEntry.get(r.work_entry_id))));
 if(!reviewableRequests.length){requestsTarget.innerHTML='<div class="company-audit-empty">Nincs olyan függő javítási kérelem, amely a hozzád rendelt projekthez tartozik.</div>';return;}
 requestsTarget.innerHTML=reviewableRequests.map(r=>{
  const details='<article class="company-audit-item"><div class="company-audit-item-head"><strong>Javítási kérelem</strong><time>'+myshiftCompanyEscape(r.created_at?new Date(r.created_at).toLocaleString("hu-HU"):"")+'</time></div><div class="company-audit-meta">Dolgozó: '+myshiftCompanyEscape(r.requested_by)+' · Bejegyzés: '+myshiftCompanyEscape(r.work_entry_id)+'</div><p>'+myshiftCompanyEscape(r.reason)+'</p>';
  const actions=isOfficeAdmin?'<div class="company-audit-meta">Csak megtekintési jogosultság</div>':'<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" onclick="myshiftCompanyReviewEditRequest(&quot;'+myshiftCompanyEscape(r.id)+'&quot;,&quot;approved&quot;)">Javítás engedélyezése</button><button type="button" class="secondary" onclick="myshiftCompanyReviewEditRequest(&quot;'+myshiftCompanyEscape(r.id)+'&quot;,&quot;rejected&quot;)">Elutasítás</button></div>';
  return details+actions+'</article>';
 }).join("");
}
async function myshiftCompanyReviewWorkEntry(entryId,decision){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!["approved","rejected"].includes(decision)||!myshiftSupabase||!myshiftCloudUser)return;
 const action=decision==="approved"?"jóváhagyni":"elutasítani";
 if(!confirm("Biztosan szeretnéd "+action+" ezt a céges munkaidő-bejegyzést?"))return;
 const {error}=await myshiftSupabase.rpc("myshift_review_pending_work_entry_safe",{p_work_entry_id:entryId,p_decision:decision});
 if(!isCurrent())return;
 if(error){alert("A döntés mentése nem sikerült: "+error.message);return;}
 alert(decision==="approved"?"A céges munkaidő-bejegyzést jóváhagytuk.":"A céges munkaidő-bejegyzést elutasítottuk.");
 await myshiftCompanyLoadCalendar();
  if(!isCurrent())return;
 await myshiftCompanyLoadWorkEntries();
  if(!isCurrent())return;
 await myshiftCompanyLoadAudit(organizationId);
  if(!isCurrent())return;
}

async function myshiftCompanyEditWorkEntry(entryId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!myshiftSupabase||!myshiftCloudUser||!organizationId)return;
 const {data:entry,error:loadError}=await myshiftSupabase.from("organization_work_entries")
  .select("id,user_id,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status,approved_by")
  .eq("id",entryId).eq("organization_id",organizationId).maybeSingle();
 if(!isCurrent())return;
 if(loadError||!entry||entry.user_id!==myshiftCloudUser?.id){alert("A saját bejegyzés betöltése nem sikerült.");return;}
 const {data:privateNote,error:noteError}=await myshiftSupabase.rpc("myshift_get_own_work_entry_note",{p_work_entry_id:entryId});
 if(!isCurrent())return;
 if(noteError){alert("A saját megjegyzés betöltése nem sikerült: "+(noteError.message||"Ismeretlen hiba"));return;}
 const approvalRequired=myshiftCompanyOrganizations.find(o=>o.id===organizationId)?.work_approval_required!==false;
 if(!(entry.approval_status==="pending"||entry.approval_status==="rejected"||(entry.approval_status==="approved"&&entry.approved_by===null&&!approvalRequired))){
  alert("Ez a bejegyzés már vezető által jóváhagyott vagy zárolt. Közvetlenül nem módosítható; használj javítási kérelmet.");return;
 }
 const ask=(label,value)=>window.prompt(label,value??"");
 const workDate=ask("Munkanap (ÉÉÉÉ-HH-NN):",entry.work_date);if(workDate===null)return;
 const category=ask("Kategória (Munka / Szabadság / Betegszabadság / Nem dolgoztam):",myshiftCompanyCategoryLabel(entry.category));if(category===null)return;
 const validCategories=["Munka","Szabadság","Betegszabadság","Nem dolgoztam"];
 if(!myshiftCompanyIsValidDateKey(workDate)||!validCategories.includes(category.trim())){alert("Érvénytelen dátum vagy nap-típus.");return;}
 const isWork=category.trim()==="Munka";let start=null,end=null,breakMinutes=0,leaveHours=0;
 if(isWork){
  start=ask("Kezdés (ÓÓ:PP):",entry.start_time||"08:00");if(start===null)return;
  end=ask("Befejezés (ÓÓ:PP):",entry.end_time||"16:00");if(end===null)return;
  const breakValue=ask("Szünet percben:",String(entry.break_minutes??0));if(breakValue===null)return;breakMinutes=Number(breakValue);
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||!Number.isInteger(breakMinutes)||breakMinutes<0){alert("Ellenőrizd a kezdést, befejezést és a szünetet.");return;}
  const sm=Number(start.slice(0,2))*60+Number(start.slice(3,5)),em=Number(end.slice(0,2))*60+Number(end.slice(3,5));
  if(em<=sm||breakMinutes>em-sm){alert("A befejezésnek későbbinek kell lennie a kezdésnél, a szünet pedig nem lehet hosszabb a munkaidőnél.");return;}
 }else if(category.trim()==="Szabadság"||category.trim()==="Betegszabadság"){
  const leaveValue=ask("Távollét órában:",String(entry.leave_hours??8));if(leaveValue===null)return;leaveHours=Number(leaveValue);
  if(!Number.isFinite(leaveHours)||leaveHours<0||leaveHours>24){alert("A távolléti órák 0 és 24 között lehetnek.");return;}
 }
 const note=ask("Megjegyzés:",privateNote||"");if(note===null)return;
 try{
  const {data:existing,error:existingError}=await myshiftSupabase.from("organization_work_entries").select("id")
   .eq("organization_id",organizationId).eq("user_id",myshiftCloudUser.id).eq("work_date",workDate).neq("id",entryId).limit(1);
  if(existingError)throw existingError;
  if(!isCurrent())return;
  if(existing?.length){alert("Erre a napra már van másik céges bejegyzésed. A dátum nem módosítható erre a napra.");return;}
  const updatePayload={work_date:workDate,category:myshiftCompanyCategoryToDb(category),start_time:start,end_time:end,break_minutes:breakMinutes,leave_hours:leaveHours,note:note.trim()};
  // Elutasított bejegyzés javítása után ismét vezetői jóváhagyás szükséges.
  if(entry.approval_status==="rejected"){
   updatePayload.approval_status="pending";
   updatePayload.approved_by=null;
   updatePayload.approved_at=null;
  }
  const {error}=await myshiftSupabase.from("organization_work_entries").update(updatePayload).eq("id",entryId).eq("organization_id",organizationId);
  if(!isCurrent())return;
  if(error){if(error.code==="23505")throw new Error("Erre a napra már van másik céges bejegyzésed.");throw error;}
  alert("A bejegyzés javítása sikerült. Ha jóváhagyás szükséges, ismét vezetői elbírálásra vár.");
  await myshiftCompanyLoadCalendar();
  if(!isCurrent())return;await myshiftCompanyLoadWorkEntries();
  if(!isCurrent())return;await myshiftCompanyLoadAudit(organizationId);
  if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;alert("A bejegyzés mentése nem sikerült: "+(error?.message||"Ismeretlen hiba"));}
}

async function myshiftCompanyRequestEntryEdit(entryId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!myshiftSupabase||!myshiftCloudUser||!organizationId)return;
 const reason=window.prompt("Miért szükséges a javítás? (legalább 3 karakter)");
 if(reason===null)return;
 if(reason.trim().length<3){alert("A javítás okát legalább 3 karakterben add meg.");return;}
 const {error}=await myshiftSupabase.rpc("myshift_request_work_entry_edit",{p_work_entry_id:entryId,p_reason:reason.trim()});
 if(!isCurrent())return;
 if(error){alert("A javítási kérelem elküldése nem sikerült: "+error.message);return;}
 alert("A javítási kérelmet elküldtük a jogosult vezetőnek.");
 await myshiftCompanyLoadWorkEntries();
  if(!isCurrent())return;
}
async function myshiftCompanyReviewEditRequest(requestId,decision){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!["approved","rejected"].includes(decision)||!myshiftSupabase||!myshiftCloudUser||!organizationId)return;
 const label=decision==="approved"?"engedélyezni":"elutasítani";
 if(!confirm("Biztosan szeretnéd "+label+" a javítási kérelmet?"))return;
 const {error}=await myshiftSupabase.rpc("myshift_review_work_entry_edit_request",{p_request_id:requestId,p_decision:decision});
 if(!isCurrent())return;
 if(error){alert("A döntés mentése nem sikerült: "+error.message);return;}
 alert(decision==="approved"?"A javítást engedélyeztük. A dolgozó most módosíthatja a bejegyzést, amely újra jóváhagyásra vár.":"A javítási kérelmet elutasítottuk.");
 await myshiftCompanyLoadWorkEntries();
  if(!isCurrent())return;
 await myshiftCompanyLoadAudit(organizationId);
  if(!isCurrent())return;
}

async function myshiftCompanyLoadAudit(organizationId){
 const target=$("companyAuditList");if(!target)return;
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration;
 const userId=myshiftCloudUser?.id||"";
 const authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);
 if(!isCurrent())return;
 target.innerHTML='<div class="company-audit-empty">A módosítási napló betöltése…</div>';
 const {data,error}=await myshiftSupabase.from("organization_audit_log").select("id,actor_user_id,table_name,record_id,operation,old_data,new_data,changed_at").eq("organization_id",organizationId).order("changed_at",{ascending:false}).limit(100);
 if(!isCurrent())return;
 if(error){target.innerHTML='<div class="company-audit-empty">A napló betöltése nem sikerült: '+myshiftCompanyEscape(error.message)+'</div>';return;}
 if(!data?.length){target.innerHTML='<div class="company-audit-empty">Még nincs rögzített céges módosítás. Az új létrehozások, módosítások és törlések itt jelennek majd meg.</div>';return;}
 const labels={INSERT:"LÉTREHOZÁS",UPDATE:"MÓDOSÍTÁS",DELETE:"TÖRLÉS"};
 target.innerHTML=data.map(item=>{
  const before=item.old_data?JSON.stringify(item.old_data,null,2):"—";
  const after=item.new_data?JSON.stringify(item.new_data,null,2):"—";
  const time=item.changed_at?new Date(item.changed_at).toLocaleString("hu-HU"):"Ismeretlen időpont";
  return '<article class="company-audit-item"><div class="company-audit-item-head"><strong>'+myshiftCompanyEscape(labels[item.operation]||item.operation)+' · '+myshiftCompanyEscape(item.table_name)+'</strong><time>'+myshiftCompanyEscape(time)+'</time></div><div class="company-audit-meta">Módosító: '+myshiftCompanyEscape(item.actor_user_id||"Rendszer")+' · Rekord: '+myshiftCompanyEscape(item.record_id||"—")+'</div><details><summary>Régi és új adatok megtekintése</summary><div class="company-audit-json"><div><strong>ELŐZŐ ÁLLAPOT</strong><pre>'+myshiftCompanyEscape(before)+'</pre></div><div><strong>ÚJ ÁLLAPOT</strong><pre>'+myshiftCompanyEscape(after)+'</pre></div></div></details></article>';
 }).join("");
}


async function myshiftCompanyLoadWorkGroups(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,orgId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,orgId,userId,authRevision);
 const target=$("companyWorkGroupsList");
 if(!target||!orgId||!myshiftSupabase)return;
 if(!myshiftCompanyCanViewWorkGroups()){target.textContent="A munkacsoportok megtekintéséhez nincs jogosultságod.";return;}
 const canManage=myshiftCompanyCanManageWorkGroups();
 const createForm=$("companyWorkGroupsPanel")?.querySelector(".company-invite-form");
 if(createForm)createForm.hidden=!canManage;
 target.textContent="Munkacsoportok betöltése…";
 const {data,error}=await myshiftSupabase.rpc("myshift_company_work_groups_overview",{p_organization_id:orgId});
 if(!isCurrent())return;
 if(error){target.textContent="Betöltési hiba: "+(error.message||"Ismeretlen hiba");return;}
 const groups=Array.isArray(data?.groups)?data.groups:[],members=Array.isArray(data?.members)?data.members:[];
 target.replaceChildren();
 if(!groups.length){
  const empty=document.createElement("div");empty.className="company-audit-empty";empty.textContent=canManage?"Még nincs munkacsoport. Hozd létre az elsőt fent.":"Ehhez a vállalkozáshoz még nincs munkacsoport.";target.appendChild(empty);
 }
 groups.forEach(group=>{
  const card=document.createElement("article");card.className="company-member-item";card.style.display="block";card.style.marginBottom="12px";
  const head=document.createElement("div");head.className="company-work-group-row";
  const info=document.createElement("div");
  const name=document.createElement("strong");name.textContent=String(group.name||"Névtelen munkacsoport");info.appendChild(name);
  const groupMembers=Array.isArray(group.members)?group.members:[];
  const leader=groupMembers.find(member=>member.role==="group_leader");
  const detail=document.createElement("small");detail.className="company-work-group-meta";
  detail.textContent=groupMembers.length+" tag · "+(leader?"Csoportvezető: "+(leader.name||leader.email||"Munkatárs"):"Nincs kijelölt csoportvezető");
  info.appendChild(detail);
  head.appendChild(info);
  if(canManage){
   const actions=document.createElement("div");actions.className="company-work-group-actions";
   const rename=document.createElement("button");rename.type="button";rename.className="secondary";rename.textContent="Átnevezés";
   rename.addEventListener("click",()=>myshiftCompanyRenameWorkGroup(group.id,String(group.name||"")));
   const remove=document.createElement("button");remove.type="button";remove.className="secondary";remove.textContent="Törlés";
   remove.addEventListener("click",()=>myshiftCompanyDeleteWorkGroup(group.id,String(group.name||"")));
   actions.append(rename,remove);head.appendChild(actions);
  }
  card.appendChild(head);target.appendChild(card);
 });
 if(canManage){
  const assignment=document.createElement("div");assignment.className="company-work-group-assignment";
  const heading=document.createElement("h4");heading.textContent="Dolgozók csoporthoz rendelése";
  const description=document.createElement("p");description.className="muted";description.textContent="Minden aktív cégtag egyszerre egy csoportot választhat.";
  assignment.append(heading,description);
  if(!members.length){const empty=document.createElement("div");empty.className="company-audit-empty";empty.textContent="Nincs aktív céges munkatárs.";assignment.appendChild(empty);}
  members.forEach(member=>{
   const row=document.createElement("article");row.className="company-member-item";
   const identity=document.createElement("div");identity.className="company-member-identity";
   const label=document.createElement("strong");label.textContent=(member.name||member.email||"Munkatárs")+(member.role==="group_leader"?" · Csoportvezető":"");
   const email=document.createElement("small");email.textContent=member.email||"";identity.append(label,email);
   const controls=document.createElement("div");controls.className="company-member-controls";
   const select=document.createElement("select");select.setAttribute("aria-label",label.textContent+" munkacsoportja");
   const none=document.createElement("option");none.value="";none.textContent="Nincs csoport";select.appendChild(none);
   groups.forEach(group=>{const option=document.createElement("option");option.value=String(group.id);option.textContent=String(group.name||"Névtelen munkacsoport");select.appendChild(option);});
   select.value=member.work_group_id||"";
   select.addEventListener("change",()=>myshiftCompanyAssignWorkGroup(member.user_id,select.value));
   controls.appendChild(select);row.append(identity,controls);assignment.appendChild(row);
  });
  target.appendChild(assignment);
 }
 const status=$("companyWorkGroupStatus");if(status)status.textContent=groups.length+" munkacsoport · "+members.length+" aktív munkatárs.";
}
function myshiftCompanyCanManageWorkGroups(){
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId&&x.status==="active");
 const role=membership?.role;
 return !!membership&&(role==="company_owner"||membership.permissions?.company_owner===true||["admin","company_admin"].includes(role));
}
function myshiftCompanyCanViewWorkGroups(){
 return myshiftIsPlatformAdmin||myshiftCompanyCanManageWorkGroups();
}
async function myshiftCompanyCreateWorkGroup(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const input=$("companyWorkGroupName"),status=$("companyWorkGroupStatus"),button=$("companyWorkGroupCreateButton"),name=input?.value.trim();
 if(!name||name.length<2){if(status)status.textContent="A csoport neve legalább 2 karakter legyen.";return;}
 if(!myshiftCompanyCanManageWorkGroups()){if(status)status.textContent="Nincs jogosultságod munkacsoport létrehozásához.";return;}
 if(button)button.disabled=true;
 try{const {error}=await myshiftSupabase.rpc("myshift_create_work_group",{p_organization_id:myshiftCompanyOrganizationId,p_name:name});if(!isCurrent())return;if(error)throw error;if(input)input.value="";if(status)status.textContent="A munkacsoport létrejött.";await myshiftCompanyLoadWorkGroups();if(!isCurrent())return;}
 catch(error){if(!isCurrent())return;if(status)status.textContent="Nem sikerült létrehozni: "+(error.message||"Ismeretlen hiba");}
 finally{if(isCurrent()&&button)button.disabled=false;}
}
async function myshiftCompanyAssignWorkGroup(userId,groupId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const status=$("companyWorkGroupStatus");
 try{const {error}=await myshiftSupabase.rpc("myshift_assign_member_to_work_group",{p_organization_id:myshiftCompanyOrganizationId,p_user_id:userId,p_work_group_id:groupId||null});if(!isCurrent())return;if(error)throw error;if(status)status.textContent="A dolgozó munkacsoport-hozzárendelése mentve.";await myshiftCompanyLoadWorkGroups();if(!isCurrent())return;}
 catch(error){if(!isCurrent())return;if(status)status.textContent="A hozzárendelés nem sikerült: "+(error.message||"Ismeretlen hiba");await myshiftCompanyLoadWorkGroups();if(!isCurrent())return;}
}
async function myshiftCompanyRenameWorkGroup(groupId,currentName){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const next=prompt("A munkacsoport új neve:",currentName);if(next===null)return;const status=$("companyWorkGroupStatus");
 try{const {error}=await myshiftSupabase.rpc("myshift_rename_work_group",{p_organization_id:myshiftCompanyOrganizationId,p_work_group_id:groupId,p_name:next.trim()});if(!isCurrent())return;if(error)throw error;if(status)status.textContent="A munkacsoport neve módosult.";await myshiftCompanyLoadWorkGroups();if(!isCurrent())return;}
 catch(error){if(!isCurrent())return;if(status)status.textContent="Az átnevezés nem sikerült: "+(error.message||"Ismeretlen hiba");}
}
async function myshiftCompanyDeleteWorkGroup(groupId,name){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!confirm('Biztosan törlöd a(z) "'+name+'" munkacsoportot? A dolgozók céges tagsága megmarad.'))return;const status=$("companyWorkGroupStatus");
 try{const {error}=await myshiftSupabase.rpc("myshift_delete_work_group",{p_organization_id:myshiftCompanyOrganizationId,p_work_group_id:groupId});if(!isCurrent())return;if(error)throw error;if(status)status.textContent="A munkacsoport törölve.";await myshiftCompanyLoadWorkGroups();if(!isCurrent())return;}
 catch(error){if(!isCurrent())return;if(status)status.textContent="A törlés nem sikerült: "+(error.message||"Ismeretlen hiba");}
}
let myshiftCompanyProjects=[];
let myshiftCompanyProjectAssignments=[];
let myshiftCompanyProjectMembers=[];
function myshiftCompanyProjectMembership(){
 return myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId&&x.status==="active");
}
function myshiftCompanyProjectIsAdmin(){
 const m=myshiftCompanyProjectMembership();
 return !!m&&(["admin","company_admin","company_owner"].includes(m.role)||m.permissions?.company_owner===true);
}
function myshiftCompanyProjectIsOwner(){
 const m=myshiftCompanyProjectMembership();
 return !!m&&(m.role==="company_owner"||m.permissions?.company_owner===true);
}
async function myshiftCompanyLoadProjects(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,orgId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,orgId,userId,authRevision);
 const target=$("companyProjectsList");
 if(!target||!orgId||!myshiftSupabase||!myshiftCloudUser)return;
 const isAdmin=myshiftCompanyProjectIsAdmin();
 const createPanel=$("companyProjectCreatePanel");
 if(createPanel)createPanel.classList.toggle("hidden",!isAdmin);
 if($("companyProjectsScope"))$("companyProjectsScope").textContent=isAdmin?"Teljes céges projektlista · projektadminisztráció":myshiftCompanyProjectIsOwner()?"Céges projektek · olvasási jogosultság":"A hozzárendelt céges projektek";
 target.innerHTML='<div class="company-audit-empty">Céges projektek betöltése…</div>';
 try{
  const {data:projects,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_projects")
   .select("id,organization_id,name,description,address,latitude,longitude,status,default_hours,bonus_percent,created_by,created_at,updated_at")
   .eq("organization_id",orgId).order("created_at",{ascending:false}).order("id",{ascending:true}));
  if(!isCurrent())return;
  if(error)throw error;
  myshiftCompanyProjects=projects||[];
  const {data:assignments,error:assignmentError}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_project_members")
   .select("id,project_id,user_id,project_role").eq("organization_id",orgId).order("id",{ascending:true}));
  if(!isCurrent())return;
  if(assignmentError)throw assignmentError;
  myshiftCompanyProjectAssignments=assignments||[];
  myshiftCompanyProjectMembers=[];
  if(isAdmin){
   const {data:overview,error:overviewError}=await myshiftSupabase.rpc("myshift_company_members_overview",{p_organization_id:orgId});
   if(!isCurrent())return;
   if(!overviewError)myshiftCompanyProjectMembers=overview?.members||[];
  }else if(myshiftCompanyProjectAssignments.some(a=>a.user_id===myshiftCloudUser.id&&a.project_role==="manager")){
   const {data:options,error:optionsError}=await myshiftSupabase.rpc("myshift_company_project_member_options",{p_organization_id:orgId});
   if(!isCurrent())return;
   if(optionsError)throw optionsError;
   myshiftCompanyProjectMembers=options?.members||[];
  }
  await myshiftCompanyProjectLoadWorkEntries();
  if(!isCurrent())return;
  myshiftCompanyRenderProjects();
  myshiftCompanyRenderProjectMap();
 }catch(error){
  if(!isCurrent())return;
  target.innerHTML='<div class="company-audit-empty">A céges projektek betöltése nem sikerült: '+myshiftCompanyEscape(error?.message||"Ismeretlen hiba")+'</div>';
 }
}
let myshiftCompanyProjectMap=null;
let myshiftCompanyProjectMapMarkers=[];
async function myshiftCompanyProjectGeocodeAddress(address){
 const query=String(address||"").trim();if(!query)return null;
 try{
  const response=await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q="+encodeURIComponent(query),{headers:{Accept:"application/json"}});
  if(!response.ok)return null;
  const results=await response.json(),hit=results?.[0];if(!hit)return null;
  const lat=Number(hit.lat),lng=Number(hit.lon);
  return Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=-90&&lat<=90&&lng>=-180&&lng<=180?{lat,lng}:null;
 }catch(error){return null;}
}
function myshiftCompanyProjectMapFocus(projectId){
 const project=myshiftCompanyProjects.find(x=>x.id===projectId);
 if(!project||project.latitude==null||project.longitude==null||!myshiftCompanyProjectMap)return;
 myshiftCompanyProjectMap.setView([Number(project.latitude),Number(project.longitude)],15,{animate:false});
 const marker=myshiftCompanyProjectMapMarkers.find(x=>x.projectId===projectId);
 if(marker)marker.layer.openPopup();
}
function myshiftCompanyRenderProjectMap(){
 const host=$("companyProjectMap");if(!host||!host.offsetWidth)return;
 if(!window.L){const list=$("companyProjectMapList");if(list)list.innerHTML='<div class="company-audit-empty">A térképmotor nem töltődött be. Frissítsd az oldalt.</div>';return;}
 if(!myshiftCompanyProjectMap){
  myshiftCompanyProjectMap=L.map(host,{scrollWheelZoom:false}).setView([47.1625,19.5033],7);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png?myshift=20261206",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(myshiftCompanyProjectMap);
 }
 const yearSelect=$("companyProjectMapYear"),monthSelect=$("companyProjectMapMonth"),statusSelect=$("companyProjectMapStatus"),now=new Date();
 const years=[...new Set([now.getFullYear(),...myshiftCompanyProjectMapWorkEntries.map(e=>Number(String(e.work_date||"").slice(0,4))).filter(y=>y>=2000&&y<=2100)])].sort((a,b)=>b-a);
 if(yearSelect){const prev=yearSelect.value;yearSelect.innerHTML=years.map(y=>'<option value="'+y+'">'+y+'</option>').join("");yearSelect.value=years.includes(Number(prev))?prev:String(now.getFullYear());yearSelect.style.display=myshiftCompanyProjectMapPeriod==="all"?"none":"block";}
 if(monthSelect){if(!monthSelect.options.length)monthSelect.innerHTML=Array.from({length:12},(_,i)=>'<option value="'+String(i+1).padStart(2,"0")+'">'+new Date(2020,i,1).toLocaleDateString("hu-HU",{month:"long"})+'</option>').join("");if(!monthSelect.value)monthSelect.value=String(now.getMonth()+1).padStart(2,"0");monthSelect.style.display=myshiftCompanyProjectMapPeriod==="month"?"block":"none";}
 const year=yearSelect?.value||String(now.getFullYear()),month=monthSelect?.value||String(now.getMonth()+1).padStart(2,"0"),status=statusSelect?.value||"all",query=($("companyProjectMapSearch")?.value||"").trim().toLocaleLowerCase("hu-HU");
 const periodLabel=myshiftCompanyProjectMapPeriod==="all"?"Összes időszak":myshiftCompanyProjectMapPeriod==="year"?year+" · teljes év":new Date(Number(year),Number(month)-1,1).toLocaleDateString("hu-HU",{month:"long",year:"numeric"});
 const filtered=myshiftCompanyProjects.filter(p=>{
  const text=(p.name+" "+(p.address||"")+" "+(p.description||"")).toLocaleLowerCase("hu-HU");
  return (!query||text.includes(query))&&(status==="all"||p.status===status);
 });
 const rows=filtered.map(p=>{
  const entries=myshiftCompanyProjectMapWorkEntries.filter(e=>e.project_id===p.id&&e.category==="work"&&(myshiftCompanyProjectMapPeriod==="all"||(myshiftCompanyProjectMapPeriod==="year"&&String(e.work_date).slice(0,4)===year)||(myshiftCompanyProjectMapPeriod==="month"&&String(e.work_date).slice(0,7)===year+"-"+month)));
  const hours=entries.reduce((sum,e)=>sum+myshiftCompanyEntryMinutes(e),0)/60;
  const has=p.latitude!=null&&p.longitude!=null&&Number.isFinite(Number(p.latitude))&&Number.isFinite(Number(p.longitude));
  return {p,entries,hours,has,days:new Set(entries.map(e=>e.work_date)).size};
 });
 myshiftCompanyProjectMapMarkers.forEach(x=>x.layer.remove());myshiftCompanyProjectMapMarkers=[];
 const located=rows.filter(x=>x.has);
 const count=$("companyProjectMapCount");if(count)count.textContent=located.length+" / "+rows.length+" helyszín";
 const summary=$("companyProjectMapSearchStatus");if(summary)summary.textContent=periodLabel+" · "+rows.length+" projekt · "+located.length+" térképi helyszín";
 const list=$("companyProjectMapList");
 if(list)list.innerHTML=rows.length?rows.map(({p,entries,hours,has,days})=>'<button type="button" class="project-map-list-item" onclick="myshiftCompanyProjectMapFocus(\''+myshiftCompanyEscape(p.id)+'\')"><span class="project-map-list-pin">⌖</span><span class="project-map-list-copy"><strong>'+myshiftCompanyEscape(p.name||"Névtelen projekt")+'</strong><small>'+(has?"Helyszín kijelölve":"Nincs helyszín megadva")+' · '+days+' munkanap</small></span><b>'+hours.toLocaleString("hu-HU",{maximumFractionDigits:2})+' óra</b></button>').join(""):'<div class="company-audit-empty">Nincs a szűrésnek megfelelő céges projekt.</div>';
 located.forEach(({p,entries,hours,days})=>{
  const pin=L.divIcon({className:"ms-project-pin-wrap",html:'<span class="ms-project-pin"></span>',iconSize:[26,34],iconAnchor:[13,30],popupAnchor:[0,-28]});
  const marker=L.marker([Number(p.latitude),Number(p.longitude)],{icon:pin}).addTo(myshiftCompanyProjectMap);
  const popup='<strong>'+myshiftCompanyEscape(p.name||"Névtelen projekt")+'</strong>'+(p.address?'<br>'+myshiftCompanyEscape(p.address):"")+'<br><small>'+hours.toLocaleString("hu-HU",{maximumFractionDigits:2})+' óra · '+days+' munkanap</small><br><button type="button" onclick="myshiftCompanyProjectMapFocus(\''+myshiftCompanyEscape(p.id)+'\')">Projekt adatlap</button>';
  marker.bindPopup(popup,{className:"ms-project-popup"});myshiftCompanyProjectMapMarkers.push({projectId:p.id,layer:marker});
 });
 if(located.length){const bounds=L.latLngBounds(located.map(x=>[Number(x.p.latitude),Number(x.p.longitude)]));myshiftCompanyProjectMap.fitBounds(bounds,{padding:[28,28],maxZoom:13});}
 else myshiftCompanyProjectMap.setView([47.1625,19.5033],7);
 setTimeout(()=>myshiftCompanyProjectMap?.invalidateSize(),100);
}
function myshiftCompanyRenderProjects(){
 const target=$("companyProjectsList");if(!target)return;
 if(!myshiftCompanyProjects.length){target.innerHTML='<div class="project-center-empty"><strong>Még nincs céges projekt</strong>Hozz létre egy projektet a bal oldali panelen.</div>';return;}
 const isAdmin=myshiftCompanyProjectIsAdmin(),myId=myshiftCloudUser?.id;
 const query=($("companyProjectsSearch")?.value||"").trim().toLocaleLowerCase("hu-HU"),statusFilter=$("companyProjectsStatus")?.value||"all";
 const visibleProjects=myshiftCompanyProjects.filter(p=>(statusFilter==="all"||p.status===statusFilter)&&(!query||(p.name+" "+(p.address||"")+" "+(p.description||"")).toLocaleLowerCase("hu-HU").includes(query)));
 if($("companyProjectCount"))$("companyProjectCount").textContent=visibleProjects.length+" projekt";
 if(!visibleProjects.length){target.innerHTML='<div class="project-center-empty"><strong>Nincs találat</strong>Próbálj másik projektnevet.</div>';return;}
 target.innerHTML='<div class="project-center-grid">'+visibleProjects.map(project=>{
  const assignments=myshiftCompanyProjectAssignments.filter(x=>x.project_id===project.id);
  const isManager=assignments.some(x=>x.user_id===myId&&x.project_role==="manager");
  const entries=myshiftCompanyProjectMapWorkEntries.filter(e=>e.project_id===project.id&&e.category==="work");
  const hours=entries.reduce((sum,e)=>sum+myshiftCompanyEntryMinutes(e),0)/60,days=new Set(entries.map(e=>e.work_date)).size;
  const bonus=Number(project.bonus_percent)||0,base=Number(project.default_hours)||8;
  const isWorkshop=String(project.name||"").trim().toLocaleLowerCase("hu-HU")==="műhely",closed=project.status!=="active";
  const canDelete=isAdmin&&!isWorkshop,canAssign=isAdmin||isManager;
  const statusLabel=project.status==="active"?"AKTÍV":project.status==="completed"?"LEZÁRVA":project.status==="archived"?"ARCHIVÁLVA":"ÁLLAPOT NÉLKÜL";
  const statusAction=isAdmin&&!isWorkshop?'<button type="button" class="secondary" onclick="myshiftCompanyProjectSetStatus(this.dataset.project,this.dataset.next)" data-project="'+myshiftCompanyEscape(project.id)+'" data-next="'+(closed?"active":"completed")+'">'+(closed?"Projekt újranyitása":"Projekt lezárása")+'</button>':"";
  const memberRows=assignments.map(a=>{const known=myshiftCompanyProjectMembers.find(m=>m.user_id===a.user_id),name=a.user_id===myId?(known?.name||myshiftCloudUser?.email||"Saját fiók"):(known?.name||known?.email||"Csapattag"),canRemove=isAdmin||(isManager&&a.project_role==="worker");return '<div class="company-project-member"><span>'+myshiftCompanyEscape(name)+' <small>· '+(a.project_role==="manager"?"Projektfelelős":"Dolgozó")+'</small></span>'+(canRemove?'<button type="button" class="secondary" onclick="myshiftCompanyProjectRemoveMember(\''+myshiftCompanyEscape(a.id)+'\')">Eltávolítás</button>':"")+'</div>';}).join("");
  const memberSelect=canAssign?'<div class="company-project-member-actions"><select id="companyProjectMember_'+project.id+'" aria-label="Munkatárs kiválasztása"><option value="">Munkatárs kiválasztása</option>'+myshiftCompanyProjectMembers.filter(m=>m.user_id&&m.status==="active"&&!assignments.some(a=>a.user_id===m.user_id)).map(m=>'<option value="'+myshiftCompanyEscape(m.user_id)+'">'+myshiftCompanyEscape(m.name||m.email||"Munkatárs")+'</option>').join("")+'</select>'+(isAdmin?'<select id="companyProjectRole_'+project.id+'" aria-label="Projektbeli szerepkör"><option value="worker">Dolgozó</option><option value="manager">Projektfelelős</option></select>':"")+'<button type="button" class="secondary" onclick="myshiftCompanyProjectAddMember(\''+myshiftCompanyEscape(project.id)+'\')">Hozzárendelés</button></div>':"";
  const adminEditor=isAdmin?'<details class="company-project-admin-editor"><summary>Projektadatok és adminisztráció</summary><div class="company-project-edit-grid"><label>Projekt neve<input id="companyProjectName_'+project.id+'" maxlength="120" value="'+myshiftCompanyEscape(project.name||"")+'"></label><label>Projekt címe / helyszíne<input id="companyProjectAddress_'+project.id+'" maxlength="300" value="'+myshiftCompanyEscape(project.address||"")+'" placeholder="Utca, házszám, település"></label><button type="button" class="secondary" onclick="myshiftCompanyProjectOpenLocation(\''+myshiftCompanyEscape(project.id)+'\')">Helyszín kijelölése térképen</button><label class="wide">Leírás<textarea id="companyProjectDescription_'+project.id+'" maxlength="2000" rows="2">'+myshiftCompanyEscape(project.description||"")+'</textarea></label><label>Alapértelmezett napi munkaóra<input id="companyProjectHours_'+project.id+'" type="number" min="0.25" max="24" step="0.25" value="'+base+'"></label><label>Projektbónusz (%)<input id="companyProjectBonus_'+project.id+'" type="number" min="0" max="1000" step="0.5" value="'+bonus+'"></label></div><div class="company-project-actions"><button type="button" onclick="myshiftCompanyProjectSave(\''+myshiftCompanyEscape(project.id)+'\')">Módosítások mentése</button>'+(canDelete?'<button type="button" class="secondary" onclick="myshiftCompanyProjectDelete(\''+myshiftCompanyEscape(project.id)+'\')">Projekt törlése</button>':"")+'</div></details>':"";
  return '<article class="project-card"><div class="project-card-top"><div><div class="project-card-name">'+myshiftCompanyEscape(project.name||"Névtelen projekt")+'</div><div class="project-card-sub">PROJEKT · ALAPNAP '+base.toLocaleString("hu-HU")+' ÓRA · BÓNUSZ '+bonus+'%</div></div><span class="insight-symbol">▱</span></div><div class="project-card-hours">'+hours.toLocaleString("hu-HU",{minimumFractionDigits:2,maximumFractionDigits:2})+' <small>ledolgozott óra</small></div><div class="project-card-metrics"><div><span>Munkanap</span><strong>'+days+'</strong></div><div><span>Túlóra</span><strong>—</strong></div><div><span>Átlag / nap</span><strong>'+(days?(hours/days).toLocaleString("hu-HU",{maximumFractionDigits:2}):"0")+' óra</strong></div></div><div class="project-card-sub" style="margin-top:13px">'+statusLabel+' · '+assignments.length+' hozzárendelés</div><div class="project-card-actions"><button class="secondary" type="button" onclick="myshiftCompanyProjectOpenLocation(\''+myshiftCompanyEscape(project.id)+'\')">Helyszín módosítása</button><button class="secondary" type="button" onclick="myshiftCompanyProjectOpenDetail(\''+myshiftCompanyEscape(project.id)+'\')">Projekt adatlap</button><button class="secondary" type="button" onclick="myshiftCompanyJobFileOpenProject(\''+myshiftCompanyEscape(project.id)+'\')">JOB FILE</button>'+(canDelete?'<button class="danger" type="button" onclick="myshiftCompanyProjectDelete(\''+myshiftCompanyEscape(project.id)+'\')">Projekt törlése</button>':"")+'</div><details class="company-project-team"><summary>Projektcsapat ('+assignments.length+')</summary><div class="company-project-member-list">'+(memberRows||'<div class="company-audit-empty">Nincs megjeleníthető hozzárendelés.</div>')+'</div>'+statusAction+memberSelect+'</details>'+adminEditor+'</article>';
 }).join("")+'</div>';
}
async function myshiftCompanyProjectCreate(event){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 event?.preventDefault();
 if(!myshiftCompanyProjectIsAdmin()){alert("Projekt létrehozásához Cégvezetői vagy Céges rendszergazdai jogosultság szükséges.");return;}
 const name=$("companyProjectNewName")?.value.trim()||"",description=$("companyProjectNewDescription")?.value.trim()||"",address=$("companyProjectNewAddress")?.value.trim()||"",selectedLat=$("companyProjectNewLatitude")?.value,selectedLng=$("companyProjectNewLongitude")?.value,defaultHours=Number($("companyProjectNewHours")?.value||8),bonusPercent=Number($("companyProjectNewBonus")?.value||0),status=$("companyProjectCreateStatus"),button=$("companyProjectCreateButton");
 if(!name){if(status)status.textContent="A projekt neve kötelező.";return;}
 if(!Number.isFinite(defaultHours)||defaultHours<=0||defaultHours>24||!Number.isFinite(bonusPercent)||bonusPercent<0||bonusPercent>1000){if(status)status.textContent="Az alapóra 0–24 közötti pozitív érték, a bónusz 0–1000% lehet.";return;}
 if(button){button.disabled=true;button.textContent="Létrehozás…";}
 try{
  const geo=selectedLat!==""&&selectedLng!==""?{lat:Number(selectedLat),lng:Number(selectedLng)}:(address?await myshiftCompanyProjectGeocodeAddress(address):null);
  if(!isCurrent())return;
  const {error}=await myshiftSupabase.from("organization_projects").insert({organization_id:organizationId,name,description,address:address||null,latitude:geo?.lat??null,longitude:geo?.lng??null,default_hours:defaultHours,bonus_percent:bonusPercent,created_by:myshiftCloudUser.id});
  if(!isCurrent())return;
  if(error)throw error;
  if($("companyProjectCreateForm"))$("companyProjectCreateForm").reset();
  if(status)status.textContent=address&&!geo?"A projekt létrejött, de a címet nem sikerült térképi koordinátára váltani. A címet később módosíthatod.":"A céges projekt létrejött.";
  await myshiftCompanyLoadProjects();if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;if(status)status.textContent="A projekt létrehozása nem sikerült: "+(error?.message||"Ismeretlen hiba");}
 finally{if(isCurrent()&&button){button.disabled=false;button.textContent="Projekt létrehozása";}}
}
async function myshiftCompanyProjectSave(projectId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const project=myshiftCompanyProjects.find(x=>x.id===projectId),name=$("companyProjectName_"+projectId)?.value.trim()||"",description=$("companyProjectDescription_"+projectId)?.value.trim()||"",address=$("companyProjectAddress_"+projectId)?.value.trim()||"",defaultHours=Number($("companyProjectHours_"+projectId)?.value||8),bonusPercent=Number($("companyProjectBonus_"+projectId)?.value||0);
 if(!project)return;
 if(String(project.name||"").trim().toLocaleLowerCase("hu-HU")==="műhely"&&name!=="Műhely"){alert("A Műhely alapprojekt neve nem módosítható.");return;}
 const assignments=myshiftCompanyProjectAssignments.filter(x=>x.project_id===projectId),isManager=assignments.some(x=>x.user_id===myshiftCloudUser?.id&&x.project_role==="manager");
 if(!myshiftCompanyProjectIsAdmin()){alert("A projekt adatainak módosításához Cégvezetői vagy Céges rendszergazdai jogosultság szükséges.");return;}
 if(!name){alert("A projekt neve kötelező.");return;}
 if(!Number.isFinite(defaultHours)||defaultHours<=0||defaultHours>24||!Number.isFinite(bonusPercent)||bonusPercent<0||bonusPercent>1000){alert("Az alapóra 0–24 közötti pozitív érték, a bónusz 0–1000% lehet.");return;}
 try{
  const addressChanged=address!==(project.address||"");
  const geo=address&&addressChanged?await myshiftCompanyProjectGeocodeAddress(address):null;
  if(!isCurrent())return;
  const latitude=addressChanged?(geo?.lat??null):(project.latitude??null);
  const longitude=addressChanged?(geo?.lng??null):(project.longitude??null);
  const {error}=await myshiftSupabase.from("organization_projects").update({name,description,address:address||null,latitude,longitude,default_hours:defaultHours,bonus_percent:bonusPercent,updated_at:new Date().toISOString()}).eq("id",projectId).eq("organization_id",organizationId);
  if(!isCurrent())return;
  if(error)throw error;
  await myshiftCompanyLoadProjects();if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;alert("A projekt módosítása nem sikerült: "+(error?.message||"Ismeretlen hiba"));}
}
async function myshiftCompanyProjectSetStatus(projectId,nextStatus){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!myshiftCompanyProjectIsAdmin()){alert("Projekt lezárásához vagy újranyitásához Cégvezetői vagy Céges rendszergazdai jogosultság szükséges.");return;}
 if(!["active","completed"].includes(nextStatus)){alert("Érvénytelen projektállapot.");return;}
 const project=myshiftCompanyProjects.find(x=>x.id===projectId);if(!project)return;
 if(String(project.name||"").trim().toLocaleLowerCase("hu-HU")==="műhely"){alert("A Műhely minden dolgozó alapprojektje, ezért nem zárható le.");return;}
 const closing=nextStatus==="completed";
 if(!confirm(closing?'Lezárod a(z) "'+(project.name||"projekt")+'" projektet? A dolgozók ezután nem választhatják új munkanaphoz. A korábbi bejegyzések megmaradnak.':'Újranyitod a(z) "'+(project.name||"projekt")+'" projektet?'))return;
 try{
  const {error}=await myshiftSupabase.from("organization_projects").update({status:nextStatus,updated_at:new Date().toISOString()}).eq("id",projectId).eq("organization_id",organizationId);
  if(!isCurrent())return;
  if(error)throw error;await myshiftCompanyLoadProjects();if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;alert("A projektállapot módosítása nem sikerült: "+(error?.message||"Ismeretlen hiba"));}
}
async function myshiftCompanyProjectDelete(projectId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!myshiftCompanyProjectIsAdmin()){alert("Projekt törléséhez Cégvezetői vagy Céges rendszergazdai jogosultság szükséges.");return;}
 const project=myshiftCompanyProjects.find(x=>x.id===projectId);
 if(project&&String(project.name||"").trim().toLocaleLowerCase("hu-HU")==="műhely"){alert("A Műhely alapprojekt nem törölhető.");return;}
 if(!project||!confirm('Biztosan törlöd a(z) "'+(project.name||"projekt")+'" projektet?'))return;
 try{
  const {error}=await myshiftSupabase.from("organization_projects").delete().eq("id",projectId).eq("organization_id",organizationId);
  if(!isCurrent())return;
  if(error)throw error;
  await myshiftCompanyLoadProjects();if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;alert("A projekt törlése nem sikerült: "+(error?.message||"Ismeretlen hiba"));}
}
async function myshiftCompanyProjectAddMember(projectId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const assignments=myshiftCompanyProjectAssignments.filter(x=>x.project_id===projectId),isManager=!!myshiftCompanyProjectMembership()&&assignments.some(x=>x.user_id===myshiftCloudUser?.id&&x.project_role==="manager"),isAdmin=myshiftCompanyProjectIsAdmin();
 if(!isAdmin&&!isManager){alert("Dolgozó hozzárendeléséhez a saját projekted projektfelelősi jogosultsága szükséges.");return;}
 const userId=$("companyProjectMember_"+projectId)?.value,role=isAdmin?($("companyProjectRole_"+projectId)?.value||"worker"):"worker";
 if(!userId){alert("Válassz munkatársat.");return;}
 try{
  const {error}=await myshiftSupabase.from("organization_project_members").insert({organization_id:organizationId,project_id:projectId,user_id:userId,project_role:role});
  if(!isCurrent())return;
  if(error)throw error;
  await myshiftCompanyLoadProjects();if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;alert("A hozzárendelés nem sikerült: "+(error?.message||"Ismeretlen hiba"));}
}
async function myshiftCompanyProjectRemoveMember(assignmentId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const assignment=myshiftCompanyProjectAssignments.find(x=>x.id===assignmentId);
 if(!assignment)return;
 const assignments=myshiftCompanyProjectAssignments.filter(x=>x.project_id===assignment.project_id),isManager=!!myshiftCompanyProjectMembership()&&assignments.some(x=>x.user_id===myshiftCloudUser?.id&&x.project_role==="manager");
 if(!myshiftCompanyProjectIsAdmin()&&!(isManager&&assignment.project_role==="worker")){alert("Ehhez a hozzárendeléshez nincs törlési jogosultságod.");return;}
 if(!confirm("Biztosan eltávolítod a munkatársat a projektből?"))return;
 try{
  const {error}=await myshiftSupabase.from("organization_project_members").delete().eq("id",assignmentId).eq("organization_id",organizationId);
  if(!isCurrent())return;
  if(error)throw error;
  await myshiftCompanyLoadProjects();if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;alert("A hozzárendelés törlése nem sikerült: "+(error?.message||"Ismeretlen hiba"));}
}
let myshiftCompanyTimelineMembers=[];
function myshiftCompanyTimelineMove(delta){const input=$("companyTimelineDate"),d=new Date((input?.value||myshiftCompanyDateKey(new Date()))+"T12:00:00");d.setDate(d.getDate()+delta);if(input)input.value=myshiftCompanyDateKey(d);void myshiftCompanyRenderTimeline();}
async function myshiftCompanyLoadTimeline(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);
 const input=$("companyTimelineDate"),target=$("companyTimelineContent"),select=$("companyTimelineMemberSelect");
 if(!input||!target||!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 if(!input.value)input.value=myshiftCompanyDateKey(new Date());
 target.innerHTML='<div class="company-audit-empty">Céges idővonal betöltése…</div>';
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId&&x.status==="active"),role=membership?.role||"worker";
 const self={user_id:myshiftCloudUser.id,name:myshiftCloudUser.user_metadata?.full_name||myshiftCloudUser.email||"Saját nap"};
 let members=[self];
 try{
  const {data,error}=await myshiftSupabase.rpc("myshift_company_work_scope_members",{p_organization_id:organizationId});
  if(!isCurrent())return;
  if(error)throw error;
  const rows=Array.isArray(data?.members)?data.members:[];
  if(rows.length)members=rows.map(x=>({...x,name:x.name||x.email||"Munkatárs"}));
 }catch(error){if(!isCurrent())return;console.warn("MYSHIFT: idővonal munkatársi köre nem tölthető be:",error?.message||error);}
 if(!isCurrent())return;
 if(!members.some(x=>x.user_id===myshiftCloudUser.id))members.unshift(self);
 myshiftCompanyTimelineMembers=members;
 if(select){
  select.innerHTML=members.map(x=>'<option value="'+myshiftCompanyEscape(x.user_id)+'">'+myshiftCompanyEscape(x.name||"Munkatárs")+(x.status&&x.status!=="active"?" · korábbi munkatárs":"")+(x.user_id===myshiftCloudUser.id?" · Saját nap":"")+'</option>').join("");
  select.classList.toggle("hidden",members.length<2);
  if(!members.some(x=>x.user_id===select.value))select.value=myshiftCloudUser.id;
 }
 const wide=["admin","company_admin","company_owner","office_admin"].includes(role)||membership?.permissions?.company_owner===true;
 const scope=$("companyTimelineScope");
 if(scope)scope.textContent=wide?"Teljes céges áttekintés":role==="group_leader"?"Saját munkacsoport":myshiftCompanyProjectManagerAccess?"Saját projektek":"Saját céges nap";
 await myshiftCompanyRenderTimeline();
 if(!isCurrent())return;
}
async function myshiftCompanyRenderTimeline(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const input=$("companyTimelineDate"),target=$("companyTimelineContent"),summary=$("companyTimelineSummary"),select=$("companyTimelineMemberSelect");if(!input||!target||!summary||!organizationId||!sessionUserId)return;
 const date=input.value||myshiftCompanyDateKey(new Date()),userId=select?.value||sessionUserId,members=[...myshiftCompanyTimelineMembers];input.value=date;
 if(!members.some(x=>x.user_id===userId)){if(!isCurrent())return;target.innerHTML='<div class="company-audit-empty">Ehhez a munkatárshoz nincs megtekintési jogosultság.</div>';summary.innerHTML="";return;}
 target.innerHTML='<div class="company-audit-empty">Napi adatok betöltése…</div>';
 const {data,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries").select("id,user_id,created_by,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status").eq("organization_id",organizationId).eq("user_id",userId).eq("work_date",date).order("created_at",{ascending:true}).order("id",{ascending:true}));
 if(!isCurrent())return;
 if(error){target.innerHTML='<div class="company-audit-empty">A napi adatok betöltése nem sikerült: '+myshiftCompanyEscape(error.message)+'</div>';summary.innerHTML="";return;}
 const rows=data||[],member=members.find(x=>x.user_id===userId),label=new Date(date+"T12:00:00").toLocaleDateString("hu-HU",{weekday:"long",year:"numeric",month:"long",day:"numeric"}),heading=$("companyTimelineDateTitle");if(heading)heading.textContent=label+(member?.name?" · "+member.name:"");
 const mins=e=>myshiftCompanyEntryMinutes(e);
 const total=rows.reduce((n,e)=>n+mins(e),0),br=rows.reduce((n,e)=>n+Number(e.break_minutes||0),0),fmt=n=>(n/60).toLocaleString("hu-HU",{maximumFractionDigits:2}),pending=rows.filter(e=>e.approval_status==="pending").length,approved=rows.filter(e=>e.approval_status==="approved").length;
 summary.innerHTML=[["Munkaidő",fmt(total)+" óra","◷"],["Szünet",fmt(br)+" óra","Ⅱ"],["Bejegyzések",String(rows.length),"▤"],["Jóváhagyva",String(approved),"✓"],["Függőben",String(pending),"…"]].map(([a,b,d])=>'<article class="timeline-stat"><span class="timeline-stat-icon">'+d+'</span><small>'+a+'</small><strong>'+b+'</strong></article>').join("");
 if(!rows.length){target.innerHTML='<div class="timeline-empty"><span>◷</span><strong>Erre a napra még nincs céges bejegyzés</strong><p>A rögzített munkaidő-bejegyzések automatikusan megjelennek itt.</p></div>';return;}
 const status={pending:"Jóváhagyásra vár",approved:"Jóváhagyva",rejected:"Elutasítva"},events=[];
 rows.forEach(e=>{const cat=myshiftCompanyCategoryLabel(e.category),work=myshiftCompanyCategoryToDb(e.category)==="work",a=e.start_time||"",b=e.end_time||"";if(work&&a)events.push({time:a,title:"Munkakezdés",detail:cat,kind:"work",order:Number(a.slice(0,2))*60+Number(a.slice(3,5))});if(work&&Number(e.break_minutes)>0&&a&&b){const x=Number(a.slice(0,2))*60+Number(a.slice(3,5)),y=Number(b.slice(0,2))*60+Number(b.slice(3,5)),z=((Math.round((x+y)/2-Number(e.break_minutes)/2)%1440)+1440)%1440;events.push({time:String(Math.floor(z/60)).padStart(2,"0")+":"+String(z%60).padStart(2,"0"),title:"Szünet",detail:fmt(Number(e.break_minutes))+" óra",kind:"break",order:z});}if(work&&b)events.push({time:b,title:"Munka vége",detail:cat+" · "+(status[e.approval_status]||"Rögzítve"),kind:"finish",order:Number(b.slice(0,2))*60+Number(b.slice(3,5))});if(!work)events.push({time:"—",title:cat,detail:status[e.approval_status]||"Rögzítve",kind:"absence",order:0});});
 events.sort((a,b)=>a.order-b.order);target.innerHTML='<div class="timeline-events">'+events.map((e,i)=>'<div class="timeline-event"><div class="timeline-event-time">'+myshiftCompanyEscape(e.time)+'</div><div class="timeline-event-rail"><i class="timeline-dot dot-'+e.kind+'"></i>'+(i<events.length-1?'<span></span>':"")+'</div><div class="timeline-event-card"><strong>'+myshiftCompanyEscape(e.title)+'</strong><small>'+myshiftCompanyEscape(e.detail)+'</small></div></div>').join("")+'</div>';
}
async function myshiftCompanyLoadDailyReport(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);
const input=$("companyDailyReportDate"),target=$("companyDailyReportContent"),summary=$("companyDailyReportSummary"),select=$("companyDailyReportMemberSelect");if(!input||!target||!summary||!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;if(!input.value)input.value=myshiftCompanyDateKey(new Date());target.innerHTML='<div class="company-audit-empty">Napi jelentés betöltése…</div>';await myshiftCompanyLoadTimeline();if(!isCurrent())return;const members=(myshiftCompanyTimelineMembers||[]).filter(x=>x?.user_id),ids=members.map(x=>x.user_id);if(!ids.length){target.innerHTML='<div class="company-audit-empty">Nincs megjeleníthető munkatárs.</div>';summary.innerHTML="";return;}if(select){const old=select.value;select.innerHTML='<option value="">Minden jogosult munkatárs</option>'+members.map(x=>'<option value="'+myshiftCompanyEscape(x.user_id)+'">'+myshiftCompanyEscape(x.name||"Munkatárs")+'</option>').join("");select.classList.toggle("hidden",ids.length<2);if(ids.includes(old))select.value=old;}const selected=select?.value||"",date=input.value;const {data,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries").select("id,user_id,category,start_time,end_time,break_minutes,leave_hours,approval_status,project_id").eq("organization_id",myshiftCompanyOrganizationId).eq("work_date",date).in("user_id",selected?[selected]:ids).order("start_time",{ascending:true}).order("id",{ascending:true}));if(!isCurrent())return;if(error){target.innerHTML='<div class="company-audit-empty">A jelentés betöltése nem sikerült: '+myshiftCompanyEscape(error.message)+'</div>';return;}const rows=data||[],pids=[...new Set(rows.map(x=>x.project_id).filter(Boolean))],projects={};if(pids.length){const p=await myshiftSupabase.from("organization_projects").select("id,name").eq("organization_id",myshiftCompanyOrganizationId).in("id",pids);if(p.error){target.innerHTML='<div class="company-audit-empty">A projektek betöltése nem sikerült: '+myshiftCompanyEscape(p.error.message)+'</div>';return;}(p.data||[]).forEach(x=>projects[x.id]=x.name);}const names=new Map(members.map(x=>[x.user_id,x.name||"Munkatárs"])),mins=e=>myshiftCompanyEntryMinutes(e),fmt=n=>(n/60).toLocaleString("hu-HU",{maximumFractionDigits:2}),total=rows.reduce((n,e)=>n+mins(e),0),br=rows.reduce((n,e)=>n+Number(e.break_minutes||0),0),pending=rows.filter(e=>e.approval_status==="pending").length;summary.innerHTML=[["Dolgozók",String(new Set(rows.map(e=>e.user_id)).size),"♙"],["Bejegyzések",String(rows.length),"▤"],["Összes munkaidő",fmt(total)+" óra","◷"],["Szünet",fmt(br)+" óra","Ⅱ"],["Függőben",String(pending),"…"]].map(([a,b,c])=>'<article class="timeline-stat"><span class="timeline-stat-icon">'+c+'</span><small>'+a+'</small><strong>'+b+'</strong></article>').join("");if(!rows.length){target.innerHTML='<div class="timeline-empty"><strong>Erre a napra még nincs céges bejegyzés</strong></div>';return;}const status={pending:"Jóváhagyásra vár",approved:"Jóváhagyva",rejected:"Elutasítva"};target.innerHTML=rows.map(e=>{const work=myshiftCompanyCategoryToDb(e.category)==="work",time=work?(e.start_time||"—")+" – "+(e.end_time||"—"):"—",project=e.project_id?(projects[e.project_id]||"Céges projekt"):"Nincs projekthez rendelve";return '<article class="company-member-item"><div class="company-work-group-row"><div><strong>'+myshiftCompanyEscape(names.get(e.user_id)||"Munkatárs")+'</strong><small>'+myshiftCompanyEscape(myshiftCompanyCategoryLabel(e.category))+' · '+myshiftCompanyEscape(project)+'</small></div><strong>'+myshiftCompanyEscape(status[e.approval_status]||"Rögzítve")+'</strong></div><div class="company-daily-report-details"><span><small>Munkaidő</small><strong>'+myshiftCompanyEscape(time)+'</strong></span><span><small>Szünet</small><strong>'+myshiftCompanyEscape(work?fmt(Number(e.break_minutes||0))+" óra":"—")+'</strong></span><span><small>Elszámolt idő</small><strong>'+myshiftCompanyEscape(fmt(mins(e)))+' óra</strong></span></div>'+'</article>';}).join("");}
function myshiftCompanyDailyReportMove(delta){const input=$("companyDailyReportDate"),d=new Date((input?.value||myshiftCompanyDateKey(new Date()))+"T12:00:00");d.setDate(d.getDate()+delta);if(input)input.value=myshiftCompanyDateKey(d);void myshiftCompanyLoadDailyReport();}
function myshiftCompanyYearlyReportMove(delta){
 const el=$("companyYearlyReportYear"),year=Number(el?.value)||new Date().getFullYear();
 if(el)el.value=String(Math.max(2000,Math.min(2100,year+delta)));
 void myshiftCompanyLoadYearlyReport();
}
function myshiftCompanyStatisticsMove(delta){
 const el=$("companyStatisticsYear"),year=Number(el?.value)||new Date().getFullYear();
 if(el)el.value=String(Math.max(2000,Math.min(2100,year+delta)));
 void myshiftCompanyLoadStatistics();
}
async function myshiftCompanyLoadStatistics(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);

 const yearInput=$("companyStatisticsYear"),summary=$("companyStatisticsSummary"),monthsHost=$("companyStatisticsMonths"),projectsHost=$("companyStatisticsProjects"),categoriesHost=$("companyStatisticsCategories");
 if(!yearInput||!summary||!monthsHost||!projectsHost||!categoriesHost||!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 const currentYear=new Date().getFullYear();
 if(!/^\d{4}$/.test(String(yearInput.value||""))||Number(yearInput.value)<2000||Number(yearInput.value)>2100)yearInput.value=String(currentYear);
 const year=Number(yearInput.value),from=year+"-01-01",to=year+"-12-31";
 summary.innerHTML="";monthsHost.innerHTML="<p class='muted'>Statisztikák betöltése…</p>";projectsHost.innerHTML="";categoriesHost.innerHTML="";
 await myshiftCompanyLoadTimeline();if(!isCurrent())return;
 const members=(myshiftCompanyTimelineMembers||[]).filter(x=>x?.user_id),ids=members.map(x=>x.user_id);
 if(!ids.length){monthsHost.innerHTML="<p class='muted'>Nincs elérhető munkatárs.</p>";return;}
 const q=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries").select("id,user_id,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status,project_id").eq("organization_id",myshiftCompanyOrganizationId).gte("work_date",from).lte("work_date",to).in("user_id",ids).order("work_date",{ascending:true}).order("id",{ascending:true}));if(!isCurrent())return;
 if(q.error){monthsHost.innerHTML="<p class='muted'>A statisztika betöltése nem sikerült: "+myshiftCompanyEscape(q.error.message)+"</p>";return;}
 const rows=q.data||[],mins=e=>myshiftCompanyEntryMinutes(e),fmt=n=>(n/60).toLocaleString("hu-HU",{maximumFractionDigits:1}),kind=e=>myshiftCompanyCategoryToDb(e.category);
 const work=rows.filter(e=>kind(e)==="work"),vac=rows.filter(e=>kind(e)==="vacation"),sick=rows.filter(e=>kind(e)==="sick_leave"),other=rows.filter(e=>!["work","vacation","sick_leave"].includes(kind(e)));
 const total=work.reduce((n,e)=>n+mins(e),0),vacTotal=vac.reduce((n,e)=>n+mins(e),0),sickTotal=sick.reduce((n,e)=>n+mins(e),0),breakTotal=work.reduce((n,e)=>n+Number(e.break_minutes||0),0);
 const unique=new Set(rows.map(e=>e.user_id)).size,pending=rows.filter(e=>e.approval_status==="pending").length;
 summary.innerHTML=[["Dolgozók",unique],["Munkaidő",fmt(total)+" óra"],["Szabadság",fmt(vacTotal)+" óra"],["Betegszabadság",fmt(sickTotal)+" óra"],["Szünet",fmt(breakTotal)+" óra"],["Függő jóváhagyás",pending]].map(([a,b])=>"<article class='timeline-stat'><small>"+a+"</small><strong>"+b+"</strong></article>").join("");
 const monthNames=["Jan","Feb","Már","Ápr","Máj","Jún","Júl","Aug","Szep","Okt","Nov","Dec"],monthTotals=Array.from({length:12},(_,i)=>work.filter(e=>Number(e.work_date.slice(5,7))===i+1).reduce((n,e)=>n+mins(e),0)),maxMonth=Math.max(1,...monthTotals);
 monthsHost.innerHTML=monthNames.map((name,i)=>"<div class='company-statistics-bar-row'><span>"+name+"</span><div class='company-statistics-bar-track'><i style='width:"+Math.round(monthTotals[i]/maxMonth*100)+"%'></i></div><strong>"+fmt(monthTotals[i])+" h</strong></div>").join("");
 const pids=[...new Set(work.map(e=>e.project_id).filter(Boolean))],projectNames={};
 if(pids.length){const p=await myshiftSupabase.from("organization_projects").select("id,name").eq("organization_id",myshiftCompanyOrganizationId).in("id",pids);if(!isCurrent())return;if(p.error){projectsHost.innerHTML="<p class='muted'>A projektmegoszlás nem tölthető be.</p>";}else (p.data||[]).forEach(x=>projectNames[x.id]=x.name||"Céges projekt");}
 const projectTotals=new Map();work.forEach(e=>{const key=e.project_id||"none";projectTotals.set(key,(projectTotals.get(key)||0)+mins(e));});
 const sortedProjects=[...projectTotals.entries()].sort((a,b)=>b[1]-a[1]),maxProject=Math.max(1,...sortedProjects.map(x=>x[1]));
 projectsHost.innerHTML=sortedProjects.length?sortedProjects.map(([key,n])=>"<div class='company-statistics-bar-row'><span title='"+myshiftCompanyEscape(key==="none"?"Nincs projekthez rendelve":projectNames[key]||"Céges projekt")+"'>"+myshiftCompanyEscape(key==="none"?"Projekt nélkül":projectNames[key]||"Céges projekt")+"</span><div class='company-statistics-bar-track'><i style='width:"+Math.round(n/maxProject*100)+"%'></i></div><strong>"+fmt(n)+" h</strong></div>").join(""):"<p class='muted'>Nincs projektbe sorolt munkaidő.</p>";
 const categories=[["Ledolgozott munkaidő",total],["Szabadság",vacTotal],["Betegszabadság",sickTotal],["Egyéb bejegyzés",other.reduce((n,e)=>n+mins(e),0)]];
 categoriesHost.innerHTML=categories.map(([label,n])=>"<article><span>"+label+"</span><strong>"+fmt(n)+" óra</strong></article>").join("");
 if(!rows.length){monthsHost.innerHTML="<p class='muted'>"+year+" évben még nincs elérhető munkaidő-bejegyzés.</p>";projectsHost.innerHTML="<p class='muted'>Nincs projektadat.</p>";}
}
async function myshiftCompanyLoadYearlyReport(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);

 const yearInput=$("companyYearlyReportYear"),out=$("companyYearlyReportContent"),sum=$("companyYearlyReportSummary"),monthsHost=$("companyYearlyReportMonths"),sel=$("companyYearlyReportMemberSelect");
 if(!yearInput||!out||!sum||!monthsHost||!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 const currentYear=new Date().getFullYear();
 if(!/^\d{4}$/.test(String(yearInput.value||""))||Number(yearInput.value)<2000||Number(yearInput.value)>2100)yearInput.value=String(currentYear);
 const year=Number(yearInput.value),from=year+"-01-01",to=year+"-12-31";
 out.innerHTML="<div class='company-audit-empty'>Éves kimutatás betöltése…</div>";sum.innerHTML="";monthsHost.innerHTML="";
 await myshiftCompanyLoadTimeline();if(!isCurrent())return;
 const members=(myshiftCompanyTimelineMembers||[]).filter(x=>x?.user_id),ids=members.map(x=>x.user_id);
 if(!ids.length){out.innerHTML="<div class='company-audit-empty'>Nincs megjeleníthető munkatárs.</div>";return;}
 if(sel){const old=sel.value;sel.innerHTML="<option value=''>Minden jogosult munkatárs</option>"+members.map(x=>"<option value='"+myshiftCompanyEscape(x.user_id)+"'>"+myshiftCompanyEscape(x.name||"Munkatárs")+"</option>").join("");sel.classList.toggle("hidden",ids.length<2);if(ids.includes(old))sel.value=old;}
 const chosen=sel?.value||"";
 const q=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries").select("id,user_id,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status,project_id").eq("organization_id",myshiftCompanyOrganizationId).gte("work_date",from).lte("work_date",to).in("user_id",chosen?[chosen]:ids).order("work_date",{ascending:true}).order("id",{ascending:true}));if(!isCurrent())return;
 if(q.error){out.innerHTML="<div class='company-audit-empty'>Az éves kimutatás betöltése nem sikerült: "+myshiftCompanyEscape(q.error.message)+"</div>";return;}
 const rows=q.data||[],pids=[...new Set(rows.map(x=>x.project_id).filter(Boolean))],projects={};
 if(pids.length){const p=await myshiftSupabase.from("organization_projects").select("id,name").eq("organization_id",myshiftCompanyOrganizationId).in("id",pids);if(!isCurrent())return;if(p.error){out.innerHTML="<div class='company-audit-empty'>A projektadatok betöltése nem sikerült: "+myshiftCompanyEscape(p.error.message)+"</div>";return;}(p.data||[]).forEach(x=>projects[x.id]=x.name||"Céges projekt");}
 const mins=e=>myshiftCompanyEntryMinutes(e),fmt=n=>(n/60).toLocaleString("hu-HU",{maximumFractionDigits:2}),work=rows.filter(e=>myshiftCompanyCategoryToDb(e.category)==="work"),vac=rows.filter(e=>myshiftCompanyCategoryToDb(e.category)==="vacation"),sick=rows.filter(e=>myshiftCompanyCategoryToDb(e.category)==="sick_leave"),approved=rows.filter(e=>e.approval_status==="approved").length,pending=rows.filter(e=>e.approval_status==="pending").length,rejected=rows.filter(e=>e.approval_status==="rejected").length;
 const workMinutes=work.reduce((n,e)=>n+mins(e),0),vacMinutes=vac.reduce((n,e)=>n+mins(e),0),sickMinutes=sick.reduce((n,e)=>n+mins(e),0),breakMinutes=work.reduce((n,e)=>n+Number(e.break_minutes||0),0);
 sum.innerHTML=[["Dolgozók",new Set(rows.map(e=>e.user_id)).size],["Bejegyzések",rows.length],["Ledolgozott idő",fmt(workMinutes)+" óra"],["Szabadság",fmt(vacMinutes)+" óra"],["Betegszabadság",fmt(sickMinutes)+" óra"],["Szünet",fmt(breakMinutes)+" óra"],["Jóváhagyva",approved],["Függőben",pending],["Elutasítva",rejected]].map(x=>"<article class='timeline-stat'><small>"+x[0]+"</small><strong>"+x[1]+"</strong></article>").join("");
 const monthNames=["Január","Február","Március","Április","Május","Június","Július","Augusztus","Szeptember","Október","November","December"],monthTotals=Array.from({length:12},(_,i)=>rows.filter(e=>Number(e.work_date.slice(5,7))===i+1).reduce((n,e)=>n+mins(e),0)),maxMonth=Math.max(1,...monthTotals);
 monthsHost.innerHTML="<div class='company-yearly-section-head'><div><span class='timeline-eyebrow'>HAVI MEGOSZLÁS</span><h3>"+year+" · Munkaidő alakulása</h3></div><span class='muted'>Ledolgozott órák</span></div><div class='company-yearly-month-grid'>"+monthNames.map((name,i)=>"<article class='company-yearly-month'><div><span>"+name+"</span><strong>"+fmt(monthTotals[i])+" óra</strong></div><div class='company-yearly-bar'><span style='width:"+Math.round(monthTotals[i]/maxMonth*100)+"%'></span></div></article>").join("")+"</div>";
 if(!rows.length){out.innerHTML="<div class='timeline-empty'>"+year+" évben még nincs elérhető céges munkaidő-bejegyzés.</div>";return;}
 const nameMap=new Map(members.map(x=>[x.user_id,x.name||"Munkatárs"])),groups=new Map();
 rows.forEach(e=>{if(!groups.has(e.user_id))groups.set(e.user_id,[]);groups.get(e.user_id).push(e);});
 out.innerHTML="<div class='company-yearly-section-head'><div><span class='timeline-eyebrow'>DOLGOZÓI ÖSSZESÍTÉS</span><h3>Éves bontás munkatársanként</h3></div><span class='muted'>"+groups.size+" munkatárs</span></div>"+[...groups.entries()].map(([uid,entries])=>{
  const w=entries.filter(e=>myshiftCompanyCategoryToDb(e.category)==="work").reduce((n,e)=>n+mins(e),0),v=entries.filter(e=>myshiftCompanyCategoryToDb(e.category)==="vacation").reduce((n,e)=>n+mins(e),0),sl=entries.filter(e=>myshiftCompanyCategoryToDb(e.category)==="sick_leave").reduce((n,e)=>n+mins(e),0),byProject=new Map();
  entries.forEach(e=>{const key=e.project_id||"none";byProject.set(key,(byProject.get(key)||0)+mins(e));});
  const projectHtml=[...byProject.entries()].sort((a,b)=>b[1]-a[1]).map(([key,n])=>"<div class='company-yearly-detail-row'><span>"+myshiftCompanyEscape(key==="none"?"Nincs projekthez rendelve":projects[key]||"Céges projekt")+"</span><strong>"+fmt(n)+" óra</strong></div>").join("");
  return "<article class='company-member-item company-yearly-employee'><div class='company-work-group-row'><strong>"+myshiftCompanyEscape(nameMap.get(uid)||"Munkatárs")+"</strong><strong>"+fmt(w)+" óra munka</strong></div><div class='company-yearly-employee-metrics'><span>Szabadság: <strong>"+fmt(v)+" óra</strong></span><span>Betegszabadság: <strong>"+fmt(sl)+" óra</strong></span><span>Bejegyzések: <strong>"+entries.length+"</strong></span></div><details><summary>Projektmegoszlás megtekintése</summary>"+(projectHtml||"<p class='muted'>Nincs projektadat.</p>")+"</details></article>";
 }).join("");
}
function myshiftCompanyMonthlyReportMove(delta){const el=$("companyMonthlyReportMonth"),v=(el?.value||myshiftCompanyDateKey(new Date()).slice(0,7)).split("-").map(Number),d=new Date(v[0],v[1]-1+delta,1);if(el)el.value=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");void myshiftCompanyLoadMonthlyReport();}
async function myshiftCompanyLoadMonthlyReport(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);

 const el=$("companyMonthlyReportMonth"),out=$("companyMonthlyReportContent"),sum=$("companyMonthlyReportSummary"),sel=$("companyMonthlyReportMemberSelect");if(!el||!out||!sum||!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 if(!/^\d{4}-\d{2}$/.test(el.value||""))el.value=myshiftCompanyDateKey(new Date()).slice(0,7);
 const [y,m]=el.value.split("-").map(Number),from=el.value+"-01",to=el.value+"-"+String(new Date(y,m,0).getDate()).padStart(2,"0");out.innerHTML="<div class='company-audit-empty'>Havi kimutatás betöltése…</div>";sum.innerHTML="";
 await myshiftCompanyLoadTimeline();if(!isCurrent())return;const members=(myshiftCompanyTimelineMembers||[]).filter(x=>x?.user_id),ids=members.map(x=>x.user_id);if(!ids.length){out.textContent="Nincs megjeleníthető munkatárs.";return;}
 if(sel){const old=sel.value;sel.innerHTML="<option value=''>Minden jogosult munkatárs</option>"+members.map(x=>"<option value='"+myshiftCompanyEscape(x.user_id)+"'>"+myshiftCompanyEscape(x.name||"Munkatárs")+"</option>").join("");sel.classList.toggle("hidden",ids.length<2);if(ids.includes(old))sel.value=old;}
 const chosen=sel?.value||"",q=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries").select("id,user_id,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status,project_id").eq("organization_id",myshiftCompanyOrganizationId).gte("work_date",from).lte("work_date",to).in("user_id",chosen?[chosen]:ids).order("work_date").order("id",{ascending:true}));if(!isCurrent())return;if(q.error){out.textContent="A havi kimutatás betöltése nem sikerült: "+q.error.message;return;}
 const rows=q.data||[],pids=[...new Set(rows.map(x=>x.project_id).filter(Boolean))],projects={};if(pids.length){const p=await myshiftSupabase.from("organization_projects").select("id,name").eq("organization_id",myshiftCompanyOrganizationId).in("id",pids);if(!isCurrent())return;if(p.error){out.textContent="A projektadatok betöltése nem sikerült: "+p.error.message;return;}(p.data||[]).forEach(x=>projects[x.id]=x.name||"Céges projekt");}
 const mins=e=>myshiftCompanyEntryMinutes(e),fmt=n=>(n/60).toLocaleString("hu-HU",{maximumFractionDigits:2}),work=rows.filter(e=>myshiftCompanyCategoryToDb(e.category)==="work"),vac=rows.filter(e=>myshiftCompanyCategoryToDb(e.category)==="vacation"),sick=rows.filter(e=>myshiftCompanyCategoryToDb(e.category)==="sick_leave"),br=work.reduce((n,e)=>n+Number(e.break_minutes||0),0),approved=rows.filter(e=>e.approval_status==="approved").length,pending=rows.filter(e=>e.approval_status==="pending").length;
 sum.innerHTML=[["Dolgozók",new Set(rows.map(e=>e.user_id)).size],["Elszámolt idő",fmt(rows.reduce((n,e)=>n+mins(e),0))+" óra"],["Munkaidő",fmt(work.reduce((n,e)=>n+mins(e),0))+" óra"],["Szabadság",fmt(vac.reduce((n,e)=>n+mins(e),0))+" óra"],["Betegszabadság",fmt(sick.reduce((n,e)=>n+mins(e),0))+" óra"],["Szünet",fmt(br)+" óra"],["Jóváhagyva",approved],["Függőben",pending]].map(x=>"<article class='timeline-stat'><small>"+x[0]+"</small><strong>"+x[1]+"</strong></article>").join("");
 if(!rows.length){out.innerHTML="<div class='timeline-empty'>Ebben a hónapban még nincs céges bejegyzés.</div>";return;}const groups=new Map();rows.forEach(e=>{if(!groups.has(e.user_id))groups.set(e.user_id,[]);groups.get(e.user_id).push(e);});
 out.innerHTML=[...groups.entries()].map(([uid,entries])=>{const total=entries.reduce((n,e)=>n+mins(e),0),byProject=new Map();entries.forEach(e=>{const k=e.project_id||"none";byProject.set(k,(byProject.get(k)||0)+mins(e));});const projectText=[...byProject.entries()].map(([k,n])=>"<div class='company-work-group-row'><span>"+(k==="none"?"Nincs projekthez rendelve":myshiftCompanyEscape(projects[k]||"Céges projekt"))+"</span><strong>"+fmt(n)+" óra</strong></div>").join("");return "<article class='company-member-item'><div class='company-work-group-row'><strong>"+myshiftCompanyEscape(members.find(x=>x.user_id===uid)?.name||"Munkatárs")+"</strong><strong>"+fmt(total)+" óra</strong></div><small>"+entries.length+" bejegyzés · "+entries.filter(e=>e.approval_status==="approved").length+" jóváhagyva · "+entries.filter(e=>e.approval_status==="pending").length+" függőben</small><details><summary>Projektenként és naponta</summary>"+projectText+entries.sort((a,b)=>a.work_date.localeCompare(b.work_date)).map(e=>"<div class='company-work-group-row'><span>"+e.work_date+" · "+myshiftCompanyEscape(myshiftCompanyCategoryLabel(e.category))+"</span><strong>"+fmt(mins(e))+" óra</strong></div>").join("")+"</details></article>";}).join("");
}
function myshiftCompanyCanManagePayroll(){const m=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId&&x.status==="active");return !!m&&(m.role==="company_owner"||m.permissions?.company_owner===true);}
function myshiftCompanyCanViewPayroll(){const m=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId&&x.status==="active");return !!m&&(m.role==="company_owner"||m.role==="office_admin"||m.permissions?.company_owner===true);}
function myshiftCompanyCsvCell(value){
 const text=String(value??"");
 const safe=/^[=+@\\-\\t\\r]/.test(text)?"'"+text:text;
 return '"'+safe.replace(/"/g,'""')+'"';
}
function myshiftCompanyDownloadCsv(filename,rows){
 const csv="\uFEFF"+rows.map(row=>row.map(value=>typeof value==="number"&&Number.isFinite(value)?String(value).replace(".",","):myshiftCompanyCsvCell(value)).join(";")).join("\r\n");
 const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
}
async function myshiftCompanyExportPayrollCsv(){
 const access=$("companyPayrollAccess"),month=$("companyMonthlyReportMonth")?.value||myshiftCompanyDateKey(new Date()).slice(0,7);
 if(!myshiftCompanyCanViewPayroll()){if(access)access.textContent="A bérkimutatás megtekintéséhez megfelelő céges jogosultság szükséges.";return;}
 if(!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 if(!/^\d{4}-\d{2}$/.test(month)){if(access)access.textContent="Érvénytelen hónap.";return;}
 const [y,m]=month.split("-").map(Number),from=month+"-01",to=month+"-"+String(new Date(y,m,0).getDate()).padStart(2,"0");
 if(access)access.textContent="Bérkimutatás export előkészítése…";
 try{
  await myshiftCompanyLoadTimeline();
  const members=(myshiftCompanyTimelineMembers||[]).filter(x=>x?.user_id);
  if(!members.length)throw new Error("Nincs exportálható munkatárs.");
  const ids=members.map(x=>x.user_id);
  const [sr,ar]=await Promise.all([
   myshiftSupabase.from("organization_payroll_settings").select("user_id,hourly_rate,pay_basis,overtime_percent,sick_leave_percent,holiday_percent").eq("organization_id",myshiftCompanyOrganizationId).in("user_id",ids),
   myshiftSupabase.from("organization_payroll_monthly_adjustments").select("user_id,overtime_hours,holiday_hours,other_allowance").eq("organization_id",myshiftCompanyOrganizationId).eq("payroll_month",from).in("user_id",ids)
  ]);
  if(sr.error||ar.error)throw (sr.error||ar.error);
  let entries=[],start=0,chunk=1000;
  while(true){
   const page=await myshiftSupabase.from("organization_work_entries").select("user_id,category,start_time,end_time,break_minutes,leave_hours").eq("organization_id",myshiftCompanyOrganizationId).eq("approval_status","approved").gte("work_date",from).lte("work_date",to).in("user_id",ids).order("work_date").order("id",{ascending:true}).range(start,start+chunk-1);
   if(page.error)throw page.error;
   entries=entries.concat(page.data||[]);
   if(!page.data||page.data.length<chunk)break;
   start+=chunk;
  }
  const settings=new Map((sr.data||[]).map(x=>[x.user_id,x])),adjustments=new Map((ar.data||[]).map(x=>[x.user_id,x]));
  const hours=(rows,category)=>rows.filter(e=>myshiftCompanyCategoryToDb(e.category)===category).reduce((sum,e)=>sum+(category==="work"?myshiftCompanyEntryMinutes(e)/60:Math.max(0,Number(e.leave_hours||0))),0);
  const rows=[["Hónap","Dolgozó","Bér típusa","Órabér (Ft)","Munkaóra","Alapórák (túlóra nélkül)","Túlóra","Túlóra díj (%)","Ünnepnapi óra","Ünnepnapi pótlék (%)","Szabadságóra","Szabadság díja (Ft)","Betegszabadságóra","Betegszabadság díj (%)","Egyéb pótlék (Ft)","Becsült összeg (Ft)","Jóváhagyási alap"]];
  for(const member of members){
   const id=member.user_id,s=settings.get(id)||{},a=adjustments.get(id)||{},mine=entries.filter(e=>e.user_id===id);
   const work=hours(mine,"work"),sick=hours(mine,"sick_leave"),vac=hours(mine,"vacation");
   const overtime=Math.min(work,Math.max(0,Number(a.overtime_hours||0))),holiday=Math.min(work,Math.max(0,Number(a.holiday_hours||0))),regular=Math.max(0,work-overtime);
   const rate=Math.max(0,Number(s.hourly_rate||0)),otPct=Number(s.overtime_percent??150),sickPct=Number(s.sick_leave_percent??70),holidayPct=Number(s.holiday_percent??100),other=Math.max(0,Number(a.other_allowance||0));
   const vacationPay=rate*vac,total=vacationPay+rate*work+rate*overtime*(otPct-100)/100+rate*holiday*holidayPct/100+rate*sick*sickPct/100+other;
   rows.push([month,member.name||"Munkatárs",s.pay_basis==="gross"?"Bruttó":"Nettó",rate,work,regular,overtime,otPct,holiday,holidayPct,vac,Math.round(vacationPay),sick,sickPct,other,Math.round(total),"Csak jóváhagyott bejegyzések"]);
  }
  const filename="MYSHIFT-berkimutatas-"+month+".csv";
  myshiftCompanyDownloadCsv(filename,rows);
  if(access)access.textContent="CSV export elkészült · "+month+" · "+members.length+" dolgozó · csak jóváhagyott bejegyzések.";
 }catch(error){
  if(access)access.textContent="A CSV export nem sikerült: "+(error?.message||"Ismeretlen hiba");
 }
}
async function myshiftCompanyLoadPayrollReport(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);

 const out=$("companyPayrollContent"),access=$("companyPayrollAccess"),month=$("companyMonthlyReportMonth")?.value||myshiftCompanyDateKey(new Date()).slice(0,7);
 if(!out||!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 if(!myshiftCompanyCanViewPayroll()){access.textContent="A béradatok megtekintéséhez megfelelő céges jogosultság szükséges.";out.innerHTML="";return;}
 access.textContent="Céges béradatok betöltése…";out.innerHTML="";await myshiftCompanyLoadTimeline();if(!isCurrent())return;
 const members=(myshiftCompanyTimelineMembers||[]).filter(x=>x?.user_id);if(!members.length){access.textContent="Nincs megjeleníthető dolgozó.";return;}
 const ids=members.map(x=>x.user_id),[y,m]=month.split("-").map(Number),from=month+"-01",to=month+"-"+String(new Date(y,m,0).getDate()).padStart(2,"0");
 const [sr,ar]=await Promise.all([
  myshiftSupabase.from("organization_payroll_settings").select("user_id,hourly_rate,pay_basis,overtime_percent,sick_leave_percent,holiday_percent").eq("organization_id",myshiftCompanyOrganizationId).in("user_id",ids),
  myshiftSupabase.from("organization_payroll_monthly_adjustments").select("user_id,overtime_hours,holiday_hours,other_allowance").eq("organization_id",myshiftCompanyOrganizationId).eq("payroll_month",from).in("user_id",ids)
 ]);if(!isCurrent())return;
 const err=sr.error||ar.error;if(err){access.textContent="Betöltési hiba: "+err.message;return;}
 // A havi bérkimutatás minden jóváhagyott bejegyzést feldolgoz, nem csak az első 5000 sort.
 let entries=[],start=0,chunk=1000;
 while(true){
  const page=await myshiftSupabase.from("organization_work_entries")
   .select("user_id,category,start_time,end_time,break_minutes,leave_hours")
   .eq("organization_id",myshiftCompanyOrganizationId).eq("approval_status","approved")
   .gte("work_date",from).lte("work_date",to).in("user_id",ids)
   .order("work_date").order("id",{ascending:true}).range(start,start+chunk-1);if(!isCurrent())return;
  if(page.error){access.textContent="Munkaidőadatok betöltési hibája: "+page.error.message;return;}
  entries=entries.concat(page.data||[]);
  if(!page.data||page.data.length<chunk)break;
  start+=chunk;
 }
 const sm=new Map((sr.data||[]).map(x=>[x.user_id,x])),am=new Map((ar.data||[]).map(x=>[x.user_id,x]));
 const getHours=(rows,cat)=>rows.filter(e=>myshiftCompanyCategoryToDb(e.category)===cat).reduce((n,e)=>n+(cat==="work"?myshiftCompanyEntryMinutes(e)/60:Number(e.leave_hours||0)),0);
 const money=n=>Math.round(n).toLocaleString("hu-HU")+" Ft",fmt=n=>Number(n).toLocaleString("hu-HU",{maximumFractionDigits:2});
 out.innerHTML=members.map(member=>{
  const id=member.user_id,s=sm.get(id)||{},a=am.get(id)||{},rows=entries.filter(e=>e.user_id===id),work=getHours(rows,"work"),sick=getHours(rows,"sick_leave"),vac=getHours(rows,"vacation"),ot=Math.min(work,Number(a.overtime_hours||0)),holiday=Math.min(work,Number(a.holiday_hours||0)),regular=Math.max(0,work-ot),rate=Number(s.hourly_rate||0),otPct=Number(s.overtime_percent??150),sickPct=Number(s.sick_leave_percent??70),holidayPct=Number(s.holiday_percent??100),other=Number(a.other_allowance||0),vacationPay=rate*vac,total=vacationPay+rate*work+rate*ot*(otPct-100)/100+rate*holiday*holidayPct/100+rate*sick*sickPct/100+other,basis=s.pay_basis==="gross"?"bruttó":"nettó";
  const safe=myshiftCompanyEscape(id);
  return '<details class="company-payroll-card"><summary><span class="company-payroll-card-main"><strong>'+myshiftCompanyEscape(member.name||"Munkatárs")+'</strong><small>Munka: '+fmt(work)+' óra · Szabadság: '+fmt(vac)+' óra · Betegszabadság: '+fmt(sick)+' óra</small></span><span class="company-payroll-card-total"><strong>'+money(total)+'</strong><small>Becsült '+basis+' · részletek <span class="company-payroll-chevron">⌄</span></small></span></summary><div class="company-payroll-card-body"><div class="company-payroll-card-hours">Szabadság díja: '+money(vacationPay)+' <span>·</span> Alapórák: '+fmt(regular)+' óra <span>·</span> Túlóra: '+fmt(ot)+' óra <span>·</span> Ünnepnap: '+fmt(holiday)+' óra</div><div class="company-daily-report-details"><label>Órabér (Ft)<input type="number" min="0" id="pr_rate_'+safe+'" value="'+(s.hourly_rate??0)+'"></label><label>Típus<select id="pr_basis_'+safe+'"><option value="net"'+(s.pay_basis!=="gross"?" selected":"")+'>Nettó</option><option value="gross"'+(s.pay_basis==="gross"?" selected":"")+'>Bruttó</option></select></label><label>Túlóra (%)<input type="number" min="100" max="500" id="pr_ot_'+safe+'" value="'+otPct+'"></label><label>Betegszabadság (%)<input type="number" min="0" max="100" id="pr_sick_'+safe+'" value="'+sickPct+'"></label><label>Ünnepnapi pótlék (%)<input type="number" min="100" max="500" id="pr_holiday_'+safe+'" value="'+holidayPct+'"></label><label>Túlóra (óra)<input type="number" min="0" step=".25" id="pr_oth_'+safe+'" value="'+(a.overtime_hours??0)+'"></label><label>Ünnepnapi óra<input type="number" min="0" step=".25" id="pr_hh_'+safe+'" value="'+(a.holiday_hours??0)+'"></label><label>Egyéb pótlék (Ft)<input type="number" min="0" id="pr_other_'+safe+'" value="'+(a.other_allowance??0)+'"></label></div><div class="company-payroll-card-actions"><button type="button" class="secondary" onclick="myshiftCompanySavePayrollMember(\''+safe+'\',\''+from+'\')">Mentés</button><small id="pr_status_'+safe+'"></small></div></div></details>';
 }).join("");
 access.textContent="Havi becslés · "+y+". "+m+". hónap · csak jóváhagyott céges bejegyzésekből. A hiányzó órabér 0 Ft-tal számol.";
}
function myshiftCompanyMyPayrollMove(delta){
 const el=$("companyMyPayrollMonth");if(!el)return;
 const [y,m]=(el.value||myshiftCompanyDateKey(new Date()).slice(0,7)).split("-").map(Number);
 const d=new Date(y,m-1+delta,1);el.value=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");
 void myshiftCompanyLoadMyPayroll();
}
async function myshiftCompanyLoadMyPayroll(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);

 const out=$("companyMyPayrollContent");if(!out||!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId);
 if(!membership||membership.status!=="active"){out.textContent="Nincs aktív céges tagság.";return;}
 const monthEl=$("companyMyPayrollMonth");
 if(monthEl&&!/^\d{4}-\d{2}$/.test(monthEl.value||""))monthEl.value=myshiftCompanyDateKey(new Date()).slice(0,7);
 const month=monthEl?.value||myshiftCompanyDateKey(new Date()).slice(0,7),[y,m]=month.split("-").map(Number),from=month+"-01",to=month+"-"+String(new Date(y,m,0).getDate()).padStart(2,"0");
 out.innerHTML="<div class='company-audit-empty'>Saját béradatok betöltése…</div>";
 const [sr,ar,er]=await Promise.all([
  myshiftSupabase.from("organization_payroll_settings").select("hourly_rate,pay_basis,overtime_percent,sick_leave_percent,holiday_percent").eq("organization_id",myshiftCompanyOrganizationId).eq("user_id",myshiftCloudUser.id).maybeSingle(),
  myshiftSupabase.from("organization_payroll_monthly_adjustments").select("overtime_hours,holiday_hours,other_allowance").eq("organization_id",myshiftCompanyOrganizationId).eq("user_id",myshiftCloudUser.id).eq("payroll_month",from).maybeSingle(),
  myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries").select("category,start_time,end_time,break_minutes,leave_hours,approval_status").eq("organization_id",myshiftCompanyOrganizationId).eq("user_id",myshiftCloudUser.id).gte("work_date",from).lte("work_date",to).order("work_date").order("id",{ascending:true}))
 ]);if(!isCurrent())return;
 const err=sr.error||ar.error||er.error;if(err){out.textContent="A saját béradatok betöltése nem sikerült: "+err.message;return;}
 const settings=sr.data||{},adjust=ar.data||{},entries=er.data||[],approved=entries.filter(e=>e.approval_status==="approved"),pending=entries.filter(e=>e.approval_status==="pending").length;
 const hours=(rows,cat)=>rows.filter(e=>myshiftCompanyCategoryToDb(e.category)===cat).reduce((n,e)=>n+(cat==="work"?myshiftCompanyEntryMinutes(e)/60:Number(e.leave_hours||0)),0);
 const work=hours(approved,"work"),sick=hours(approved,"sick_leave"),vac=hours(approved,"vacation"),rate=Number(settings.hourly_rate||0),otPct=Number(settings.overtime_percent??150),sickPct=Number(settings.sick_leave_percent??70),holidayPct=Number(settings.holiday_percent??100),ot=Math.min(work,Number(adjust.overtime_hours||0)),holiday=Math.min(work,Math.max(0,Number(adjust.holiday_hours||0))),regular=Math.max(0,work-ot),other=Number(adjust.other_allowance||0),vacationPay=rate*vac,total=vacationPay+rate*work+rate*ot*(otPct-100)/100+rate*holiday*holidayPct/100+rate*sick*sickPct/100+other,basis=settings.pay_basis==="gross"?"bruttó":"nettó";
 const fmt=n=>Number(n).toLocaleString("hu-HU",{maximumFractionDigits:2}),money=n=>Math.round(n).toLocaleString("hu-HU")+" Ft";
 const rateText=sr.data?money(rate)+"/óra":"Nincs még beállítva",rateType=sr.data?basis+" órabér":"A cég még nem rögzített órabért";
 out.innerHTML='<section class="company-my-payroll-hero"><small>'+y+'. '+String(m).padStart(2,"0")+'. havi becslés</small><strong>'+money(total)+'</strong><span>Becsült '+basis+' összeg · jóváhagyott adatok alapján</span></section>'+
 '<div class="company-my-payroll-grid"><article><small>Saját órabéred</small><strong>'+rateText+'</strong><span>'+rateType+'</span></article><article><small>Túlóra díjazása</small><strong>'+fmt(otPct)+'%</strong><span>'+fmt(ot)+' elszámolt túlóra</span></article><article><small>Betegszabadság</small><strong>'+fmt(sickPct)+'%</strong><span>'+fmt(sick)+' óra</span></article><article><small>Ünnepnapi díj</small><strong>'+fmt(holidayPct)+'%</strong><span>'+fmt(holiday)+' óra</span></article></div>'+
 '<div class="company-my-payroll-breakdown"><h3>Havi részletek</h3><div><span>Alapórák (túlóra nélkül)</span><strong>'+fmt(regular)+' óra</strong></div><div><span>Túlóra</span><strong>'+fmt(ot)+' óra</strong></div><div><span>Ünnepnapi munka</span><strong>'+fmt(holiday)+' óra</strong></div><div><span>Szabadság</span><strong>'+fmt(vac)+' óra</strong></div><div><span>Szabadság díja</span><strong>'+money(vacationPay)+'</strong></div><div><span>Betegszabadság</span><strong>'+fmt(sick)+' óra</strong></div><div><span>Egyéb pótlék</span><strong>'+money(other)+'</strong></div><div class="company-my-payroll-total"><span>Becsült havi összeg</span><strong>'+money(total)+'</strong></div></div>'+
 '<p class="company-my-payroll-status">'+(pending?pending+" bejegyzés még jóváhagyásra vár. Ezek a becslésben nem szerepelnek.":"A havi bejegyzések jóváhagyási állapota alapján frissül.")+'</p>'+
 '<p class="company-payroll-note">A bérbeállításokat a cég kezeli. Ezen az oldalon csak megtekinteni tudod a saját adataidat.</p>';
}
async function myshiftCompanySavePayrollMember(id,monthStart){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const status=$("pr_status_"+id);
 if(!myshiftCompanyCanManagePayroll()){if(status)status.textContent="Nincs jogosultság.";return;}
 const v=k=>Number($("pr_"+k+"_"+id)?.value),rate=v("rate"),ot=v("ot"),sick=v("sick"),holiday=v("holiday"),oth=v("oth"),hh=v("hh"),other=v("other"),basis=$("pr_basis_"+id)?.value;
 if(![rate,ot,sick,holiday,oth,hh,other].every(Number.isFinite)||rate<0||ot<100||ot>500||sick<0||sick>100||holiday<100||holiday>500||oth<0||hh<0||other<0||!["net","gross"].includes(basis)){
  if(status)status.textContent="Hibás érték.";return;
 }
 if(status)status.textContent="Mentés…";
 const {data,error}=await myshiftSupabase.rpc("myshift_save_company_payroll_member",{
  p_organization_id:organizationId,
  p_user_id:id,
  p_payroll_month:monthStart,
  p_hourly_rate:rate,
  p_pay_basis:basis,
  p_overtime_percent:ot,
  p_sick_leave_percent:sick,
  p_holiday_percent:holiday,
  p_overtime_hours:oth,
  p_holiday_hours:hh,
  p_other_allowance:other
 });
  if(!isCurrent())return;
 if(error){if(status)status.textContent="Mentési hiba: "+(error.message||"Ismeretlen hiba");return;}
 if(data?.success!==true){if(status)status.textContent="A szerver nem igazolta vissza a mentést.";return;}
 if(status)status.textContent="Mentve.";
 await myshiftCompanyLoadPayrollReport();if(!isCurrent())return;
}

let myshiftCompanyDrivesMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1);
let myshiftCompanyDrivesSelectedDate="";
let myshiftCompanyDrives=[];
function myshiftCompanyDriveDateKey(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function myshiftCompanyDriveEscape(v){return String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function myshiftCompanyDriveDuration(a,b){if(!a||!b)return 0;const [ah,am]=a.split(":").map(Number),[bh,bm]=b.split(":").map(Number);let n=bh*60+bm-(ah*60+am);if(n<=0)n+=1440;return n/60;}
function myshiftCompanyDriveMoveMonth(delta){myshiftCompanyDrivesMonth=new Date(myshiftCompanyDrivesMonth.getFullYear(),myshiftCompanyDrivesMonth.getMonth()+delta,1);myshiftCompanyDrivesSelectedDate=myshiftCompanyDriveDateKey(myshiftCompanyDrivesMonth);void myshiftCompanyLoadDrives();}
async function myshiftCompanyLoadDrives(){
 const host=$("companyDrivingList");if(!host||!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 const audit={generation:myshiftCompanyWorkspaceGeneration,organizationId:myshiftCompanyOrganizationId,userId:myshiftCloudUser.id,authRevision:window.MYSHIFT_RUNTIME?.revision};
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision);
 if(!isCurrent())return;
 const from=myshiftCompanyDriveDateKey(myshiftCompanyDrivesMonth),last=new Date(myshiftCompanyDrivesMonth.getFullYear(),myshiftCompanyDrivesMonth.getMonth()+1,0),to=myshiftCompanyDriveDateKey(last);
 const title=$("companyDriveMonthTitle");if(title)title.textContent=myshiftCompanyDrivesMonth.toLocaleDateString("hu-HU",{year:"numeric",month:"long"});
 host.innerHTML='<div class="company-audit-empty">Céges utak betöltése…</div>';
 const {data,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_drives").select("id,user_id,drive_date,km,departure_time,arrival_time,vehicle_name,project_id,project_name,route_note,created_at").eq("organization_id",audit.organizationId).gte("drive_date",from).lte("drive_date",to).order("drive_date",{ascending:false}).order("id",{ascending:true}));
 if(!isCurrent())return;
 if(error){host.innerHTML='<div class="company-audit-empty">A céges vezetési napló nem tölthető be: '+myshiftCompanyDriveEscape(error.message)+'</div>';return;}
 myshiftCompanyDrives=data||[];
 const km=myshiftCompanyDrives.reduce((n,x)=>n+Number(x.km||0),0),hours=myshiftCompanyDrives.reduce((n,x)=>n+myshiftCompanyDriveDuration(x.departure_time,x.arrival_time),0);
 $("companyDriveKm")&&( $("companyDriveKm").textContent=km.toLocaleString("hu-HU",{maximumFractionDigits:1})+" km");
 $("companyDriveTrips")&&($("companyDriveTrips").textContent=String(myshiftCompanyDrives.length));
 $("companyDriveHours")&&($("companyDriveHours").textContent=hours.toLocaleString("hu-HU",{maximumFractionDigits:1})+" óra");
 const {data:projects,error:projectsError}=await myshiftSupabase.from("organization_projects").select("id,name").eq("organization_id",audit.organizationId).order("name");
 if(!isCurrent())return;
 if(projectsError){console.warn("A céges projektek nem tölthetők be:",projectsError);return;}
 ["companyDriveProject","companyDriveGpsProject"].forEach(id=>{const project=$(id);if(!project)return;const prev=project.value;project.innerHTML='<option value="">Nincs projekthez rendelve</option>';(projects||[]).forEach(p=>{const op=document.createElement("option");op.value=p.id;op.textContent=p.name;project.appendChild(op);});project.value=prev;});
 myshiftCompanyRenderDriveCalendar();
 host.innerHTML="";
 if(!myshiftCompanyDrives.length){host.innerHTML='<div class="drive-empty"><strong>Még nincs út ebben a hónapban</strong>A naptárban válassz napot, majd rögzítsd az utat.</div>';}
 else myshiftCompanyDrives.forEach(x=>{
  const card=document.createElement("article");card.className="panel drive-record";
  const head=document.createElement("div");head.className="drive-record-head";
  const date=document.createElement("span");date.className="drive-record-date";date.textContent=myshiftCompanyDriveEscape(new Date(x.drive_date+"T12:00:00").toLocaleDateString("hu-HU",{year:"numeric",month:"short",day:"numeric"}));
  const km=document.createElement("strong");km.className="drive-record-km";km.textContent=Number(x.km||0).toLocaleString("hu-HU")+" km";head.append(date,km);card.appendChild(head);
  const meta=document.createElement("div");meta.className="drive-record-meta";
  const times=document.createElement("span");times.textContent=(x.departure_time||"—")+" → "+(x.arrival_time||"—");
  const duration=document.createElement("span");duration.textContent=myshiftCompanyDriveDuration(x.departure_time,x.arrival_time).toLocaleString("hu-HU",{maximumFractionDigits:1})+" óra";meta.append(times,duration);card.appendChild(meta);
  [["Jármű: ",x.vehicle_name],["Projekt: ",x.project_name],["",x.route_note]].forEach(([label,value])=>{if(value){const note=document.createElement("p");note.className="drive-record-note";note.textContent=label+value;card.appendChild(note);}});
  if(x.user_id===myshiftCloudUser.id){const actions=document.createElement("div");actions.className="drive-record-actions";const button=document.createElement("button");button.type="button";button.className="danger";button.textContent="Bejegyzés törlése";button.addEventListener("click",()=>void myshiftCompanyDeleteDrive(x.id));actions.appendChild(button);card.appendChild(actions);}
  host.appendChild(card);
 });
}
function myshiftCompanyRenderDriveCalendar(){
 const grid=$("companyDriveCalendarGrid");if(!grid)return;const y=myshiftCompanyDrivesMonth.getFullYear(),m=myshiftCompanyDrivesMonth.getMonth(),offset=(new Date(y,m,1).getDay()+6)%7,days=new Date(y,m+1,0).getDate();let html="";
 for(let i=0;i<offset;i++)html+='<div class="drive-calendar-empty"></div>';
 for(let day=1;day<=days;day++){const date=y+"-"+String(m+1).padStart(2,"0")+"-"+String(day).padStart(2,"0"),items=myshiftCompanyDrives.filter(x=>x.drive_date===date),km=items.reduce((n,x)=>n+Number(x.km||0),0);html+='<button type="button" class="drive-day '+(items.length?'has-drive ':'')+(date===myshiftCompanyDrivesSelectedDate?'selected':'')+'" onclick="myshiftCompanySelectDriveDate(\''+date+'\')"><span class="drive-day-number">'+day+'</span>'+(items.length?'<span class="drive-day-km">'+Math.round(km)+' km</span>':"")+'</button>';}
 grid.innerHTML=html;const label=$("companyDriveSelectedDate");if(label)label.textContent="Kiválasztott nap: "+new Date((myshiftCompanyDrivesSelectedDate||myshiftCompanyDriveDateKey(new Date()))+"T12:00:00").toLocaleDateString("hu-HU",{year:"numeric",month:"long",day:"numeric"});
}
function myshiftCompanySelectDriveDate(date){myshiftCompanyDrivesSelectedDate=date;const input=$("companyDriveDate");if(input)input.value=date;myshiftCompanyRenderDriveCalendar();}
async function myshiftCompanySaveDrive(event){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 event?.preventDefault();
 if(!isCurrent())return;const status=$("companyDriveStatus"),button=$("companyDriveSaveButton");
 if(!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId){if(status)status.textContent="Nincs aktív céges kapcsolat.";return;}
 const date=$("companyDriveDate")?.value||"",kmRaw=$("companyDriveKmInput")?.value||"",km=Number(kmRaw),departure=$("companyDriveDeparture")?.value||"",arrival=$("companyDriveArrival")?.value||"",vehicleId=$("companyDriveVehicle")?.value||"",vehicle=vehicleId==="__manual__"?$("companyDriveVehicleManual")?.value.trim()||"":$("companyDriveVehicle")?.selectedOptions?.[0]?.textContent||"",note=$("companyDriveNote")?.value.trim()||"",projectId=$("companyDriveProject")?.value||"";
 if(!myshiftCompanyIsValidDateKey(date)||kmRaw===""||!Number.isFinite(km)||km<0||km>1000000||!/^([01]\d|2[0-3]):[0-5]\d$/.test(departure)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(arrival)||myshiftCompanyDriveDuration(departure,arrival)<=0||myshiftCompanyDriveDuration(departure,arrival)>24){if(status)status.textContent="Ellenőrizd a dátumot, kilométert és az indulási/érkezési időt.";return;}
 if(button){button.disabled=true;button.textContent="Mentés…";}
 let projectName="";if(projectId){const opt=$("companyDriveProject")?.selectedOptions?.[0];projectName=opt?.textContent||"";}
 const {error}=await myshiftSupabase.from("organization_drives").insert({organization_id:myshiftCompanyOrganizationId,user_id:myshiftCloudUser.id,created_by:myshiftCloudUser.id,drive_date:date,km,departure_time:departure,arrival_time:arrival,vehicle_name:vehicle||null,vehicle_id:vehicleId&&vehicleId!=="__manual__"?vehicleId:null,project_id:projectId||null,project_name:projectName||null,route_note:note||null});
 if(!isCurrent())return;
 if(button){button.disabled=false;button.textContent="Vezetési bejegyzés mentése";}
 if(error){if(status)status.textContent="Mentési hiba: "+error.message;return;}
 if(status)status.textContent="A céges út sikeresen mentve.";if($("companyDriveKmInput"))$("companyDriveKmInput").value="";if($("companyDriveNote"))$("companyDriveNote").value="";await myshiftCompanyLoadDrives();
}
async function myshiftCompanyDeleteDrive(id){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;if(!confirm("Biztosan törlöd ezt a céges vezetési bejegyzést?"))return;const {error}=await myshiftSupabase.from("organization_drives").delete().eq("id",id).eq("organization_id",myshiftCompanyOrganizationId).eq("user_id",myshiftCloudUser.id);
 if(!isCurrent())return;if(error){alert("A törlés nem sikerült: "+error.message);return;}await myshiftCompanyLoadDrives();}


/* MYSHIFT Céges – elkülönített, adatbázisba mentett GPS-útvonal */
let myshiftCompanyGpsMap=null,myshiftCompanyGpsLine=null,myshiftCompanyGpsMarker=null,myshiftCompanyGpsLocationMarker=null,myshiftCompanyGpsLocationWatch=null,myshiftCompanyGpsWatch=null,myshiftCompanyGpsTimer=null,myshiftCompanyGpsSession=null,myshiftCompanyGpsPoints=[],myshiftCompanyGpsSequence=0,myshiftCompanyGpsLastPoint=null,myshiftCompanyGpsKm=0,myshiftCompanyGpsStartedAt=0,myshiftCompanyGpsPointQueue=Promise.resolve(),myshiftCompanyGpsFinalizationPending=false,myshiftCompanyGpsWorkspaceAudit=null;
function myshiftCompanyGpsDistance(a,b){const r=6371000,rad=v=>v*Math.PI/180,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng),x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;return 2*r*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));}
function myshiftCompanyGpsClock(ms){const n=Math.max(0,Math.floor(ms/1000));return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(v=>String(v).padStart(2,"0")).join(":");}
function myshiftCompanyGpsRender(){const tracking=myshiftCompanyGpsWatch!==null,hasSession=!!myshiftCompanyGpsSession,indicator=$("companyDriveGpsIndicator"),status=$("companyDriveGpsStatus"),start=$("companyDriveGpsStart"),stop=$("companyDriveGpsStop");if(indicator){indicator.textContent=tracking?"● RÖGZÍTÉS":hasSession?"● SZÜNETEL":"● TILTVA";indicator.classList.toggle("active",tracking);}if(start)start.disabled=tracking||myshiftCompanyGpsFinalizationPending;if(stop){stop.disabled=!hasSession;stop.textContent=myshiftCompanyGpsFinalizationPending?"↻ NAPLÓ MENTÉS ÚJRA":"■ ÚT BEFEJEZÉSE";}if($("companyDriveGpsKm"))$("companyDriveGpsKm").textContent=myshiftCompanyGpsKm.toLocaleString("hu-HU",{minimumFractionDigits:2,maximumFractionDigits:2})+" km";if($("companyDriveGpsPoints"))$("companyDriveGpsPoints").textContent=String(myshiftCompanyGpsPoints.length);if($("companyDriveGpsElapsed"))$("companyDriveGpsElapsed").textContent=hasSession?myshiftCompanyGpsClock(Date.now()-myshiftCompanyGpsStartedAt):"00:00:00";if(status&&tracking)status.textContent="A céges GPS-útvonal rögzítése folyamatban van.";else if(status&&hasSession)status.textContent="A mentett útvonal szünetel. A folytatáshoz indítsd újra a GPS-mérést.";}
function myshiftCompanyGpsInitMap(){const el=$("companyDriveGpsMap");if(!el||!window.L)return;if(!myshiftCompanyGpsMap){myshiftCompanyGpsMap=L.map(el,{zoomControl:true}).setView([47.4979,19.0402],10);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(myshiftCompanyGpsMap);myshiftCompanyGpsLine=L.polyline([],{color:"#ff304f",weight:5,opacity:.95}).addTo(myshiftCompanyGpsMap);}setTimeout(()=>myshiftCompanyGpsMap?.invalidateSize(),80);if(myshiftCompanyGpsPoints.length){myshiftCompanyGpsLine.setLatLngs(myshiftCompanyGpsPoints.map(p=>[p.lat,p.lng]));myshiftCompanyGpsMap.fitBounds(myshiftCompanyGpsLine.getBounds(),{padding:[24,24]});}if(navigator.geolocation&&window.isSecureContext&&myshiftCompanyGpsLocationWatch===null){myshiftCompanyGpsLocationWatch=navigator.geolocation.watchPosition(pos=>{const lat=pos.coords.latitude,lng=pos.coords.longitude,ll=[lat,lng];if(!myshiftCompanyGpsLocationMarker)myshiftCompanyGpsLocationMarker=L.circleMarker(ll,{radius:9,color:"#fff",weight:3,fillColor:"#2878ff",fillOpacity:1}).addTo(myshiftCompanyGpsMap).bindTooltip("Jelenlegi helyzet");else myshiftCompanyGpsLocationMarker.setLatLng(ll);if(!myshiftCompanyGpsPoints.length)myshiftCompanyGpsMap.setView(ll,16);},err=>{const status=$("companyDriveGpsStatus");if(status&&!myshiftCompanyGpsSession){const msg={1:"A térképhez engedélyezd a böngésző helyhozzáférését.",2:"A jelenlegi GPS-helyzet most nem érhető el.",3:"A helyzet lekérése időtúllépés miatt megszakadt."};status.textContent=msg[err.code]||"A jelenlegi helyzet nem érhető el."; }},{enableHighAccuracy:true,maximumAge:5000,timeout:20000});}}
async function myshiftCompanyGpsLoadPoints(id,audit=myshiftCompanyGpsWorkspaceAudit){if(audit&&!myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision))return;const {data,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_drive_gps_points").select("point_no,latitude,longitude,accuracy_m,recorded_at").eq("session_id",id).order("point_no",{ascending:true}));if(audit&&!myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision))return;if(error)throw error;myshiftCompanyGpsPoints=(data||[]).map(p=>({lat:Number(p.latitude),lng:Number(p.longitude),accuracy:Number(p.accuracy_m)||0,at:p.recorded_at}));myshiftCompanyGpsSequence=myshiftCompanyGpsPoints.length?Number(data[data.length-1].point_no):0;myshiftCompanyGpsLastPoint=myshiftCompanyGpsPoints.length?myshiftCompanyGpsPoints[myshiftCompanyGpsPoints.length-1]:null;if(myshiftCompanyGpsLine)myshiftCompanyGpsLine.setLatLngs(myshiftCompanyGpsPoints.map(p=>[p.lat,p.lng]));if(myshiftCompanyGpsPoints.length&&myshiftCompanyGpsMap){myshiftCompanyGpsMarker=L.circleMarker([myshiftCompanyGpsLastPoint.lat,myshiftCompanyGpsLastPoint.lng],{radius:7,color:"#fff",weight:3,fillColor:"#ed3448",fillOpacity:1}).addTo(myshiftCompanyGpsMap);myshiftCompanyGpsMap.fitBounds(myshiftCompanyGpsLine.getBounds(),{padding:[24,24]});}}
async function myshiftCompanyGpsFinalizeDrive(session,audit=myshiftCompanyGpsWorkspaceAudit){if(!session?.id)throw new Error("Hiányzó GPS-munkamenet.");if(!audit||!myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision))return;const start=new Date(session.started_at),end=new Date(session.ended_at||Date.now()),hh=d=>String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");const {data,error}=await myshiftSupabase.rpc("myshift_company_finalize_gps_drive",{p_session_id:session.id,p_departure_time:hh(start),p_arrival_time:hh(end)});if(!myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision))return;if(error)throw error;return data;}
async function myshiftCompanyGpsRestore(){
 if(!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 const audit={generation:myshiftCompanyWorkspaceGeneration,organizationId:myshiftCompanyOrganizationId,userId:myshiftCloudUser.id,authRevision:window.MYSHIFT_RUNTIME?.revision};
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision);
 if(!isCurrent())return;
 try{
  const fields="id,organization_id,user_id,started_at,ended_at,drive_date,km,point_count,drive_record_pending,vehicle_name,vehicle_id,project_id,project_name,status";
  // A lezárt, naplózásra váró utak helyreállítása az aktív út betöltésétől független.
  // Így egy új GPS-mérés nem halasztja el a korábbi út naplóbejegyzésének mentését.
  const pendingResult=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_drive_sessions").select(fields).eq("organization_id",audit.organizationId).eq("user_id",audit.userId).eq("status","completed").eq("drive_record_pending",true).order("ended_at",{ascending:true}).limit(20));
  if(!isCurrent())return;
  if(pendingResult.error)throw pendingResult.error;
  let recovered=0,failedPending=null,failureMessage="";
  for(const pending of pendingResult.data||[]){
   if(!isCurrent())return;
   try{await myshiftCompanyGpsFinalizeDrive(pending,audit);if(!isCurrent())return;recovered++;}
   catch(error){failedPending=pending;failureMessage=error.message||String(error);break;}
  }
  const {data,error}=await myshiftSupabase.from("organization_drive_sessions").select(fields).eq("organization_id",audit.organizationId).eq("user_id",audit.userId).eq("status","active").order("started_at",{ascending:false}).limit(1).maybeSingle();
  if(!isCurrent())return;
  if(error)throw error;
  if(data){
   myshiftCompanyGpsSession=data;
   myshiftCompanyGpsFinalizationPending=false;
   myshiftCompanyGpsStartedAt=new Date(data.started_at).getTime();
   myshiftCompanyGpsKm=Number(data.km)||0;
   myshiftCompanyGpsInitMap();
   await myshiftCompanyGpsLoadPoints(data.id,audit);
   if(!isCurrent())return;
   myshiftCompanyGpsRender();
   if($("companyDriveGpsStatus"))$("companyDriveGpsStatus").textContent="Korábbi aktív útvonal visszatöltve. A folytatáshoz indítsd újra a GPS-mérést.";
   if($("companyDriveGpsStart"))$("companyDriveGpsStart").textContent="▶ KÖVETÉS FOLYTATÁSA";
   if(recovered){await myshiftCompanyLoadDrives();if(!isCurrent())return;}
   if(failedPending&&$("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent="Egy korábban lezárt GPS-út naplómentése még nem sikerült. Az aktív útvonalat ettől függetlenül visszatöltöttük; a lezárt út helyreállítását a következő megnyitáskor újrapróbáljuk: "+failureMessage;
   else if(recovered&&$("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent=recovered+" korábban elmaradt GPS-vezetési naplóbejegyzés sikeresen helyreállítva.";
   return;
  }
  if(failedPending){
   myshiftCompanyGpsSession=failedPending;
   myshiftCompanyGpsFinalizationPending=true;
   myshiftCompanyGpsStartedAt=new Date(failedPending.started_at).getTime();
   myshiftCompanyGpsKm=Number(failedPending.km)||0;
   myshiftCompanyGpsInitMap();
   await myshiftCompanyGpsLoadPoints(failedPending.id,audit);
   if(!isCurrent())return;
   myshiftCompanyGpsRender();
   if($("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent="Egy lezárt GPS-út naplóbejegyzése még nem készült el. A „NAPLÓ MENTÉS ÚJRA” gombbal próbálkozhatsz ismét: "+failureMessage;
   return;
  }
  if(recovered){
   await myshiftCompanyLoadDrives();
   if(!isCurrent())return;
   if($("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent=recovered+" korábban elmaradt GPS-vezetési naplóbejegyzés sikeresen helyreállítva.";
  }
 }catch(error){
  if(!isCurrent())return;
  if($("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent="A mentett GPS-útvonal visszatöltése nem sikerült: "+error.message;
 }
}
async function myshiftCompanyGpsPersistPoint(pos,audit=myshiftCompanyGpsWorkspaceAudit){
 const session=myshiftCompanyGpsSession;
 if(!session||!audit||!myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision))return;
 const point={lat:pos.coords.latitude,lng:pos.coords.longitude,accuracy:pos.coords.accuracy||0,at:new Date(pos.timestamp||Date.now()).toISOString()};
 let nextKm=myshiftCompanyGpsKm;
 if(myshiftCompanyGpsLastPoint){
  const meters=myshiftCompanyGpsDistance(myshiftCompanyGpsLastPoint,point);
  if(meters<3||meters>=1000)return;
  nextKm+=meters/1000;
 }
 const nextSequence=myshiftCompanyGpsSequence+1;
 const {error}=await myshiftSupabase.from("organization_drive_gps_points").insert({session_id:session.id,organization_id:audit.organizationId,user_id:audit.userId,point_no:nextSequence,latitude:point.lat,longitude:point.lng,accuracy_m:point.accuracy,recorded_at:point.at});
 if(!myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision))return;
 if(error)throw error;
 // Csak sikeres pontmentés után frissítjük a helyi útvonalállapotot.
 // A session km és point_count mezőit az adatbázis trigger frissíti atomikusan.
 myshiftCompanyGpsSequence=nextSequence;
 myshiftCompanyGpsKm=nextKm;
 myshiftCompanyGpsLastPoint=point;
 myshiftCompanyGpsPoints.push(point);
 if(myshiftCompanyGpsLine)myshiftCompanyGpsLine.addLatLng([point.lat,point.lng]);
 if(myshiftCompanyGpsMap)myshiftCompanyGpsMap.setView([point.lat,point.lng],Math.max(myshiftCompanyGpsMap.getZoom(),15));
 if(!myshiftCompanyGpsMarker&&myshiftCompanyGpsMap)myshiftCompanyGpsMarker=L.circleMarker([point.lat,point.lng],{radius:7,color:"#fff",weight:3,fillColor:"#ed3448",fillOpacity:1}).addTo(myshiftCompanyGpsMap);
 else myshiftCompanyGpsMarker?.setLatLng([point.lat,point.lng]);
 myshiftCompanyGpsRender();
}
async function myshiftCompanyStartGpsDrive(){const audit={generation:myshiftCompanyWorkspaceGeneration,organizationId:myshiftCompanyOrganizationId,userId:myshiftCloudUser?.id,authRevision:window.MYSHIFT_RUNTIME?.revision};const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision);if(!isCurrent())return;if(!myshiftSupabase||!myshiftCloudUser||!audit.organizationId){alert("Nincs aktív céges kapcsolat.");return;}if(!navigator.geolocation){alert("Ez a böngésző nem támogatja a helymeghatározást.");return;}if(!window.isSecureContext){alert("A GPS-hez biztonságos HTTPS-kapcsolat szükséges.");return;}if(myshiftCompanyGpsWatch!==null)return;const status=$("companyDriveGpsSaveStatus");try{if(!myshiftCompanyGpsSession){const projectId=$("companyDriveGpsProject")?.value||"",projectName=$("companyDriveGpsProject")?.selectedOptions?.[0]?.textContent||"",vehicleId=$("companyDriveGpsVehicle")?.value||"",vehicle=vehicleId==="__manual__"?$("companyDriveGpsVehicleManual")?.value.trim()||"":$("companyDriveGpsVehicle")?.selectedOptions?.[0]?.textContent||"",now=new Date();const {data,error}=await myshiftSupabase.from("organization_drive_sessions").insert({organization_id:audit.organizationId,user_id:audit.userId,created_by:audit.userId,drive_date:now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0")+"-"+String(now.getDate()).padStart(2,"0"),started_at:now.toISOString(),km:0,vehicle_name:vehicle||null,vehicle_id:vehicleId&&vehicleId!=="__manual__"?vehicleId:null,project_id:projectId||null,project_name:projectId?projectName:null,status:"active"}).select("id,organization_id,user_id,started_at,ended_at,drive_date,km,point_count,drive_record_pending,vehicle_name,vehicle_id,project_id,project_name,status").single();if(!isCurrent())return;if(error)throw error;myshiftCompanyGpsWorkspaceAudit=audit;myshiftCompanyGpsSession=data;myshiftCompanyGpsFinalizationPending=false;myshiftCompanyGpsStartedAt=now.getTime();myshiftCompanyGpsKm=0;myshiftCompanyGpsPoints=[];myshiftCompanyGpsSequence=0;myshiftCompanyGpsLastPoint=null;}else{if(!myshiftCompanyGpsWorkspaceAudit||!myshiftCompanyIsCurrentWorkspace(myshiftCompanyGpsWorkspaceAudit.generation,myshiftCompanyGpsWorkspaceAudit.organizationId,myshiftCompanyGpsWorkspaceAudit.userId,myshiftCompanyGpsWorkspaceAudit.authRevision))return;myshiftCompanyGpsStartedAt=new Date(myshiftCompanyGpsSession.started_at).getTime();}if(!isCurrent())return;myshiftCompanyGpsInitMap();myshiftCompanyGpsRender();myshiftCompanyGpsWatch=navigator.geolocation.watchPosition(pos=>{myshiftCompanyGpsPointQueue=myshiftCompanyGpsPointQueue.then(()=>myshiftCompanyGpsPersistPoint(pos,audit)).catch(error=>{const target=$("companyDriveGpsSaveStatus");if(target)target.textContent="GPS-pont mentési hiba: "+error.message;});},err=>{const messages={1:"A helymeghatározási engedélyt megtagadtad.",2:"A GPS-helyzet most nem érhető el.",3:"A GPS-helyzet lekérése időtúllépés miatt megszakadt."};if($("companyDriveGpsStatus"))$("companyDriveGpsStatus").textContent=messages[err.code]||"GPS-hiba történt.";if(err.code===1)void myshiftCompanyStopGpsDrive(true);},{enableHighAccuracy:true,maximumAge:2000,timeout:20000});if(myshiftCompanyGpsTimer)clearInterval(myshiftCompanyGpsTimer);myshiftCompanyGpsTimer=setInterval(myshiftCompanyGpsRender,1000);if(!isCurrent())return;if(status)status.textContent="A GPS-mérés aktív; az útvonalpontok a céges adatbázisba mentődnek.";}catch(error){if(!isCurrent())return;if(status)status.textContent="A GPS indítása nem sikerült: "+error.message;myshiftCompanyGpsRender();}}
async function myshiftCompanyStopGpsDrive(cancelled=false){
 const audit=myshiftCompanyGpsWorkspaceAudit,isCurrent=()=>!!audit&&myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision);
 if(myshiftCompanyGpsWatch!==null){navigator.geolocation.clearWatch(myshiftCompanyGpsWatch);myshiftCompanyGpsWatch=null;}
 if(myshiftCompanyGpsTimer){clearInterval(myshiftCompanyGpsTimer);myshiftCompanyGpsTimer=null;}
 await myshiftCompanyGpsPointQueue;
 if(!isCurrent())return;
 if(!myshiftCompanyGpsSession){myshiftCompanyGpsRender();return;}
 const session=myshiftCompanyGpsSession;
 if(session.status!=="completed"){
  const endedAt=new Date().toISOString(),hasPoints=myshiftCompanyGpsPoints.length>0;
  const {error}=await myshiftSupabase.from("organization_drive_sessions").update({status:cancelled?"cancelled":"completed",ended_at:endedAt,drive_record_pending:!cancelled&&hasPoints,updated_at:endedAt}) .eq("id",session.id).eq("organization_id",audit.organizationId).eq("user_id",audit.userId);
  if(!isCurrent())return;
  if(error){if($("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent="Az út lezárása nem sikerült: "+error.message;return;}
  session.status=cancelled?"cancelled":"completed";session.ended_at=endedAt;session.drive_record_pending=!cancelled&&hasPoints;
 }
 if(cancelled){myshiftCompanyGpsSession=null;myshiftCompanyGpsFinalizationPending=false;myshiftCompanyGpsRender();if($("companyDriveGpsStatus"))$("companyDriveGpsStatus").textContent="A GPS-követés megszakítva.";if($("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent="A GPS-mérés megszakadt; a korábban mentett pontok megmaradtak.";myshiftCompanyGpsWorkspaceAudit=null;await myshiftCompanyLoadDrives();if(!isCurrent())return;return;}
 if(!session.drive_record_pending){myshiftCompanyGpsSession=null;myshiftCompanyGpsFinalizationPending=false;myshiftCompanyGpsWorkspaceAudit=null;myshiftCompanyGpsRender();if($("companyDriveGpsStatus"))$("companyDriveGpsStatus").textContent="A GPS-mérés lezárult.";if($("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent="A GPS-mérés lezárult, de nem érkezett GPS-pont, ezért vezetési naplóbejegyzés nem készült.";await myshiftCompanyLoadDrives();if(!isCurrent())return;return;}
 myshiftCompanyGpsFinalizationPending=true;myshiftCompanyGpsRender();
 try{await myshiftCompanyGpsFinalizeDrive(session,audit);if(!isCurrent())return;myshiftCompanyGpsFinalizationPending=false;myshiftCompanyGpsSession=null;myshiftCompanyGpsWorkspaceAudit=null;if($("companyDriveGpsStatus"))$("companyDriveGpsStatus").textContent="Az útvonal mentése befejeződött.";await myshiftCompanyLoadDrives();if(!isCurrent())return;if($("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent="A céges GPS-útvonal és a vezetési naplóbejegyzés sikeresen elmentve.";}
 catch(error){if(!isCurrent())return;if($("companyDriveGpsSaveStatus"))$("companyDriveGpsSaveStatus").textContent="A GPS-pontok megmaradtak, de a vezetési napló mentése nem sikerült. A „NAPLÓ MENTÉS ÚJRA” gombbal biztonságosan próbálkozhatsz: "+error.message;}
 myshiftCompanyGpsRender();
}


/* MYSHIFT Céges – szervezeti járműpark */
let myshiftCompanyVehicles=[];
function myshiftCompanyCanManageVehicles(){const m=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId);return !!m&&m.status==="active"&&(m.role==="company_owner"||m.permissions?.company_owner===true||["admin","company_admin"].includes(m.role));}

let myshiftCompanyPendingInspectionAlerts=[];
function myshiftCompanyInspectionStage(days){
 if(days<=1)return 1;
 if(days<=7)return 7;
 if(days<=14)return 14;
 return 0;
}
async function myshiftCompanyLoadInspectionExpiryDashboard(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);

 const host=$("companyInspectionExpiryList");
 if(!host||!myshiftSupabase||!myshiftCompanyOrganizationId)return;
 if(!myshiftCompanyCanViewInspectionDashboard()){host.textContent="Ehhez a nézethez cégvezetői vagy céges rendszergazdai jogosultság szükséges.";return;}
 host.innerHTML='<div class="company-audit-empty">Műszaki adatok betöltése…</div>';
 const {data,error}=await myshiftSupabase.from("organization_vehicles")
  .select("id,plate,make,model,display_name,is_active,inspection_expiry_date")
  .eq("organization_id",myshiftCompanyOrganizationId).eq("is_active",true);if(!isCurrent())return;
 if(error){host.textContent="A műszaki lejáratok betöltése nem sikerült: "+error.message;return;}
 const vehicles=(data||[]).filter(v=>v.inspection_expiry_date).map(v=>({...v,days:myshiftCompanyInspectionDaysLeft(v)})).sort((a,b)=>a.days-b.days);
 const expired=vehicles.filter(v=>v.days<0).length;
 const upcoming=vehicles.filter(v=>v.days>=0&&v.days<=14).length;
 $("companyInspectionExpiredCount").textContent=String(expired);
 $("companyInspectionUpcomingCount").textContent=String(upcoming);
 $("companyInspectionTrackedCount").textContent=String(vehicles.length);
 host.replaceChildren();
 if(!vehicles.length){host.innerHTML='<div class="company-audit-empty">Még nincs műszaki lejárati dátum megadva egyetlen aktív járműhöz sem.</div>';return;}
 vehicles.forEach(v=>{
  const card=document.createElement("article");card.className="drive-record-card";
  const title=document.createElement("strong");title.textContent=[v.plate,v.make,v.model].filter(Boolean).join(" · ");card.appendChild(title);
  const date=document.createElement("p");date.className="drive-record-note";date.textContent="Műszaki vizsga lejárata: "+new Date(v.inspection_expiry_date+"T00:00:00").toLocaleDateString("hu-HU");card.appendChild(date);
  const status=document.createElement("div");status.className="inspection-expiry-status";
  if(v.days<0){status.classList.add("is-expired");status.textContent="Műszaki lejárt "+Math.abs(v.days)+" napja";}
  else if(v.days<=14){status.classList.add("is-upcoming");status.textContent=v.days===0?"Ma jár le a műszaki":v.days+" napon belül lejár";}
  else{status.classList.add("is-normal");status.textContent=v.days+" nap van hátra";}
  card.appendChild(status);
  const edit=document.createElement("button");edit.type="button";edit.className="secondary";edit.textContent="Jármű megnyitása a GARAGE-ban";
  edit.addEventListener("click",()=>showPage("garage"));card.appendChild(edit);
  host.appendChild(card);
 });
}
async function myshiftCompanyCheckInspectionAlerts(){
 if(window.MYSHIFT_APP_KIND==="sajat")return;
 const audit={generation:myshiftCompanyWorkspaceGeneration,organizationId:myshiftCompanyOrganizationId,userId:myshiftCloudUser?.id,authRevision:window.MYSHIFT_RUNTIME?.revision},isCurrent=()=>myshiftCompanyIsCurrentWorkspace(audit.generation,audit.organizationId,audit.userId,audit.authRevision);
 const org=audit.organizationId;if(!isCurrent()||!org||!audit.userId||!myshiftSupabase)return;
 const m=myshiftCompanyMemberships.find(x=>x.organization_id===org&&x.status==="active");
 if(!(m?.role==="company_owner"||m?.permissions?.company_owner===true||["admin","company_admin"].includes(m?.role)))return;
 const {data:vehicles,error}=await myshiftSupabase.from("organization_vehicles").select("id,plate,inspection_expiry_date").eq("organization_id",org).eq("is_active",true).not("inspection_expiry_date","is",null);
 if(!isCurrent())return;if(error)return console.warn("Műszaki értesítés:",error.message);
 const {data:members,error:memberError}=await myshiftSupabase.from("organization_members").select("user_id,role,permissions,status").eq("organization_id",org).eq("status","active");
 if(!isCurrent())return;if(memberError)return console.warn("Értesítési címzettek:",memberError.message);
 const recipients=(members||[]).filter(x=>["company_owner","company_admin","admin"].includes(x.role)||x.permissions?.company_owner===true).map(x=>x.user_id),rows=[];
 (vehicles||[]).forEach(v=>{const days=myshiftCompanyInspectionDaysLeft(v),stage=myshiftCompanyInspectionStage(days);if(!stage)return;
 const title=days<0?"Lejárt műszaki vizsga":days===0?"Ma lejár a műszaki vizsga":"Közeleg a műszaki vizsga lejárata";
 const body=(v.plate||"Céges jármű")+" – "+(days<0?"A műszaki vizsga "+Math.abs(days)+" napja lejárt.":days===0?"A műszaki vizsga ma jár le.":days+" nap múlva lejár a műszaki vizsga.");
 recipients.forEach(user=>rows.push({organization_id:org,recipient_user_id:user,notification_type:"vehicle_inspection",title,body,source_key:"inspection:"+v.id+":"+v.inspection_expiry_date+":"+stage,entity_type:"vehicle",entity_id:v.id,metadata:{plate:v.plate||"",expiry_date:v.inspection_expiry_date,days_remaining:days,stage}}));
 });
 if(rows.length){const {error:e}=await myshiftSupabase.rpc("myshift_company_create_notifications",{p_notifications:rows});if(!isCurrent())return;if(e)console.warn("Értesítések mentése:",e.message);}
 if(!isCurrent())return;await myshiftCompanyRefreshNotificationBadge();
}
async function myshiftCompanyRefreshNotificationBadge(){
 if(window.MYSHIFT_APP_KIND==="sajat")return;
 const el=$("companyNotificationBadge"),org=myshiftCompanyOrganizationId,user=myshiftCloudUser?.id;
 if(!org||!user||!myshiftSupabase)return;
 const {count,error}=await myshiftSupabase.from("organization_notifications").select("id",{count:"exact",head:true}).eq("organization_id",org).eq("recipient_user_id",user).is("read_at",null);
 if(error){if(el)el.classList.add("hidden");return;}
 const next=Number(count)||0;
 if(el){
  el.textContent=next?next+" olvasatlan értesítés":"";
  el.classList.toggle("hidden",!(next>0));
 }
 if(!window.myshiftCompanyNotificationPoll){
  window.myshiftCompanyNotificationPoll=window.setInterval(()=>{
   if(myshiftCurrentWorkspace()==="company"&&myshiftCompanyOrganizationId&&myshiftCloudUser?.id)void myshiftCompanyRefreshNotificationBadge();
  },30000);
 }
}
function myshiftCompanyOpenNotifications(){
 if(myshiftCurrentWorkspace()!=="company")return;
 myshiftCompanyShowPage("notifications");
}
function myshiftCompanyNotificationCategory(x){
 const type=String(x.notification_type||"").toLowerCase(),entity=String(x.entity_type||"").toLowerCase();
 if(entity==="vehicle"||type.includes("vehicle")||type.includes("inspection"))return "vehicle";
 if(type.includes("approval")||entity.includes("approval")||type.includes("invitation")||type.includes("company")||entity==="invitation")return "approval";
 if(type.includes("shift")||entity==="shift"||type.includes("schedule")||entity==="schedule"||type.includes("work")||type.includes("time")||entity.includes("work")||entity.includes("time"))return "work";
 return "other";
}
function myshiftCompanySetNotificationFilter(filter){
 window.myshiftCompanyNotificationFilter=["all","vehicle","work","approval"].includes(filter)?filter:"all";
 document.querySelectorAll("[data-notification-filter]").forEach(button=>button.classList.toggle("is-active",button.dataset.notificationFilter===window.myshiftCompanyNotificationFilter));
 void myshiftCompanyLoadNotifications();
}
async function myshiftCompanyLoadNotifications(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,userId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,userId,authRevision);

 if(window.MYSHIFT_APP_KIND==="sajat")return;
 const host=$("companyNotificationList"),sum=$("companyNotificationSummary"),org=myshiftCompanyOrganizationId,user=myshiftCloudUser?.id;if(!host||!org||!user||!myshiftSupabase)return;
 host.innerHTML='<div class="company-audit-empty">Értesítések betöltése…</div>';
 const {data,error}=await myshiftSupabase.from("organization_notifications").select("id,title,body,notification_type,entity_type,entity_id,metadata,created_at,read_at").eq("organization_id",org).eq("recipient_user_id",user).order("created_at",{ascending:false}).limit(100);if(!isCurrent())return;
 if(error){host.textContent="Betöltési hiba: "+error.message;return;}
 const items=data||[],filter=window.myshiftCompanyNotificationFilter||"all",visible=filter==="all"?items:items.filter(x=>myshiftCompanyNotificationCategory(x)===filter),unread=visible.filter(x=>!x.read_at).length;
 document.querySelectorAll("[data-notification-filter]").forEach(button=>button.classList.toggle("is-active",button.dataset.notificationFilter===filter));
 if(sum)sum.textContent=visible.length+" értesítés ebben a nézetben · "+unread+" olvasatlan";
 const all=$("companyNotificationMarkAll");if(all)all.disabled=!items.some(x=>!x.read_at);
 if(!items.length){host.innerHTML='<div class="company-audit-empty">Még nincs céges értesítés.</div>';await myshiftCompanyRefreshNotificationBadge();return;}
 if(!visible.length){host.innerHTML='<div class="company-audit-empty">Ebben a kategóriában még nincs értesítés.</div>';await myshiftCompanyRefreshNotificationBadge();return;}
 host.replaceChildren();
 visible.forEach(x=>{const card=document.createElement("article");card.className="company-notification-item "+(x.read_at?"is-read":"is-unread");const title=document.createElement("strong");title.textContent=x.title;const body=document.createElement("p");body.textContent=x.body;const foot=document.createElement("div");foot.className="company-notification-foot";const time=document.createElement("time");time.dateTime=x.created_at;time.textContent=new Date(x.created_at).toLocaleString("hu-HU");foot.append(time);if(!x.read_at){const btn=document.createElement("button");btn.className="secondary";btn.type="button";btn.textContent="Olvasottnak jelölés";btn.onclick=()=>myshiftCompanyMarkNotificationRead(x.id);foot.append(btn);}const deleteBtn=document.createElement("button");deleteBtn.className="danger";deleteBtn.type="button";deleteBtn.textContent="Törlés";deleteBtn.onclick=()=>myshiftCompanyDeleteNotification(x.id);foot.append(deleteBtn);if(x.entity_type==="vehicle"){const btn=document.createElement("button");btn.className="secondary";btn.type="button";btn.textContent="GARAGE";btn.onclick=()=>myshiftCompanyShowPage("garage");foot.append(btn);}else if(x.entity_type==="shift"){const btn=document.createElement("button");btn.className="secondary";btn.type="button";btn.textContent="Műszakbeosztás megnyitása";btn.onclick=async()=>{if(!x.read_at)await myshiftCompanyMarkNotificationRead(x.id);myshiftCompanyShowPage("schedule");};foot.append(btn);}else if(x.entity_type==="invitation"){const btn=document.createElement("button");btn.className="secondary";btn.type="button";btn.textContent="Munkatársak megnyitása";btn.onclick=async()=>{if(!x.read_at)await myshiftCompanyMarkNotificationRead(x.id);myshiftCompanyShowPage("employees");};foot.append(btn);}else if(x.entity_type==="approval"){const btn=document.createElement("button");btn.className="secondary";btn.type="button";btn.textContent=x.notification_type==="work_approval_pending"?"Jóváhagyás megnyitása":"Naptár megnyitása";btn.onclick=async()=>{if(!x.read_at)await myshiftCompanyMarkNotificationRead(x.id);if(x.notification_type==="work_approval_pending"){myshiftCompanyShowPage("home");return;}const date=String(x.metadata?.work_date||"");if(/^\d{4}-\d{2}-\d{2}$/.test(date)){myshiftCompanyCalendarSelectedDate=date;myshiftCompanyCalendarMonth=new Date(Number(date.slice(0,4)),Number(date.slice(5,7))-1,1);}myshiftCompanyShowPage("calendar");};foot.append(btn);}card.append(title,body,foot);host.append(card);});await myshiftCompanyRefreshNotificationBadge();
}
async function myshiftCompanyMarkNotificationRead(id){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;const {error}=await myshiftSupabase.from("organization_notifications").update({read_at:new Date().toISOString()}).eq("id",id).eq("organization_id",organizationId).eq("recipient_user_id",myshiftCloudUser.id).is("read_at",null);if(!isCurrent())return;if(error){alert(error.message);return;}
  await myshiftCompanyLoadNotifications();
  if(!isCurrent())return;}
async function myshiftCompanyMarkAllNotificationsRead(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;const {error}=await myshiftSupabase.from("organization_notifications").update({read_at:new Date().toISOString()}).eq("organization_id",organizationId).eq("recipient_user_id",myshiftCloudUser.id).is("read_at",null);if(!isCurrent())return;if(error){alert(error.message);return;}
  await myshiftCompanyLoadNotifications();
  if(!isCurrent())return;}
async function myshiftCompanyDeleteNotification(id){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;if(!id||!myshiftSupabase||!organizationId||!myshiftCloudUser?.id)return;if(!confirm("Biztosan törlöd ezt az értesítést? A művelet nem vonható vissza."))return;const {data,error}=await myshiftSupabase.rpc("myshift_company_delete_notification",{p_notification_id:id});if(!isCurrent())return;if(error){alert("Az értesítés törlése nem sikerült: "+error.message);return;}if(data!==true){alert("Az értesítés nem törölhető vagy már nem található.");return;}await myshiftCompanyLoadNotifications();
  if(!isCurrent())return;}
async function myshiftCompanyDeleteReadNotifications(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;if(!myshiftSupabase||!organizationId||!myshiftCloudUser?.id)return;if(!confirm("Biztosan törlöd az összes olvasott értesítést? Az olvasatlan értesítések megmaradnak."))return;const {data,error}=await myshiftSupabase.rpc("myshift_company_delete_read_notifications");if(!isCurrent())return;if(error){alert("Az olvasott értesítések törlése nem sikerült: "+error.message);return;}
  if(!isCurrent())return;alert((Number(data)||0)+" olvasott értesítés törölve.");await myshiftCompanyLoadNotifications();
  if(!isCurrent())return;}
function myshiftCompanyDismissInspectionAlerts(){myshiftCompanyPendingInspectionAlerts=[];$("myshiftCompanyInspectionModal")?.classList.remove("open");void myshiftCompanyLoadNotifications();}

function myshiftCompanyInspectionDaysLeft(v){if(!v.inspection_expiry_date)return null;const parts=String(v.inspection_expiry_date).split("-").map(Number);if(parts.length!==3||parts.some(n=>!Number.isFinite(n)))return null;const expiry=Date.UTC(parts[0],parts[1]-1,parts[2]);const now=new Date(),today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate());return Math.round((expiry-today)/86400000);}
function myshiftCompanyInspectionWarning(v){const days=myshiftCompanyInspectionDaysLeft(v);return days!==null&&days<=14;}
async function myshiftCompanyLoadVehicles(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 const host=$("companyVehicleList");if(!host||!myshiftSupabase||!myshiftCompanyOrganizationId)return;
 host.innerHTML='<div class="company-audit-empty">Járművek betöltése…</div>';
 const {data:membership,error:membershipError}=await myshiftSupabase.from("organization_members").select("role,permissions,status").eq("organization_id",myshiftCompanyOrganizationId).eq("user_id",myshiftCloudUser.id).eq("status","active").maybeSingle();
 if(!isCurrent())return;
 if(membershipError||!membership){host.textContent="Nincs aktív céges tagság.";return;}
 const canManage=membership.status==="active"&&(membership.role==="company_owner"||membership.permissions?.company_owner===true||["admin","company_admin"].includes(membership.role));
 const canReceiveInspectionAlert=canManage;
 let query=myshiftSupabase.from("organization_vehicles").select("id,plate,make,model,display_name,note,is_active,current_odometer_km,next_service_odometer_km,inspection_expiry_date,created_at").eq("organization_id",myshiftCompanyOrganizationId).order("plate",{ascending:true});
 if(!canManage)query=query.eq("is_active",true);
 const {data,error}=await query;
 if(!isCurrent())return;
 if(error){host.textContent="A járműpark nem tölthető be: "+error.message;return;}
 myshiftCompanyVehicles=data||[];
 const inspectionWarnings=myshiftCompanyVehicles.filter(myshiftCompanyInspectionWarning);
 $("companyVehicleTotal").textContent=String(myshiftCompanyVehicles.length);
 $("companyVehicleServiceDue").textContent=String(inspectionWarnings.length);
 myshiftCompanyRenderVehicleOptions();host.replaceChildren();
 if(!myshiftCompanyVehicles.length){host.textContent="Még nincs céges jármű rögzítve.";return;}
 myshiftCompanyVehicles.forEach(v=>{
  const card=document.createElement("article");card.className="drive-record-card";
  const title=document.createElement("strong");title.textContent=[v.plate,v.make,v.model].filter(Boolean).join(" · ");card.appendChild(title);
  const detail=document.createElement("p");detail.className="drive-record-note";detail.textContent=[v.display_name,v.note].filter(Boolean).join(" — ")||"Nincs további adat";card.appendChild(detail);
  const state=document.createElement("p");state.className="drive-record-note";state.textContent=v.is_active?"Aktív":"Inaktív";card.appendChild(state);
  const odo=document.createElement("p");odo.className="drive-record-note";odo.textContent="Jelenlegi kilométeróra-állás: "+(v.current_odometer_km==null?"Nincs megadva":Number(v.current_odometer_km).toLocaleString("hu-HU")+" km");card.appendChild(odo);
  const serviceKm=document.createElement("p");serviceKm.className="drive-record-note";serviceKm.textContent="Következő szerviz kilométeróra-állása: "+(v.next_service_odometer_km==null?"Nincs megadva":Number(v.next_service_odometer_km).toLocaleString("hu-HU")+" km");card.appendChild(serviceKm);
  const expiry=document.createElement("p");expiry.className="drive-record-note";expiry.textContent="Műszaki vizsga lejárata: "+(v.inspection_expiry_date?new Date(v.inspection_expiry_date+"T00:00:00").toLocaleDateString("hu-HU"):"Nincs megadva");card.appendChild(expiry);
  if(myshiftCompanyInspectionWarning(v)){
   const warning=document.createElement("p");warning.className="drive-record-note";warning.style.color="#ff526f";warning.style.fontWeight="800";
   const days=myshiftCompanyInspectionDaysLeft(v);
   warning.textContent=days<0?"Műszaki vizsga lejárt":days===0?"Ma lejár a műszaki vizsga":"Közeleg a műszaki vizsga lejárata";
   card.appendChild(warning);
  }
  const detailButton=document.createElement("button");detailButton.type="button";detailButton.className="secondary";detailButton.textContent="Adatlap és vezetési előzmények";detailButton.setAttribute("aria-expanded","false");card.appendChild(detailButton);
  const historyPanel=document.createElement("div");historyPanel.className="company-vehicle-detail hidden";historyPanel.setAttribute("aria-live","polite");card.appendChild(historyPanel);
  detailButton.addEventListener("click",()=>{const opening=historyPanel.classList.contains("hidden");historyPanel.classList.toggle("hidden",!opening);detailButton.setAttribute("aria-expanded",String(opening));detailButton.textContent=opening?"Adatlap bezárása":"Adatlap és vezetési előzmények";if(opening&&!historyPanel.dataset.loaded)void myshiftCompanyLoadVehicleHistory(v,historyPanel);});
  if(canManage){
   const actions=document.createElement("div");actions.className="drive-record-actions";
   const edit=document.createElement("button");edit.type="button";edit.className="secondary";edit.textContent="Szerkesztés";edit.addEventListener("click",()=>myshiftCompanyEditVehicle(v.id));
   const toggle=document.createElement("button");toggle.type="button";toggle.className="secondary";toggle.textContent=v.is_active?"Inaktiválás":"Aktiválás";toggle.addEventListener("click",()=>void myshiftCompanyToggleVehicle(v.id,!v.is_active));
   const remove=document.createElement("button");remove.type="button";remove.className="secondary";remove.textContent="Törlés";remove.style.color="#ff7185";remove.addEventListener("click",()=>void myshiftCompanyDeleteVehicle(v.id));
   actions.append(edit,toggle,remove);card.appendChild(actions);
  }
  host.appendChild(card);
 });
 $("companyVehicleForm").classList.toggle("hidden",!canManage);
}
function myshiftCompanyRenderVehicleOptions(){const opts=myshiftCompanyVehicles.filter(v=>v.is_active).map(v=>({value:v.id,label:[v.plate,v.make,v.model].filter(Boolean).join(" · ")}));[["companyDriveVehicle","companyDriveVehicleManual"],["companyDriveGpsVehicle","companyDriveGpsVehicleManual"]].forEach(([id,manualId])=>{const select=$(id);if(!select)return;const previous=select.value;select.replaceChildren(new Option("Jármű kiválasztása",""));opts.forEach(o=>select.add(new Option(o.label,o.value)));select.add(new Option("Egyéb jármű – kézi megadás","__manual__"));if(opts.some(o=>o.value===previous)||previous==="__manual__")select.value=previous;const manual=$(manualId);if(manual)manual.classList.toggle("hidden",select.value!=="__manual__");select.onchange=()=>{if(manual)manual.classList.toggle("hidden",select.value!=="__manual__");};});}
function myshiftCompanyResetVehicleForm(){const form=$("companyVehicleForm");if(!form)return;form.reset();$("companyVehicleId").value="";$("companyVehicleFormTitle").textContent="Új céges jármű";$("companyVehicleIsActive").checked=true;$("companyVehicleStatus").textContent="";}
function myshiftCompanyEditVehicle(id){const v=myshiftCompanyVehicles.find(x=>x.id===id);if(!v)return;$("companyVehicleId").value=v.id;$("companyVehiclePlate").value=v.plate||"";$("companyVehicleMake").value=v.make||"";$("companyVehicleModel").value=v.model||"";$("companyVehicleName").value=v.display_name||"";$("companyVehicleOdometer").value=v.current_odometer_km??"";$("companyVehicleNextServiceKm").value=v.next_service_odometer_km??"";$("companyVehicleInspectionExpiryDate").value=v.inspection_expiry_date||"";$("companyVehicleNote").value=v.note||"";$("companyVehicleIsActive").checked=!!v.is_active;$("companyVehicleFormTitle").textContent="Céges jármű szerkesztése";$("companyVehicleStatus").textContent="";$("companyVehicleForm").scrollIntoView({block:"start",behavior:"auto"});}
async function myshiftCompanySaveVehicle(event){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 event.preventDefault();if(!isCurrent())return;const status=$("companyVehicleStatus");if(!myshiftCompanyCanManageVehicles()){status.textContent="A járműpark kezeléséhez cégvezetői vagy céges rendszergazdai jogosultság szükséges.";return;}const id=$("companyVehicleId").value,plate=$("companyVehiclePlate").value.trim().toUpperCase(),make=$("companyVehicleMake").value.trim(),model=$("companyVehicleModel").value.trim(),display_name=$("companyVehicleName").value.trim(),note=$("companyVehicleNote").value.trim(),is_active=$("companyVehicleIsActive").checked,odometerRaw=$("companyVehicleOdometer").value,nextServiceKmRaw=$("companyVehicleNextServiceKm").value,inspectionExpiryDate=$("companyVehicleInspectionExpiryDate").value;if(!plate||!make){status.textContent="A rendszám és a márka megadása kötelező.";return;}const current_odometer_km=odometerRaw===""?null:Number(odometerRaw),next_service_odometer_km=nextServiceKmRaw===""?null:Number(nextServiceKmRaw);if((current_odometer_km!==null&&(!Number.isSafeInteger(current_odometer_km)||current_odometer_km<0))||(next_service_odometer_km!==null&&(!Number.isSafeInteger(next_service_odometer_km)||next_service_odometer_km<0))){status.textContent="A kilométeróra-állásokat nulla vagy pozitív egész kilométerben add meg.";return;}const payload={organization_id:myshiftCompanyOrganizationId,plate,make,model:model||null,display_name:display_name||null,note:note||null,is_active,current_odometer_km,next_service_odometer_km,inspection_expiry_date:inspectionExpiryDate||null};const q=id?myshiftSupabase.from("organization_vehicles").update(payload).eq("id",id).eq("organization_id",myshiftCompanyOrganizationId):myshiftSupabase.from("organization_vehicles").insert({...payload,created_by:myshiftCloudUser.id});const {error}=await q;
 if(!isCurrent())return;if(error){status.textContent="Mentési hiba: "+error.message;return;}myshiftCompanyResetVehicleForm();status.textContent="A céges jármű mentése sikerült.";await myshiftCompanyLoadVehicles();}

async function myshiftCompanyLoadVehicleHistory(vehicle,host){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 host.replaceChildren();host.dataset.loaded="loading";
 const loading=document.createElement("p");loading.className="drive-record-note";loading.textContent="A jármű előzményeinek betöltése…";host.appendChild(loading);
 try{
  const {data,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_drives").select("id,user_id,drive_date,km,departure_time,arrival_time,vehicle_name,project_name,route_note").eq("organization_id",myshiftCompanyOrganizationId).eq("vehicle_id",vehicle.id).order("drive_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:true}));
 if(!isCurrent())return;
  if(error)throw error;
  let members=myshiftCompanyCalendarMembersOrganizationId===myshiftCompanyOrganizationId?myshiftCompanyCalendarMembers:[];
  if(!members.length){
   // A jogosultsági kör RPC a csoportvezetőnek kizárólag a saját csoportját adja vissza.
   // Nem használjuk a teljes munkacsoport-listázót, amely vezetői/adminisztrációs célú.
   const result=await myshiftSupabase.rpc("myshift_company_work_scope_members",{p_organization_id:myshiftCompanyOrganizationId});
 if(!isCurrent())return;
   if(!result.error&&Array.isArray(result.data?.members)){
    members=result.data.members.map(x=>({...x,name:x.name||"Munkatárs"}));
   }
  }
  const names=new Map(members.map(x=>[x.user_id,(x.name||"Munkatárs")+(x.status&&x.status!=="active"?" (korábbi munkatárs)":"")]));
  if(myshiftCloudUser?.id&&!names.has(myshiftCloudUser.id))names.set(myshiftCloudUser.id,myshiftCloudUser.user_metadata?.full_name||myshiftCloudUser.user_metadata?.name||myshiftCloudUser.email||"Saját bejegyzés");
  host.replaceChildren();host.dataset.loaded="true";
  const heading=document.createElement("strong");heading.textContent="Vezetési előzmények";host.appendChild(heading);
  const rows=data||[],total=rows.reduce((sum,row)=>sum+Number(row.km||0),0);
  const summary=document.createElement("p");summary.className="drive-record-note";summary.textContent=rows.length+" rögzített út · "+total.toLocaleString("hu-HU",{maximumFractionDigits:1})+" km összesen";host.appendChild(summary);
  if(!rows.length){const empty=document.createElement("p");empty.className="drive-record-note";empty.textContent="Ehhez a járműhöz még nincs rögzített vezetési bejegyzés.";host.appendChild(empty);return;}
  rows.forEach(row=>{
   const item=document.createElement("div");item.className="company-vehicle-history-item";
   const top=document.createElement("div");top.className="drive-record-head";
   const date=document.createElement("strong");date.textContent=new Date(row.drive_date+"T12:00:00").toLocaleDateString("hu-HU",{year:"numeric",month:"short",day:"numeric"});
   const km=document.createElement("strong");km.textContent=Number(row.km||0).toLocaleString("hu-HU",{maximumFractionDigits:1})+" km";top.append(date,km);item.appendChild(top);
   const driver=document.createElement("p");driver.className="drive-record-note";driver.textContent="Vezette: "+(names.get(row.user_id)||"Munkatárs");item.appendChild(driver);
   const times=document.createElement("p");times.className="drive-record-note";times.textContent=(row.departure_time||"—")+" → "+(row.arrival_time||"—");item.appendChild(times);
   if(row.project_name){const project=document.createElement("p");project.className="drive-record-note";project.textContent="Projekt: "+row.project_name;item.appendChild(project);}
   if(row.route_note){const note=document.createElement("p");note.className="drive-record-note";note.textContent=row.route_note;item.appendChild(note);}
   host.appendChild(item);
  });
 }catch(error){if(!isCurrent())return;host.replaceChildren();host.dataset.loaded="";const message=document.createElement("p");message.className="drive-record-note";message.textContent="Az előzmények betöltése nem sikerült: "+(error.message||"Ismeretlen hiba");host.appendChild(message);}
}
async function myshiftCompanyToggleVehicle(id,is_active){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;if(!myshiftCompanyCanManageVehicles())return;const {error}=await myshiftSupabase.from("organization_vehicles").update({is_active}).eq("id",id).eq("organization_id",myshiftCompanyOrganizationId);
 if(!isCurrent())return;if(error){$("companyVehicleStatus").textContent="Állapotmódosítási hiba: "+error.message;return;}await myshiftCompanyLoadVehicles();}
async function myshiftCompanyDeleteVehicle(id){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!myshiftCompanyCanManageVehicles())return;
 const vehicle=myshiftCompanyVehicles.find(v=>v.id===id);
 if(!vehicle)return;
 const label=[vehicle.plate,vehicle.make,vehicle.model].filter(Boolean).join(" · ");
 if(!confirm("Biztosan törlöd ezt a járművet?\n\n"+label+"\n\nA járműhöz kapcsolódó vezetési naplókat és GPS-útvonalakat a rendszer megőrzi, csak a járműkapcsolat szűnik meg."))return;
 const status=$("companyVehicleStatus");
 const {data,error}=await myshiftSupabase.from("organization_vehicles").delete().eq("id",id).eq("organization_id",myshiftCompanyOrganizationId).select("id").maybeSingle();
 if(!isCurrent())return;
 if(error){if(status)status.textContent="Törlési hiba: "+error.message;return;}
 if(!data){if(status)status.textContent="A jármű nem törölhető: nincs megfelelő jogosultság vagy a jármű már nem található.";return;}
 if($("companyVehicleId").value===id)myshiftCompanyResetVehicleForm();
 if(status)status.textContent="A jármű törlése sikerült.";
 await myshiftCompanyLoadVehicles();
}


let myshiftCompanyEmployeeSelectedUserId="";
async function myshiftCompanyLoadEmployeeProfile(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 const host=$("companyEmployeeProfileContent"),select=$("companyEmployeeMemberSelect"),monthInput=$("companyEmployeeMonth");
 if(!isCurrent()||!host||!select||!monthInput||!organizationId||!myshiftSupabase||!myshiftCloudUser)return;
 host.innerHTML='<div class="company-audit-empty">Munkatársi adatok betöltése…</div>';
 await myshiftCompanyLoadCalendarMembers();
 if(!isCurrent())return;
 const members=Array.isArray(myshiftCompanyCalendarMembers)?myshiftCompanyCalendarMembers:[];
 if(!members.length){host.innerHTML='<div class="company-audit-empty">Nincs megjeleníthető munkatárs.</div>';return;}
 select.innerHTML=members.map(member=>'<option value="'+myshiftCompanyEscape(member.user_id)+'">'+myshiftCompanyEscape(member.name||member.email||"Munkatárs")+(member.user_id===myshiftCloudUser.id?" · Saját adatlap":"")+'</option>').join("");
 if(!members.some(member=>member.user_id===myshiftCompanyEmployeeSelectedUserId))myshiftCompanyEmployeeSelectedUserId=myshiftCloudUser.id;
 if(!members.some(member=>member.user_id===myshiftCompanyEmployeeSelectedUserId))myshiftCompanyEmployeeSelectedUserId=members[0].user_id;
 select.value=myshiftCompanyEmployeeSelectedUserId;
 const now=new Date(),defaultMonth=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0");
 if(!/^\d{4}-\d{2}$/.test(monthInput.value||""))monthInput.value=defaultMonth;
 const [year,month]=monthInput.value.split("-").map(Number),from=monthInput.value+"-01",to=new Date(year,month,0).getFullYear()+"-"+String(new Date(year,month,0).getMonth()+1).padStart(2,"0")+"-"+String(new Date(year,month,0).getDate()).padStart(2,"0");
 const userId=select.value,member=members.find(item=>item.user_id===userId);
 if(!member){host.innerHTML='<div class="company-audit-empty">Ehhez a munkatárshoz nincs megtekintési jogosultság.</div>';return;}
 myshiftCompanyEmployeeSelectedUserId=userId;
 const [workResult,driveResult]=await Promise.all([
  myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries").select("id,user_id,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status,project_id").eq("organization_id",organizationId).eq("user_id",userId).gte("work_date",from).lte("work_date",to).order("work_date",{ascending:false}).order("id",{ascending:true})),
  myshiftFetchAllRows(()=>myshiftSupabase.from("organization_drives").select("id,drive_date,km,departure_time,arrival_time,project_id,project_name,route_note").eq("organization_id",organizationId).eq("user_id",userId).gte("drive_date",from).lte("drive_date",to).order("drive_date",{ascending:false}).order("id",{ascending:true}))
 ]);
 if(!isCurrent())return;
 if(workResult.error||driveResult.error){const message=workResult.error||driveResult.error;host.innerHTML='<div class="company-audit-empty">A munkatárs munkaidő- vagy vezetési adatai nem tölthetők be: '+myshiftCompanyEscape(message.message)+'</div>';return;}
 const entries=workResult.data||[],drives=driveResult.data||[];
 const category=e=>myshiftCompanyCategoryToDb(e.category)||String(e.category||"");
 const hours=e=>{
  if(category(e)==="work"){
   const start=String(e.start_time||"00:00").split(":").map(Number),end=String(e.end_time||"00:00").split(":").map(Number);
   return Math.max(0,(end[0]*60+end[1])-(start[0]*60+start[1])-Number(e.break_minutes||0))/60;
  }
  return ["vacation","sick_leave"].includes(category(e))?Math.max(0,Number(e.leave_hours||0)):0;
 };
 const approvedEntries=entries.filter(e=>e.approval_status==="approved"),pendingEntries=entries.filter(e=>e.approval_status==="pending"),rejectedEntries=entries.filter(e=>e.approval_status==="rejected");
 const sumHours=rows=>rows.reduce((sum,e)=>sum+hours(e),0),approvedWork=approvedEntries.filter(e=>category(e)==="work"),approvedVacation=approvedEntries.filter(e=>category(e)==="vacation"),approvedSick=approvedEntries.filter(e=>category(e)==="sick_leave");
 const pendingHours=sumHours(pendingEntries),rejectedHours=sumHours(rejectedEntries),approvedHours=sumHours(approvedEntries),work=sumHours(approvedWork),vacation=sumHours(approvedVacation),sick=sumHours(approvedSick);
 const km=drives.reduce((sum,d)=>sum+Number(d.km||0),0),projectIds=new Set([...entries.map(e=>e.project_id),...drives.map(d=>d.project_id)].filter(Boolean));
 const fmt=n=>n.toLocaleString("hu-HU",{maximumFractionDigits:2}),roleLabels={worker:"Dolgozó",group_leader:"Csoportvezető",office_admin:"Irodai ügyintéző",company_admin:"Céges rendszergazda",company_owner:"Cégvezető",admin:"Céges rendszergazda"};
 const name=member.name||member.email||"Munkatárs",role=roleLabels[member.role]||"Céges munkatárs";
 const metrics=[["Jóváhagyott idő",fmt(approvedHours)+" óra","✓"],["Ledolgozott idő",fmt(work)+" óra","▤"],["Jóváhagyott szabadság",fmt(vacation)+" óra","⌁"],["Jóváhagyott betegszabadság",fmt(sick)+" óra","＋"],["Függőben",fmt(pendingHours)+" óra · "+pendingEntries.length+" db","…"],["Elutasított",fmt(rejectedHours)+" óra · "+rejectedEntries.length+" db","×"],["Vezetett utak",String(drives.length),"↗"],["Megtett út",fmt(km)+" km","⌖"],["Kapcsolódó projektek",String(projectIds.size),"◇"]];
 const statusLabels={pending:"Jóváhagyásra vár",approved:"Jóváhagyva",rejected:"Elutasítva"};
 const categoryLabels={work:"Munka",vacation:"Szabadság",sick_leave:"Betegszabadság",not_worked:"Nem dolgozott"};
 const recent=entries.slice(0,12).map(entry=>'<article class="company-employee-entry"><div><strong>'+myshiftCompanyEscape(new Date(entry.work_date+"T12:00:00").toLocaleDateString("hu-HU",{year:"numeric",month:"short",day:"numeric"}))+'</strong><small>'+myshiftCompanyEscape(categoryLabels[category(entry)]||category(entry))+(entry.project_id?" · Projekthez kapcsolódó":"")+'</small></div><div class="company-employee-entry-meta"><strong>'+fmt(hours(entry))+' óra</strong><small>'+myshiftCompanyEscape(statusLabels[entry.approval_status]||"Rögzítve")+'</small></div></article>').join("");
 if(!isCurrent())return;
 host.innerHTML='<section class="company-employee-identity"><div><span class="company-workspace-kicker">DOLGOZÓI ADATLAP</span><h3>'+myshiftCompanyEscape(name)+'</h3><p>'+myshiftCompanyEscape(role)+(member.email?" · "+myshiftCompanyEscape(member.email):"")+'</p></div><span class="company-employee-month">'+myshiftCompanyEscape(monthInput.value)+'</span></section><div class="company-employee-metrics">'+metrics.map(([label,value,icon])=>'<article class="company-employee-metric"><span>'+icon+'</span><small>'+label+'</small><strong>'+value+'</strong></article>').join("")+'</div><section class="company-employee-history"><div class="timeline-section-head"><div><span class="timeline-eyebrow">MUNKAIDŐ-ELŐZMÉNYEK</span><h3>Legutóbbi bejegyzések</h3></div><span class="muted">'+entries.length+' bejegyzés ebben a hónapban</span></div>'+(recent||'<div class="company-audit-empty">Ebben a hónapban még nincs munkaidő-bejegyzés.</div>')+'</section>'+(driveResult.error?'<p class="muted">A vezetési adatok most nem érhetők el.</p>':"");
}


function myshiftCompanyCanManageShiftSchedule(){
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId&&x.status==="active");
 return !!membership&&(
  ["admin","company_admin","company_owner","group_leader"].includes(membership.role)
  ||membership.permissions?.company_owner===true
 );
}
function myshiftCompanyScheduleDateKey(date){
 const d=new Date(date);
 return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
}
function myshiftCompanyScheduleDefaultRange(){
 const from=$( "companyScheduleFrom" ),to=$( "companyScheduleTo" );
 const now=new Date(),todayKey=myshiftCompanyScheduleDateKey(now);
 if(from&&!from.value)from.value=myshiftCompanyScheduleDateKey(new Date(now.getFullYear(),now.getMonth(),1));
 if(to&&!to.value)to.value=myshiftCompanyScheduleDateKey(new Date(now.getFullYear(),now.getMonth()+1,0));
 if($("companyScheduleDate")&&!$("companyScheduleDate").value)$("companyScheduleDate").value=todayKey;
}
let myshiftCompanyScheduleAbsences=[];
let myshiftCompanyScheduleAssignments=[];
let myshiftCompanyScheduleMemberNames=new Map();
let myshiftCompanyScheduleCalendarMonth=null;
function myshiftCompanyScheduleMoveMonth(delta){
 const from=$("companyScheduleFrom"),to=$("companyScheduleTo");
 const base=from?.value&&myshiftCompanyIsValidDateKey(from.value)?new Date(from.value+"T12:00:00"):new Date();
 const next=new Date(base.getFullYear(),base.getMonth()+delta,1);
 if(from)from.value=myshiftCompanyScheduleDateKey(next);
 if(to)to.value=myshiftCompanyScheduleDateKey(new Date(next.getFullYear(),next.getMonth()+1,0));
 myshiftCompanyScheduleCalendarMonth=next;
 void myshiftCompanyLoadSchedule();
}
function myshiftCompanyRenderScheduleCalendar(){
 const grid=$("companyScheduleCalendarGrid"),label=$("companyScheduleCalendarMonth");
 if(!grid||!label)return;
 const from=$("companyScheduleFrom")?.value||"",to=$("companyScheduleTo")?.value||"";
 if(!myshiftCompanyIsValidDateKey(from)||!myshiftCompanyIsValidDateKey(to)||to<from)return;
 const base=myshiftCompanyScheduleCalendarMonth||new Date(Number(from.slice(0,4)),Number(from.slice(5,7))-1,1);
 const year=base.getFullYear(),month=base.getMonth();
 myshiftCompanyScheduleCalendarMonth=new Date(year,month,1);
 label.textContent=myshiftCompanyScheduleCalendarMonth.toLocaleDateString("hu-HU",{year:"numeric",month:"long"});
 const weekdays=["H","K","Sze","Cs","P","Szo","V"];
 grid.replaceChildren();
 weekdays.forEach(day=>{const el=document.createElement("div");el.className="company-schedule-calendar-weekday";el.setAttribute("role","columnheader");el.textContent=day;grid.appendChild(el);});
 const first=new Date(year,month,1),offset=(first.getDay()+6)%7,start=new Date(year,month,1-offset);
 const shiftsByDate=new Map(),absenceByDate=new Map();
 myshiftCompanyScheduleAssignments.forEach(item=>{const list=shiftsByDate.get(item.shift_date)||[];list.push(item);shiftsByDate.set(item.shift_date,list);});
 myshiftCompanyScheduleAbsences.forEach(item=>{const list=absenceByDate.get(item.work_date)||[];list.push(item);absenceByDate.set(item.work_date,list);});
 const selected=$("companyScheduleDate")?.value||"";
 for(let i=0;i<42;i++){
  const date=new Date(start);date.setDate(start.getDate()+i);
  const key=myshiftCompanyScheduleDateKey(date),inMonth=date.getMonth()===month,inRange=key>=from&&key<=to;
  const cell=document.createElement("button");cell.type="button";cell.className="company-schedule-calendar-day"+(!inMonth||!inRange?" is-outside":"")+(key===selected?" is-selected":"");
  cell.setAttribute("role","gridcell");cell.setAttribute("aria-label",date.toLocaleDateString("hu-HU",{year:"numeric",month:"long",day:"numeric"}));
  cell.addEventListener("click",()=>{const input=$("companyScheduleDate");if(input)input.value=key;myshiftCompanyUpdateScheduleAbsenceWarning();myshiftCompanyRenderScheduleCalendar();});
  const number=document.createElement("span");number.className="company-schedule-calendar-day-number";number.textContent=String(date.getDate());cell.appendChild(number);
  const events=[];
  (absenceByDate.get(key)||[]).forEach(item=>{const pending=item.approval_status==="pending";events.push({kind:item.category==="sick_leave"?"sick":"vacation",pending,text:(item.category==="sick_leave"?"Betegszabadság":"Szabadság")+(pending?"igény · elbírálás alatt":"")+" · "+(myshiftCompanyScheduleMemberNames.get(item.user_id)||"Munkatárs")});});
  (shiftsByDate.get(key)||[]).forEach(item=>events.push({kind:"shift",text:String(item.start_time||"").slice(0,5)+"–"+String(item.end_time||"").slice(0,5)+" · "+(myshiftCompanyScheduleMemberNames.get(item.user_id)||"Munkatárs")}));
  events.slice(0,3).forEach(event=>{const tag=document.createElement("span");tag.className="company-schedule-calendar-entry "+event.kind+(event.pending?" is-pending":"");tag.textContent=event.text;tag.title=event.text;cell.appendChild(tag);});
  if(events.length>3){const more=document.createElement("small");more.className="company-schedule-calendar-more";more.textContent="+"+(events.length-3)+" további";cell.appendChild(more);}
  grid.appendChild(cell);
 }
}
function myshiftCompanyUpdateScheduleAbsenceWarning(){
 const form=$("companyScheduleForm"),warning=$("companyScheduleAbsenceWarning");
 if(!form||!warning)return;
 const userId=$("companyScheduleMember")?.value||"",date=$("companyScheduleDate")?.value||"";
 warning.classList.remove("is-warning");
 if(form.dataset.absenceCheckReady!=="true"){
  warning.textContent="A távollétek ellenőrzése még nem sikerült. Műszakot addig nem lehet menteni.";
  warning.classList.add("is-warning");
  return;
 }
 const conflict=myshiftCompanyScheduleAbsences.find(x=>x.user_id===userId&&x.work_date===date&&x.approval_status==="approved");
 if(conflict){
  warning.textContent=(conflict.category==="sick_leave"?"Betegszabadság":"Szabadság")+" miatt erre a napra nem osztható be a kiválasztott dolgozó.";
  warning.classList.add("is-warning");
 }else warning.textContent="";
}
async function myshiftCompanyLoadSchedule(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 const host=$("companyScheduleList"),status=$("companyScheduleStatus"),orgId=myshiftCompanyOrganizationId;
 if(!host||!myshiftSupabase||!myshiftCloudUser||!orgId){if(host)host.textContent="A céges bejelentkezés vagy munkaterület hiányzik.";return;}
 myshiftCompanyScheduleDefaultRange();
 const canManage=myshiftCompanyCanManageShiftSchedule();
 const form=$("companyScheduleForm"),memberSelect=$("companyScheduleMember");
 if(form){form.hidden=!canManage;form.dataset.absenceCheckReady="false";}
 myshiftCompanyScheduleAbsences=[];
 const absenceList=$("companyScheduleAbsenceList"),absenceCount=$("companyScheduleAbsenceCount");
 if(absenceList)absenceList.textContent="Távollétigények és jóváhagyott távollétek betöltése…";
 if(absenceCount)absenceCount.textContent="…";
 const from=$("companyScheduleFrom")?.value||"",to=$("companyScheduleTo")?.value||"";
 if(!myshiftCompanyIsValidDateKey(from)||!myshiftCompanyIsValidDateKey(to)||to<from){host.textContent="Ellenőrizd a kiválasztott időszakot.";return;}
 if((new Date(to+"T12:00:00")-new Date(from+"T12:00:00"))/86400000>92){host.textContent="Egyszerre legfeljebb 93 nap tekinthető át.";return;}
 myshiftCompanyScheduleCalendarMonth=new Date(Number(from.slice(0,4)),Number(from.slice(5,7))-1,1);
 host.textContent="Beosztások betöltése…";
 let members=[];
 try{
  const {data,error}=await myshiftSupabase.rpc("myshift_company_work_scope_members",{p_organization_id:orgId});
 if(!isCurrent())return;
  if(error)throw error;
  if(!Array.isArray(data?.members))throw new Error("A munkatársi jogosultsági lista nem megfelelő formátumú.");
  members=data.members;
 }catch(error){if(!isCurrent())return;
  console.warn("MYSHIFT schedule member scope:",error?.message||error);
  host.textContent="A munkatársak jogosultság szerinti listája nem tölthető be. A műszakbeosztás emiatt nem jeleníthető meg.";
  if(status)status.textContent="A jogosultság ellenőrzése sikertelen.";
  return;
 }
 const uniqueMembers=[...new Map(members.filter(x=>x.user_id).map(x=>[x.user_id,x])).values()];
 if(memberSelect){
  const previous=memberSelect.value;
  memberSelect.innerHTML=uniqueMembers.map(m=>'<option value="'+myshiftCompanyEscape(m.user_id)+'">'+myshiftCompanyEscape(m.name||m.email||"Munkatárs")+'</option>').join("");
  memberSelect.value=uniqueMembers.some(m=>m.user_id===previous)?previous:myshiftCloudUser.id;
  memberSelect.disabled=!canManage;
 }
 const {data,error}=await myshiftSupabase.from("organization_shift_assignments")
  .select("id,user_id,shift_date,start_time,end_time,break_minutes,note")
  .eq("organization_id",orgId).gte("shift_date",from).lte("shift_date",to)
  .order("shift_date",{ascending:true}).order("start_time",{ascending:true});
 if(!isCurrent())return;
 if(error){host.textContent=error.message?.includes("organization_shift_assignments")?"A beosztás adatbázis-frissítése még nincs telepítve. A kapcsolódó SQL-t a PR-ben találod.":"A beosztások betöltése nem sikerült: "+(error.message||"Ismeretlen hiba");if(status)status.textContent="";return;}
 const nameById=new Map(uniqueMembers.map(m=>[m.user_id,m.name||m.email||"Munkatárs"]));
 myshiftCompanyScheduleMemberNames=nameById;
 myshiftCompanyScheduleAssignments=Array.isArray(data)?data:[];
 const memberIds=uniqueMembers.map(m=>m.user_id).filter(Boolean);
 let absenceError=null;
 if(memberIds.length){
  const absenceResult=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries")
   .select("id,user_id,work_date,category,leave_hours")
   .eq("organization_id",orgId).in("user_id",memberIds)
   .gte("work_date",from).lte("work_date",to)
   .in("category",["vacation","sick_leave"]).in("approval_status",["pending","approved"])
   .order("work_date",{ascending:true}).order("id",{ascending:true}));
 if(!isCurrent())return;
  absenceError=absenceResult.error;
  if(!absenceError)myshiftCompanyScheduleAbsences=Array.isArray(absenceResult.data)?absenceResult.data:[];
 }
 if(form)form.dataset.absenceCheckReady=absenceError?"false":"true";
 if(absenceError){
  if(absenceList)absenceList.textContent="A távollétek betöltése nem sikerült. A műszakmentés biztonsági okból le van tiltva.";
  if(absenceCount)absenceCount.textContent="Nem ellenőrizhető";
  if(status)status.textContent="A távollétek ellenőrzése sikertelen; műszak nem menthető.";
 }else{
  if(absenceCount)absenceCount.textContent=myshiftCompanyScheduleAbsences.length+" távollét / igény";
  if(absenceList){
   absenceList.replaceChildren();
   if(!myshiftCompanyScheduleAbsences.length){
    const empty=document.createElement("div");empty.className="company-audit-empty";empty.textContent="Ebben az időszakban nincs elbírálás alatt álló vagy jóváhagyott távollét.";absenceList.appendChild(empty);
   }else myshiftCompanyScheduleAbsences.forEach(absence=>{
    const item=document.createElement("article");item.className="company-schedule-absence-item";
    const main=document.createElement("div");main.className="company-schedule-absence-main";
    const date=document.createElement("strong");date.textContent=new Date(absence.work_date+"T12:00:00").toLocaleDateString("hu-HU",{weekday:"long",year:"numeric",month:"long",day:"numeric"});
    const worker=document.createElement("span");worker.textContent=nameById.get(absence.user_id)||"Munkatárs";
    const type=document.createElement("b");type.textContent=(absence.category==="sick_leave"?"Betegszabadság":"Szabadság")+(absence.approval_status==="pending"?" · Igény elbírálás alatt":" · Jóváhagyva");
    const detail=document.createElement("small");detail.textContent=(absence.leave_hours?String(absence.leave_hours).replace(".",",")+" óra":"Teljes nap");
    main.append(date,worker,type,detail);item.appendChild(main);absenceList.appendChild(item);
   });
  }
 }
 myshiftCompanyUpdateScheduleAbsenceWarning();
 myshiftCompanyRenderScheduleCalendar();
 const rows=Array.isArray(data)?data:[];
 const count=$("companyScheduleCount");if(count)count.textContent=rows.length+" műszak";
 host.replaceChildren();
 if(!rows.length){const empty=document.createElement("div");empty.className="company-audit-empty";empty.textContent="Ebben az időszakban még nincs rögzített műszak.";host.appendChild(empty);return;}
 rows.forEach(row=>{
  const card=document.createElement("article");card.className="company-schedule-item";
  const main=document.createElement("div");main.className="company-schedule-item-main";
  const date=document.createElement("strong");date.textContent=new Date(row.shift_date+"T12:00:00").toLocaleDateString("hu-HU",{weekday:"long",year:"numeric",month:"long",day:"numeric"});
  const worker=document.createElement("span");worker.textContent=nameById.get(row.user_id)||"Munkatárs";
  const time=document.createElement("b");time.textContent=String(row.start_time||"").slice(0,5)+" – "+String(row.end_time||"").slice(0,5);
  const detail=document.createElement("small");detail.textContent=(Number(row.break_minutes)||0)+" perc szünet"+(row.note?" · "+row.note:"");
  main.append(date,worker,time,detail);card.appendChild(main);
  if(canManage){
   const actions=document.createElement("div");actions.className="company-schedule-item-actions";
   const edit=document.createElement("button");edit.type="button";edit.className="secondary";edit.textContent="Szerkesztés";edit.addEventListener("click",()=>myshiftCompanyEditSchedule(row));
   const remove=document.createElement("button");remove.type="button";remove.className="danger";remove.textContent="Törlés";remove.addEventListener("click",()=>void myshiftCompanyDeleteSchedule(row.id));
   actions.append(edit,remove);card.appendChild(actions);
  }
  host.appendChild(card);
 });
}
function myshiftCompanyEditSchedule(row){
 if(!myshiftCompanyCanManageShiftSchedule()||!row)return;
 $("companyScheduleId").value=row.id||"";
 $("companyScheduleMember").value=row.user_id||myshiftCloudUser?.id||"";
 $("companyScheduleDate").value=row.shift_date||"";
 $("companyScheduleStart").value=String(row.start_time||"08:00").slice(0,5);
 $("companyScheduleEnd").value=String(row.end_time||"16:00").slice(0,5);
 $("companyScheduleBreak").value=String(Number(row.break_minutes)||0);
 $("companyScheduleNote").value=row.note||"";
 $("companyScheduleFormTitle").textContent="Műszak módosítása";
 $("companyScheduleSaveButton").textContent="Módosítás mentése";
 $("companyScheduleStatus").textContent="A kiválasztott műszak szerkesztése.";
 $("companyScheduleForm")?.scrollIntoView({block:"start",behavior:"auto"});
}
function myshiftCompanyResetScheduleForm(){
 const form=$("companyScheduleForm");if(!form)return;
 form.reset();$("companyScheduleId").value="";
 $("companyScheduleStart").value="08:00";$("companyScheduleEnd").value="16:00";$("companyScheduleBreak").value="0";
 $("companyScheduleDate").value=$("companyScheduleFrom")?.value||myshiftCompanyScheduleDateKey(new Date());
 $("companyScheduleFormTitle").textContent="Műszak rögzítése";
 $("companyScheduleSaveButton").textContent="Beosztás mentése";
 $("companyScheduleStatus").textContent="";
}
async function myshiftCompanySaveSchedule(event){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 event?.preventDefault();
 if(!isCurrent())return;
 const status=$("companyScheduleStatus"),button=$("companyScheduleSaveButton"),form=$("companyScheduleForm");
 if(!myshiftCompanyCanManageShiftSchedule()){if(status)status.textContent="Nincs jogosultságod műszakbeosztás kezelésére.";return;}
 const orgId=myshiftCompanyOrganizationId,userId=$("companyScheduleMember")?.value||"",date=$("companyScheduleDate")?.value||"";
 const start=$("companyScheduleStart")?.value||"",end=$("companyScheduleEnd")?.value||"",breakMinutes=Number($("companyScheduleBreak")?.value||0);
 const validTime=value=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
 if(!orgId||!userId||!myshiftCompanyIsValidDateKey(date)||!validTime(start)||!validTime(end)){if(status)status.textContent="Ellenőrizd a munkatársat, dátumot és időpontokat.";return;}
 const startMinutes=Number(start.slice(0,2))*60+Number(start.slice(3,5)),endMinutes=Number(end.slice(0,2))*60+Number(end.slice(3,5));
 if(endMinutes<=startMinutes){if(status)status.textContent="A befejezésnek későbbinek kell lennie a kezdésnél. Éjszakai műszak külön fejlesztésben érkezik.";return;}
 if(!Number.isInteger(breakMinutes)||breakMinutes<0||breakMinutes>endMinutes-startMinutes){if(status)status.textContent="A szünet nem lehet negatív vagy hosszabb a műszak időtartamánál.";return;}
 if(form?.dataset.absenceCheckReady!=="true"){
  if(status)status.textContent="A jóváhagyott távollétek nem ellenőrizhetők. Frissítsd a beosztást, majd próbáld újra.";
  return;
 }
 const {data:absenceConflict,error:absenceCheckError}=await myshiftSupabase.from("organization_work_entries")
  .select("id,category").eq("organization_id",orgId).eq("user_id",userId).eq("work_date",date)
  .in("category",["vacation","sick_leave"]).eq("approval_status","approved").limit(1);
 if(!isCurrent())return;
 if(absenceCheckError){if(status)status.textContent="A távollét ellenőrzése nem sikerült; a műszakot nem mentettük.";return;}
 if(absenceConflict?.length){
  const label=absenceConflict[0].category==="sick_leave"?"betegszabadságon":"szabadságon";
  if(status)status.textContent="A kiválasztott dolgozó ezen a napon "+label+" van. Erre a napra nem készíthető műszak.";
  myshiftCompanyUpdateScheduleAbsenceWarning();return;
 }
 const id=$("companyScheduleId")?.value||"";
 const payload={organization_id:orgId,user_id:userId,shift_date:date,start_time:start,end_time:end,break_minutes:breakMinutes,note:($("companyScheduleNote")?.value||"").trim()};
 if(button)button.disabled=true;if(status)status.textContent="Műszak mentése…";
 try{
  const result=id
   ?await myshiftSupabase.from("organization_shift_assignments").update({user_id:userId,shift_date:date,start_time:start,end_time:end,break_minutes:breakMinutes,note:payload.note}).eq("organization_id",orgId).eq("id",id)
   :await myshiftSupabase.from("organization_shift_assignments").insert(payload);
  if(result.error)throw result.error;
 if(!isCurrent())return;
  myshiftCompanyResetScheduleForm();
  if(status)status.textContent="A műszak sikeresen mentve.";
  await myshiftCompanyLoadSchedule();
 }catch(error){if(!isCurrent())return;
  const message=String(error?.message||"");
  if(status)status.textContent=message.includes("jóváhagyott távollét")?"A dolgozó ezen a napon jóváhagyott távolléten van; a műszak nem menthető.":message.includes("átfedő műszak")?"Ütköző műszak: ennek a dolgozónak ebben az időszakban már van beosztása.":"A mentés nem sikerült: "+(message||"Ismeretlen hiba");
 }
 finally{if(isCurrent()&&button)button.disabled=false;}
}
async function myshiftCompanyDeleteSchedule(id){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!myshiftCompanyCanManageShiftSchedule()||!id||!confirm("Biztosan törlöd ezt a tervezett műszakot?"))return;
 const {error}=await myshiftSupabase.from("organization_shift_assignments").delete().eq("organization_id",myshiftCompanyOrganizationId).eq("id",id);
 if(!isCurrent())return;
 if(error){const status=$("companyScheduleStatus");if(status)status.textContent="A műszak törlése nem sikerült: "+(error.message||"Ismeretlen hiba");return;}
 await myshiftCompanyLoadSchedule();
}

function myshiftCompanyCanViewInspectionDashboard(){
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId&&x.status==="active");
 return !!membership&&(membership.role==="company_owner"||membership.permissions?.company_owner===true||["admin","company_admin"].includes(membership.role));
}
function myshiftCompanyOpenHomeQuickPanel(panelId){
 if(panelId!=="companyWorkGroupsPanel"||!myshiftCompanyCanViewWorkGroups())return;
 myshiftCompanyShowPage("home");
 const panel=$(panelId);
 if(!panel)return;
 panel.classList.remove("hidden");
 void myshiftCompanyLoadWorkGroups();
 requestAnimationFrame(()=>panel.scrollIntoView({block:"start",behavior:"auto"}));
}


/* Céges JOB FILE – Supabase Storage + projektazonos metaadatok. */
const MYSHIFT_COMPANY_JOBFILE_BUCKET="myshift-job-files";
let myshiftCompanyJobFileProjectId="";
let myshiftCompanyJobFileFolderId="";
let myshiftCompanyJobFileFolders=[];
let myshiftCompanyJobFileFiles=[];
let myshiftCompanyJobFileOrganizationId="";
function myshiftCompanyJobFileEscape(value){
 return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function myshiftCompanyJobFileUuid(){
 if(window.crypto?.randomUUID)return window.crypto.randomUUID();
 const bytes=new Uint8Array(16);window.crypto.getRandomValues(bytes);bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 return [...bytes].map((b,i)=>[4,6,8,10].includes(i)?"-"+b.toString(16).padStart(2,"0"):b.toString(16).padStart(2,"0")).join("");
}
function myshiftCompanyJobFileCanManage(projectId){
 return myshiftCompanyProjectIsAdmin()||(!!myshiftCompanyProjectMembership()&&myshiftCompanyProjectAssignments.some(a=>a.project_id===projectId&&a.user_id===myshiftCloudUser?.id&&a.project_role==="manager"));
}
function myshiftCompanyJobFileCanAccessProject(projectId){
 return !!myshiftCompanyProjectMembership()&&(
  myshiftCompanyProjectIsAdmin()||
  myshiftCompanyProjectAssignments.some(a=>a.project_id===projectId&&a.user_id===myshiftCloudUser?.id)
 );
}
function myshiftCompanyJobFileCurrentProject(){
 return myshiftCompanyProjects.find(p=>p.id===myshiftCompanyJobFileProjectId&&p.organization_id===myshiftCompanyOrganizationId)||null;
}
function myshiftCompanyJobFileSetStatus(message,isError=false){
 const el=$("companyJobFileStatus");if(el){el.textContent=message||"";el.style.color=isError?"#ff8297":"";}
}
function myshiftCompanyJobFileSelectProject(projectId){
 myshiftCompanyJobFileProjectId=projectId||"";myshiftCompanyJobFileFolderId="";
 void myshiftCompanyJobFileLoadData();
}
async function myshiftCompanyJobFileLoad(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 const host=$("companyJobFileProject");if(!host||!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId)return;
 const orgId=myshiftCompanyOrganizationId;
 if(myshiftCompanyJobFileOrganizationId!==orgId){myshiftCompanyJobFileOrganizationId=orgId;myshiftCompanyJobFileProjectId="";myshiftCompanyJobFileFolderId="";}
 try{
  if(!Array.isArray(myshiftCompanyProjects)||!myshiftCompanyProjects.length)await myshiftCompanyLoadProjects();
 if(!isCurrent())return;
  const projects=(myshiftCompanyProjects||[]).filter(p=>p.organization_id===orgId);
  const previous=myshiftCompanyJobFileProjectId;
  host.innerHTML='<option value="">Válassz céges projektet</option>'+projects.map(p=>'<option value="'+myshiftCompanyJobFileEscape(p.id)+'">'+myshiftCompanyJobFileEscape(p.name)+'</option>').join("");
  myshiftCompanyJobFileProjectId=projects.some(p=>p.id===previous)?previous:(projects[0]?.id||"");
  host.value=myshiftCompanyJobFileProjectId;
  if(!projects.length){$("companyJobFileFolderList").innerHTML='<div class="company-audit-empty">Ehhez a céges fiókhoz jelenleg nem érhető el projekt. A projektfelelős vagy a céges admin tud projekt-hozzárendelést beállítani.</div>';$("companyJobFileList").innerHTML="";$("companyJobFileCount").textContent="0 elem";myshiftCompanyJobFileSetStatus("Nincs megjeleníthető projekt.");return;}
  await myshiftCompanyJobFileLoadData();
 if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A JOB FILE betöltése nem sikerült: "+(error?.message||"Ismeretlen hiba"),true);}
}
async function myshiftCompanyJobFileLoadData(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 const project=myshiftCompanyJobFileCurrentProject(),orgId=myshiftCompanyOrganizationId;
 const foldersHost=$("companyJobFileFolderList"),filesHost=$("companyJobFileList");
 if(!project||!orgId||!myshiftSupabase){if(foldersHost)foldersHost.innerHTML='<div class="company-audit-empty">Válassz projektet.</div>';if(filesHost)filesHost.innerHTML="";return;}
 myshiftCompanyJobFileSetStatus("Projektmappák és fájlok betöltése…");
 try{
  const [folderResult,fileResult]=await Promise.all([
   myshiftSupabase.from("organization_job_folders").select("id,organization_id,project_id,parent_folder_id,name,created_by,created_at").eq("organization_id",orgId).eq("project_id",project.id).order("name",{ascending:true}),
   myshiftSupabase.from("organization_job_files").select("id,organization_id,project_id,folder_id,uploaded_by,storage_path,file_name,mime_type,size_bytes,file_kind,note_text,created_at,updated_at").eq("organization_id",orgId).eq("project_id",project.id).order("created_at",{ascending:false})
  ]);
 if(!isCurrent())return;
  if(folderResult.error)throw folderResult.error;if(fileResult.error)throw fileResult.error;
  myshiftCompanyJobFileFolders=folderResult.data||[];myshiftCompanyJobFileFiles=fileResult.data||[];
  if(!myshiftCompanyJobFileFolders.some(f=>f.id===myshiftCompanyJobFileFolderId))myshiftCompanyJobFileFolderId="";
  myshiftCompanyJobFileRender();
  myshiftCompanyJobFileSetStatus("A projekt fájljai naprakészek.");
 }catch(error){if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A projektfájlok nem tölthetők be: "+(error?.message||"Ismeretlen hiba"),true);if(filesHost)filesHost.innerHTML='<div class="company-audit-empty">A fájllista betöltése sikertelen.</div>';}
}
function myshiftCompanyJobFileRender(){
 const project=myshiftCompanyJobFileCurrentProject(),folderHost=$("companyJobFileFolderList"),fileHost=$("companyJobFileList"),noteHost=$("companyJobFileNotes"),count=$("companyJobFileCount"),addFolder=$("companyJobFileAddFolder"),folderFilter=$("companyJobFileFolderFilter");
 if(!project)return;
 const canManage=myshiftCompanyJobFileCanManage(project.id),canAccess=myshiftCompanyJobFileCanAccessProject(project.id);
 if(addFolder)addFolder.hidden=!canManage;
 const folderCounts={};myshiftCompanyJobFileFiles.forEach(f=>{folderCounts[f.folder_id||"root"]=(folderCounts[f.folder_id||"root"]||0)+1;});
 const folderButtons=[{id:"",name:"Összes dokumentum",count:myshiftCompanyJobFileFiles.length},...myshiftCompanyJobFileFolders.map(f=>({...f,count:folderCounts[f.id]||0}))];
 if(folderHost)folderHost.innerHTML=folderButtons.map(f=>'<div class="company-jobfile-folder"><button type="button" class="company-jobfile-folder-select'+(f.id===myshiftCompanyJobFileFolderId?' active':'')+'" aria-pressed="'+(f.id===myshiftCompanyJobFileFolderId?'true':'false')+'" onclick="myshiftCompanyJobFileSelectFolder(\''+myshiftCompanyJobFileEscape(f.id)+'\')"><span class="company-jobfile-folder-icon">▰</span><span>'+myshiftCompanyJobFileEscape(f.name)+'</span><small>'+f.count+' fájl</small></button>'+(f.id&&canManage?'<button type="button" class="company-jobfile-folder-delete" aria-label="Mappa törlése" onclick="myshiftCompanyJobFileDeleteFolder(\''+myshiftCompanyJobFileEscape(f.id)+'\')">×</button>':'')+'</div>').join("");
 if(folderFilter){folderFilter.innerHTML='<option value="">Összes mappa</option>'+myshiftCompanyJobFileFolders.map(f=>'<option value="'+myshiftCompanyJobFileEscape(f.id)+'">'+myshiftCompanyJobFileEscape(f.name)+'</option>').join("");folderFilter.value=myshiftCompanyJobFileFolderId||"";}
 const query=($("companyJobFileSearch")?.value||"").trim().toLocaleLowerCase("hu-HU");
 const matches=f=>(!myshiftCompanyJobFileFolderId||f.folder_id===myshiftCompanyJobFileFolderId)&&(!query||[f.file_name,f.note_text,...myshiftCompanyJobFileFolders.filter(x=>x.id===f.folder_id).map(x=>x.name)].join(" ").toLocaleLowerCase("hu-HU").includes(query));
 const visibleNotes=myshiftCompanyJobFileFiles.filter(f=>f.file_kind==="note"&&matches(f));
 const visibleFiles=myshiftCompanyJobFileFiles.filter(f=>f.file_kind!=="note"&&matches(f));
 if(count)count.textContent=visibleFiles.length+" fájl";
 if(noteHost)noteHost.innerHTML=visibleNotes.length?visibleNotes.map(f=>{const canDelete=canAccess&&(canManage||f.uploaded_by===myshiftCloudUser?.id);return '<article class="jobfile-note"><div class="jobfile-note-text">'+myshiftCompanyJobFileEscape(f.note_text||"")+'</div><div class="jobfile-meta"><span>'+myshiftCompanyJobFileEscape(new Date(f.created_at).toLocaleString("hu-HU"))+'</span>'+(canDelete?'<button type="button" class="danger" onclick="myshiftCompanyJobFileDelete(\''+f.id+'\')">Törlés</button>':'')+'</div></article>';}).join(""):'<div class="jobfile-empty">Ehhez a projekthez még nincs jegyzet.</div>';
 if(fileHost)fileHost.innerHTML=visibleFiles.length?visibleFiles.map(f=>{const canDelete=canAccess&&(canManage||f.uploaded_by===myshiftCloudUser?.id),typeLabel=f.file_kind==="photo"?"FOTÓ":f.file_kind==="pdf"?"PDF":f.file_kind==="worksheet"?"MUNKALAP":"DOKUMENTUM",size=(Number(f.size_bytes||0)/1024/1024).toFixed(Number(f.size_bytes)<1024*1024?2:1)+" MB";return '<article class="company-jobfile-item jobfile-file"><div class="company-jobfile-file-icon jobfile-file-icon">'+(f.file_kind==="photo"?"▧":f.file_kind==="pdf"?"PDF":"▤")+'</div><div class="company-jobfile-file-main"><strong>'+myshiftCompanyJobFileEscape(f.file_name)+'</strong><span>'+typeLabel+' · '+size+' · '+myshiftCompanyJobFileEscape(new Date(f.created_at).toLocaleString("hu-HU"))+'</span></div><div class="company-jobfile-actions"><button type="button" class="secondary" onclick="myshiftCompanyJobFilePreview(\''+f.id+'\')">Előnézet</button><button type="button" class="secondary" onclick="myshiftCompanyJobFileDownload(\''+f.id+'\')">Letöltés</button>'+(canDelete?'<button type="button" class="danger" onclick="myshiftCompanyJobFileDelete(\''+f.id+'\')">Törlés</button>':'')+'</div></article>';}).join(""):'<div class="jobfile-empty">Ebben a mappában még nincs fájl.</div>';
 const upload=$("companyJobFileUpload"),note=$("companyJobFileNote");if(upload)upload.disabled=!canAccess;if(note)note.disabled=!canAccess;
 const scope=$("companyJobFileScope");if(scope)scope.textContent=project.name+" · "+(canManage?"Projektmappák kezelése engedélyezett":"Projektfájlok feltöltése engedélyezett");
}
function myshiftCompanyJobFileSelectFolder(folderId){myshiftCompanyJobFileFolderId=folderId||"";myshiftCompanyJobFileRender();}
async function myshiftCompanyJobFileAddFolder(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const project=myshiftCompanyJobFileCurrentProject();if(!project||!myshiftCompanyJobFileCanManage(project.id))return;
 const name=(prompt("Új projektmappa neve:")||"").trim();if(!name)return;
 if(name.length>120){alert("A mappanév legfeljebb 120 karakter lehet.");return;}
 try{const {error}=await myshiftSupabase.from("organization_job_folders").insert({organization_id:myshiftCompanyOrganizationId,project_id:project.id,name,created_by:myshiftCloudUser.id});if(error)throw error;
 if(!isCurrent())return;await myshiftCompanyJobFileLoadData();}
 catch(error){if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A mappa létrehozása nem sikerült: "+(error?.message||"Ismeretlen hiba"),true);}
}
async function myshiftCompanyJobFileDeleteFolder(folderId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const folder=myshiftCompanyJobFileFolders.find(f=>f.id===folderId),project=myshiftCompanyJobFileCurrentProject();if(!folder||!project||!myshiftCompanyJobFileCanManage(project.id))return;
 if(!confirm('Törlöd a(z) "'+folder.name+'" mappát? A benne lévő fájlok megmaradnak a projektben, csak mappa nélkül.'))return;
 try{const {error}=await myshiftSupabase.from("organization_job_folders").delete().eq("id",folderId).eq("organization_id",myshiftCompanyOrganizationId).eq("project_id",project.id);if(error)throw error;
 if(!isCurrent())return;myshiftCompanyJobFileFolderId="";await myshiftCompanyJobFileLoadData();}
 catch(error){if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A mappa törlése nem sikerült: "+(error?.message||"Ismeretlen hiba"),true);}
}
async function myshiftCompanyJobFileAddNote(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const project=myshiftCompanyJobFileCurrentProject(),input=$("companyJobFileNote"),note=(input?.value||"").trim();if(!project||!note)return;if(!myshiftCompanyJobFileCanAccessProject(project.id)){myshiftCompanyJobFileSetStatus("Jegyzet mentéséhez aktív projekt-hozzárendelés vagy céges adminisztrátori jogosultság szükséges.",true);return;}
 if(note.length>20000){alert("A jegyzet legfeljebb 20 000 karakter lehet.");return;}
 const id=myshiftCompanyJobFileUuid(),path=myshiftCompanyOrganizationId+"/"+project.id+"/"+id,folderId=myshiftCompanyJobFileFolderId||(myshiftCompanyJobFileFolders.find(f=>f.name==="Munkalapok")?.id||null);
 myshiftCompanyJobFileSetStatus("Jegyzet mentése…");
 try{
  const {error}=await myshiftSupabase.from("organization_job_files").insert({id,organization_id:myshiftCompanyOrganizationId,project_id:project.id,folder_id:folderId,uploaded_by:myshiftCloudUser.id,storage_path:path,file_name:"Jegyzet – "+new Date().toLocaleString("hu-HU"),mime_type:"text/plain",size_bytes:0,file_kind:"note",note_text:note});
  if(error)throw error;
 if(!isCurrent())return;if(input)input.value="";await myshiftCompanyJobFileLoadData();if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A projektjegyzet elmentve.");
 }catch(error){if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A jegyzet mentése nem sikerült: "+(error?.message||"Ismeretlen hiba"),true);}
}
async function myshiftCompanyJobFileUpload(fileList){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const project=myshiftCompanyJobFileCurrentProject(),files=Array.from(fileList||[]),input=$("companyJobFileUpload");if(!project||!files.length)return;if(!myshiftCompanyJobFileCanAccessProject(project.id)){myshiftCompanyJobFileSetStatus("Feltöltéshez aktív projekt-hozzárendelés vagy céges adminisztrátori jogosultság szükséges.",true);if(input)input.value="";return;}
 const allowed=new Set(["image/jpeg","image/png","image/webp","image/heic","application/pdf","text/plain","text/csv","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-excel","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.ms-powerpoint","application/vnd.openxmlformats-officedocument.presentationml.presentation"]);
 for(const file of files){if(file.size>26214400){myshiftCompanyJobFileSetStatus(file.name+": a fájl nagyobb 25 MB-nál.",true);if(input)input.value="";return;}if(!allowed.has(file.type)){myshiftCompanyJobFileSetStatus(file.name+": ez a fájltípus nem támogatott.",true);if(input)input.value="";return;}}
 let completed=0;
 for(const file of files){
  const id=myshiftCompanyJobFileUuid(),path=organizationId+"/"+project.id+"/"+id;
  const kind=file.type.startsWith("image/")?"photo":file.type==="application/pdf"?"pdf":/munkalap/i.test(file.name)?"worksheet":"document";
  const automaticFolderName=kind==="photo"?"Fotók":kind==="worksheet"?"Munkalapok":kind==="pdf"?"Ajánlatok":"Egyéb dokumentumok";
  const targetFolderId=myshiftCompanyJobFileFolderId||(myshiftCompanyJobFileFolders.find(f=>f.name===automaticFolderName)?.id||null);
  try{
   const {error:metaError}=await myshiftSupabase.from("organization_job_files").insert({id,organization_id:organizationId,project_id:project.id,folder_id:targetFolderId,uploaded_by:sessionUserId,storage_path:path,file_name:file.name,mime_type:file.type||"application/octet-stream",size_bytes:file.size,file_kind:kind});
   if(metaError)throw metaError;
   if(!isCurrent()){await myshiftSupabase.from("organization_job_files").delete().eq("id",id).eq("organization_id",organizationId);return;}
   const {error:uploadError}=await myshiftSupabase.storage.from(MYSHIFT_COMPANY_JOBFILE_BUCKET).upload(path,file,{contentType:file.type,cacheControl:"60",upsert:false});
   if(!isCurrent()){await myshiftSupabase.storage.from(MYSHIFT_COMPANY_JOBFILE_BUCKET).remove([path]);await myshiftSupabase.from("organization_job_files").delete().eq("id",id).eq("organization_id",organizationId);return;}
   if(uploadError){const {error:cleanupError}=await myshiftSupabase.from("organization_job_files").delete().eq("id",id).eq("organization_id",organizationId);if(cleanupError)throw new Error("A fájl feltöltése nem sikerült, és az adatbázisrekord takarítása is hibára futott: "+(cleanupError.message||"ismeretlen hiba"));throw uploadError;}
   completed++;
  }catch(error){if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A feltöltés megszakadt ("+completed+"/"+files.length+"): "+(error?.message||"Ismeretlen hiba"),true);if(input)input.value="";await myshiftCompanyJobFileLoadData();if(!isCurrent())return;return;}
 }
 if(!isCurrent())return;if(input)input.value="";await myshiftCompanyJobFileLoadData();if(!isCurrent())return;myshiftCompanyJobFileSetStatus(completed+" fájl feltöltve a(z) "+project.name+" projekthez.");
}

async function myshiftCompanyJobFilePreview(fileId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const file=myshiftCompanyJobFileFiles.find(f=>f.id===fileId);if(!file||file.file_kind==="note")return;
 const modal=$("companyJobFilePreviewModal"),content=$("companyJobFilePreviewContent"),title=$("companyJobFilePreviewTitle");if(!modal||!content)return;
 if(title)title.textContent=file.file_name||"Dokumentum";
 content.innerHTML='<div class="company-audit-empty">Előnézet betöltése…</div>';
 modal.classList.add("open");modal.setAttribute("aria-hidden","false");
 try{
  const {data,error}=await myshiftSupabase.storage.from(MYSHIFT_COMPANY_JOBFILE_BUCKET).createSignedUrl(file.storage_path,300);
  if(!isCurrent())return;
  if(error)throw error;if(!data?.signedUrl)throw new Error("Nem készült előnézeti hivatkozás.");
  const url=data.signedUrl.replace(/&/g,"&amp;").replace(/"/g,"&quot;");
  if(file.mime_type?.startsWith("image/"))content.innerHTML='<img src="'+url+'" alt="'+myshiftCompanyJobFileEscape(file.file_name)+'">';
  else if(file.mime_type==="application/pdf")content.innerHTML='<iframe title="'+myshiftCompanyJobFileEscape(file.file_name)+'" src="'+url+'"></iframe>';
  else content.innerHTML='<div class="company-audit-empty">Ehhez a fájltípushoz nincs beépített előnézet.<p><a href="'+url+'" target="_blank" rel="noopener noreferrer">Fájl megnyitása új lapon</a></p></div>';
 }catch(error){if(!isCurrent())return;content.innerHTML='<div class="company-audit-empty">Az előnézet nem tölthető be: '+myshiftCompanyJobFileEscape(error?.message||"Ismeretlen hiba")+'</div>';}
}
function myshiftCompanyJobFileClosePreview(){
 const modal=$("companyJobFilePreviewModal"),content=$("companyJobFilePreviewContent");
 if(modal){modal.classList.remove("open");modal.setAttribute("aria-hidden","true");}
 if(content)content.innerHTML="";
}
async function myshiftCompanyJobFileDownload(fileId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const file=myshiftCompanyJobFileFiles.find(f=>f.id===fileId);if(!file||file.file_kind==="note")return;
 // A böngészők az await utáni window.open hívást gyakran blokkolják.
 // Az üres lapot ezért közvetlenül a felhasználói kattintáskor nyitjuk meg.
 const popup=window.open("about:blank","_blank");
 if(!popup){myshiftCompanyJobFileSetStatus("A böngésző blokkolta a letöltési ablakot. Engedélyezd az előugró ablakokat ehhez az oldalhoz.",true);return;}
 try{
  popup.opener=null;
  const {data,error}=await myshiftSupabase.storage.from(MYSHIFT_COMPANY_JOBFILE_BUCKET).createSignedUrl(file.storage_path,120);
  if(!isCurrent()){try{popup.close();}catch(_){}return;}
  if(error)throw error;
  if(!data?.signedUrl)throw new Error("Nem készült letöltési hivatkozás.");
  popup.location.href=data.signedUrl;
 }catch(error){if(!isCurrent())return;
  try{popup.close();}catch(_){}
  myshiftCompanyJobFileSetStatus("A fájl megnyitása nem sikerült: "+(error?.message||"Ismeretlen hiba"),true);
 }
}
async function myshiftCompanyJobFileEditNote(fileId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const file=myshiftCompanyJobFileFiles.find(f=>f.id===fileId),project=myshiftCompanyJobFileCurrentProject();
 if(!file||file.file_kind!=="note"||!project)return;
 if(!myshiftCompanyJobFileCanAccessProject(project.id)||(!myshiftCompanyJobFileCanManage(project.id)&&file.uploaded_by!==myshiftCloudUser?.id))return;
 const next=prompt("Projektjegyzet szerkesztése:",file.note_text||"");
 if(next===null)return;
 const note=next.trim();
 if(!note){alert("A jegyzet nem lehet üres. Törléshez használd a Törlés gombot.");return;}
 if(note.length>20000){alert("A jegyzet legfeljebb 20 000 karakter lehet.");return;}
 try{
  const {error}=await myshiftSupabase.from("organization_job_files").update({note_text:note}).eq("id",fileId).eq("organization_id",myshiftCompanyOrganizationId).eq("file_kind","note");
  if(error)throw error;
 if(!isCurrent())return;
  await myshiftCompanyJobFileLoadData();if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A projektjegyzet frissítve.");
 }catch(error){if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A jegyzet módosítása nem sikerült: "+(error?.message||"Ismeretlen hiba"),true);}
}
async function myshiftCompanyJobFileDelete(fileId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const file=myshiftCompanyJobFileFiles.find(f=>f.id===fileId),project=myshiftCompanyJobFileCurrentProject();if(!file||!project)return;
 if(!myshiftCompanyJobFileCanAccessProject(project.id)||(!myshiftCompanyJobFileCanManage(project.id)&&file.uploaded_by!==myshiftCloudUser?.id))return;
 if(!confirm('Biztosan törlöd a(z) "'+file.file_name+'" elemet?'))return;
 try{
  if(file.file_kind!=="note"){
   const {error:storageError}=await myshiftSupabase.storage.from(MYSHIFT_COMPANY_JOBFILE_BUCKET).remove([file.storage_path]);
   if(!isCurrent())return;
   if(storageError)throw storageError;
  }
  if(!isCurrent())return;
  const {error}=await myshiftSupabase.from("organization_job_files").delete().eq("id",fileId).eq("organization_id",myshiftCompanyOrganizationId);if(error)throw error;
 if(!isCurrent())return;
  await myshiftCompanyJobFileLoadData();if(!isCurrent())return;myshiftCompanyJobFileSetStatus("Az elem törölve.");
 }catch(error){if(!isCurrent())return;myshiftCompanyJobFileSetStatus("A törlés nem sikerült: "+(error?.message||"Ismeretlen hiba"),true);}
}


/* Céges projekt-térkép és részletes projektadatlap – személyes MYSHIFT funkciómintájára, szervezeti adatkörrel. */
let myshiftCompanyProjectMapPeriod="all";
let myshiftCompanyProjectMapWorkEntries=[];
let myshiftCompanyProjectDetailId="";
async function myshiftCompanyProjectLoadWorkEntries(){
 if(!myshiftSupabase||!myshiftCompanyOrganizationId)return;
 const {data,error}=await myshiftFetchAllRows(()=>myshiftSupabase.from("organization_work_entries")
  .select("id,project_id,user_id,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status")
  .eq("organization_id",myshiftCompanyOrganizationId).eq("approval_status","approved").order("work_date",{ascending:false}).order("id",{ascending:true}));
 if(error)throw error;
 myshiftCompanyProjectMapWorkEntries=data||[];
}

let myshiftCompanyLocationMap=null,myshiftCompanyLocationMarker=null,myshiftCompanyLocationTarget="new",myshiftCompanyLocationPoint=null;
function myshiftCompanyProjectOpenLocation(target){
 myshiftCompanyLocationTarget=target||"new";
 const project=target==="new"?null:myshiftCompanyProjects.find(p=>p.id===target);
 const address=project?project.address||"":$("companyProjectNewAddress")?.value||"";
 const lat=project?.latitude??$("companyProjectNewLatitude")?.value, lng=project?.longitude??$("companyProjectNewLongitude")?.value;
 myshiftCompanyLocationPoint=lat!=null&&lng!=null&&Number.isFinite(Number(lat))&&Number.isFinite(Number(lng))?{lat:Number(lat),lng:Number(lng)}:null;
 const modal=$("companyProjectLocationModal");if(!modal)return;
 $("companyProjectLocationTitle").textContent=project?(project.name+" · helyszín"):"Új projekt · helyszín";
 $("companyProjectLocationSearch").value=address;
 modal.classList.add("open");modal.setAttribute("aria-hidden","false");
 if(!window.L){$("companyProjectLocationStatus").textContent="A térképmotor nem töltődött be.";return;}
 if(!myshiftCompanyLocationMap){
  myshiftCompanyLocationMap=L.map("companyProjectLocationMap",{scrollWheelZoom:true}).setView([47.1625,19.5033],7);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}?myshift=20261206",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(myshiftCompanyLocationMap);
  myshiftCompanyLocationMap.on("click",e=>myshiftCompanyProjectSetLocationPoint(e.latlng));
 }
 setTimeout(()=>{myshiftCompanyLocationMap.invalidateSize();if(myshiftCompanyLocationPoint){myshiftCompanyLocationMap.setView([myshiftCompanyLocationPoint.lat,myshiftCompanyLocationPoint.lng],15);myshiftCompanyProjectSetLocationPoint(myshiftCompanyLocationPoint);}else myshiftCompanyLocationMap.setView([47.1625,19.5033],7);},180);
 myshiftCompanyProjectUpdateLocationLabel();
}
function myshiftCompanyProjectSetLocationPoint(point){
 const lat=Number(point.lat),lng=Number(point.lng);if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat<-90||lat>90||lng<-180||lng>180)return;
 myshiftCompanyLocationPoint={lat,lng};
 if(myshiftCompanyLocationMarker)myshiftCompanyLocationMarker.setLatLng([lat,lng]);else myshiftCompanyLocationMarker=L.marker([lat,lng],{draggable:true,icon:L.divIcon({className:"ms-project-pin-wrap",html:'<span class="ms-project-pin"></span>',iconSize:[26,34],iconAnchor:[13,30]})}).addTo(myshiftCompanyLocationMap);
 myshiftCompanyLocationMarker.off("dragend").on("dragend",e=>myshiftCompanyProjectSetLocationPoint(e.target.getLatLng()));
 myshiftCompanyProjectUpdateLocationLabel();
}
function myshiftCompanyProjectUpdateLocationLabel(){
 const el=$("companyProjectLocationCoordinates"),status=$("companyProjectLocationStatus");
 if(el)el.textContent=myshiftCompanyLocationPoint?myshiftCompanyLocationPoint.lat.toFixed(5)+", "+myshiftCompanyLocationPoint.lng.toFixed(5):"Nincs kijelölt pont";
 if(status)status.textContent=myshiftCompanyLocationPoint?"A jelölő a térképen húzással is pontosítható.":"Kattints a térképre vagy keress címre.";
}
async function myshiftCompanyProjectSearchLocation(){
 const query=($("companyProjectLocationSearch")?.value||"").trim(),status=$("companyProjectLocationStatus");
 if(!query){if(status)status.textContent="Írj be egy települést vagy címet.";return;}
 if(status)status.textContent="Helyszín keresése…";
 try{
  const result=await myshiftCompanyProjectGeocodeAddress(query);
  if(!result)throw new Error("Nem találtam ilyen helyszínt. Próbálj pontosabb címet.");
  myshiftCompanyLocationMap.setView([result.lat,result.lng],16);myshiftCompanyProjectSetLocationPoint(result);
  if(status)status.textContent="Helyszín megtalálva. A jelölőt még pontosíthatod.";
 }catch(error){if(status)status.textContent=error.message||"A keresés nem sikerült.";}
}
function myshiftCompanyProjectUseCurrentLocation(){
 if(!navigator.geolocation){$("companyProjectLocationStatus").textContent="A böngésző nem támogatja a helymeghatározást.";return;}
 navigator.geolocation.getCurrentPosition(pos=>{const point={lat:pos.coords.latitude,lng:pos.coords.longitude};myshiftCompanyLocationMap.setView([point.lat,point.lng],17);myshiftCompanyProjectSetLocationPoint(point);},()=>{$("companyProjectLocationStatus").textContent="A helymeghatározás nem sikerült. Ellenőrizd a böngésző engedélyeit.";},{enableHighAccuracy:true,timeout:12000});
}
async function myshiftCompanyProjectSaveLocation(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 if(!myshiftCompanyLocationPoint){$("companyProjectLocationStatus").textContent="Először jelölj ki egy pontot.";return;}
 const point=myshiftCompanyLocationPoint,address=($("companyProjectLocationSearch")?.value||"").trim();
 if(myshiftCompanyLocationTarget==="new"){
  if($("companyProjectNewLatitude"))$("companyProjectNewLatitude").value=point.lat;
  if($("companyProjectNewLongitude"))$("companyProjectNewLongitude").value=point.lng;
  if(address&&$("companyProjectNewAddress"))$("companyProjectNewAddress").value=address;
  myshiftCompanyProjectCloseLocation();return;
 }
 const project=myshiftCompanyProjects.find(p=>p.id===myshiftCompanyLocationTarget);
 if(!project||!myshiftCompanyProjectIsAdmin()){alert("A projekt helyszínének módosításához céges adminisztrátori jogosultság szükséges.");return;}
 const input=$("companyProjectAddress_"+project.id),finalAddress=address||input?.value||project.address||null;
 try{
  const {error}=await myshiftSupabase.from("organization_projects").update({address:finalAddress,latitude:point.lat,longitude:point.lng,updated_at:new Date().toISOString()}).eq("id",project.id).eq("organization_id",organizationId);
  if(!isCurrent())return;
  if(error)throw error;
  myshiftCompanyProjectCloseLocation();await myshiftCompanyLoadProjects();if(!isCurrent())return;
 }catch(error){if(!isCurrent())return;$("companyProjectLocationStatus").textContent="A helyszín mentése nem sikerült: "+(error?.message||"Ismeretlen hiba");}
}
function myshiftCompanyProjectCloseLocation(){
 const modal=$("companyProjectLocationModal");if(modal){modal.classList.remove("open");modal.setAttribute("aria-hidden","true");}
}
function myshiftCompanyProjectMapSetPeriod(period){
 if(!["all","month","year"].includes(period))return;
 myshiftCompanyProjectMapPeriod=period;
 document.querySelectorAll("[data-company-period]").forEach(b=>b.classList.toggle("active",b.dataset.companyPeriod===period));
 myshiftCompanyRenderProjectMap();
}
async function myshiftCompanyProjectMapSearch(){
 const input=$("companyProjectMapSearch"),status=$("companyProjectMapSearchStatus"),query=(input?.value||"").trim();
 if(!query){if(status)status.textContent="Írj be projektnevet, települést vagy címet.";return;}
 const direct=myshiftCompanyProjects.find(p=>(p.name+" "+(p.address||"")).toLocaleLowerCase("hu-HU").includes(query.toLocaleLowerCase("hu-HU")));
 if(direct&&direct.latitude!=null&&direct.longitude!=null){myshiftCompanyProjectMapFocus(direct.id);if(status)status.textContent=direct.name+" – helyszín megjelenítve.";return;}
 if(status)status.textContent="Helyszín keresése…";
 try{
  const result=await myshiftCompanyProjectGeocodeAddress(query);
  if(!result)throw new Error("Nem találtam helyszínt. Próbálj pontosabb címet.");
  myshiftCompanyProjectMap?.setView([result.lat,result.lng],14,{animate:false});
  if(status)status.textContent="A keresett hely megtalálva. A projektlista ettől függetlenül a céges projektekhez tartozik.";
 }catch(error){if(status)status.textContent=error.message||"A keresés nem sikerült.";}
}
function myshiftCompanyProjectOpenDetail(projectId){
 const p=myshiftCompanyProjects.find(x=>x.id===projectId);if(!p)return;
 myshiftCompanyProjectDetailId=projectId;
 const modal=$("companyProjectDetailModal");if(!modal)return;
 const safe=myshiftCompanyEscape;
 $("companyProjectDetailTitle").textContent=p.name||"Projekt";
 $("companyProjectDetailSubtitle").textContent=(p.address||"Helyszín nincs megadva")+" · "+(p.status==="active"?"Aktív":"Lezárt");
 const assignments=myshiftCompanyProjectAssignments.filter(x=>x.project_id===p.id);
 const entries=myshiftCompanyProjectMapWorkEntries.filter(e=>e.project_id===p.id&&e.category==="work");
 const total=entries.reduce((sum,e)=>sum+myshiftCompanyEntryMinutes(e),0)/60;
 const now=new Date(),year=now.getFullYear(),month=String(now.getMonth()+1).padStart(2,"0");
 const monthEntries=entries.filter(e=>String(e.work_date).slice(0,7)===year+"-"+month);
 const monthHours=monthEntries.reduce((sum,e)=>sum+myshiftCompanyEntryMinutes(e),0)/60;
 const days=new Set(entries.map(e=>e.work_date)).size;
 const recent=entries.slice().sort((a,b)=>String(b.work_date).localeCompare(String(a.work_date))).slice(0,6);
 $("companyProjectDetailBody").innerHTML=
  '<div class="company-project-detail-stats"><article><small>Összes munkaóra</small><strong>'+total.toLocaleString("hu-HU",{maximumFractionDigits:2})+' óra</strong></article><article><small>Aktuális hónap</small><strong>'+monthHours.toLocaleString("hu-HU",{maximumFractionDigits:2})+' óra</strong></article><article><small>Munkanapok</small><strong>'+days+'</strong></article><article><small>Projektcsapat</small><strong>'+assignments.length+' fő</strong></article></div>'+
  '<div class="company-project-detail-grid"><section><h3>Projektadatok</h3><dl><dt>Projekt neve</dt><dd>'+safe(p.name)+'</dd><dt>Helyszín</dt><dd>'+safe(p.address||"Nincs megadva")+'</dd><dt>Leírás</dt><dd>'+safe(p.description||"Nincs leírás")+'</dd><dt>Alapóra</dt><dd>'+Number(p.default_hours||8)+' óra / nap</dd><dt>Bónusz</dt><dd>'+Number(p.bonus_percent||0)+'%</dd><dt>Állapot</dt><dd>'+safe(p.status==="active"?"Aktív":"Lezárt")+'</dd></dl></section>'+
  '<section><h3>Projektcsapat</h3><div class="company-project-detail-members">'+(assignments.map(a=>{const m=myshiftCompanyProjectMembers.find(x=>x.user_id===a.user_id);return '<div>'+safe(m?.name||m?.email||(a.user_id===myshiftCloudUser?.id?"Saját fiók":"Munkatárs"))+' <small>· '+(a.project_role==="manager"?"Projektfelelős":"Dolgozó")+'</small></div>';}).join("")||'<p class="muted">Nincs megjeleníthető csapattag.</p>')+'</div></section></div>'+
  '<section class="company-project-detail-recent"><h3>Legutóbbi projektmunkanapok</h3>'+(recent.map(e=>'<div><span>'+safe(new Date(e.work_date+"T12:00:00").toLocaleDateString("hu-HU"))+'</span><strong>'+((myshiftCompanyEntryMinutes(e)/60).toLocaleString("hu-HU",{maximumFractionDigits:2}))+' óra</strong><small>'+safe(e.approval_status==="approved"?"Jóváhagyva":e.approval_status==="pending"?"Jóváhagyásra vár":"Elutasítva")+'</small></div>').join("")||'<p class="muted">Ehhez a projekthez még nincs rögzített munkaidő.</p>')+'</section>';
 modal.classList.add("open");modal.setAttribute("aria-hidden","false");
}
function myshiftCompanyJobFileOpenProject(projectId){myshiftCompanyJobFileProjectId=projectId;myshiftCompanyShowPage("job-file");}
function myshiftCompanyProjectCloseDetail(){const modal=$("companyProjectDetailModal");if(modal){modal.classList.remove("open");modal.setAttribute("aria-hidden","true");}}
function myshiftCompanyProjectOpenJobFile(){
 const id=myshiftCompanyProjectDetailId;if(!id)return;
 myshiftCompanyProjectCloseDetail();myshiftCompanyJobFileProjectId=id;
 myshiftCompanyShowPage("job-file");
}
let myshiftCompanyVaultFiles=[];
function myshiftCompanyVaultRender(){
 const host=$("companyVaultList"),search=($("companyVaultSearch")?.value||"").trim().toLocaleLowerCase("hu-HU"),count=$("companyVaultCount");
 if(!host)return;
 const projects=new Map((myshiftCompanyProjects||[]).map(p=>[p.id,p.name||"Projekt"]));
 const files=(myshiftCompanyVaultFiles||[]).filter(file=>{
  const projectName=projects.get(file.project_id)||"Céges projekt";
  const hay=[file.file_name,projectName,file.note_text,file.mime_type].join(" ").toLocaleLowerCase("hu-HU");
  return !search||hay.includes(search);
 });
 if(count)count.textContent=files.length+" / "+myshiftCompanyVaultFiles.length+" elem";
 if(!files.length){host.innerHTML='<div class="company-vault-empty">'+(myshiftCompanyVaultFiles.length?'Nincs a keresésnek megfelelő dokumentum.':'A jogosultságod szerint elérhető céges projektdokumentum még nincs a tárhelyen.')+'</div>';return;}
 host.innerHTML=files.map(file=>{
  const projectName=projects.get(file.project_id)||"Céges projekt";
  const isNote=file.file_kind==="note";
  const date=file.created_at?new Date(file.created_at).toLocaleDateString("hu-HU"):"";
  const size=Number(file.size_bytes)>0?(Number(file.size_bytes)/1024).toLocaleString("hu-HU",{maximumFractionDigits:1})+" KB":"";
  const actions=isNote?"":'<div class="company-vault-actions"><button type="button" class="secondary" onclick="myshiftCompanyVaultPreview(\''+myshiftCompanyJobFileEscape(file.id)+'\')">Előnézet</button><button type="button" class="primary" onclick="myshiftCompanyVaultDownload(\''+myshiftCompanyJobFileEscape(file.id)+'\')">Letöltés</button></div>';
  return '<article class="company-vault-item"><div class="company-vault-item-head"><div><strong>'+myshiftCompanyJobFileEscape(file.file_name||"Névtelen dokumentum")+'</strong><small>'+myshiftCompanyJobFileEscape(projectName)+' · '+myshiftCompanyJobFileEscape(isNote?"Projektjegyzet":(file.mime_type||"Dokumentum"))+'</small></div></div>'+(date||size?'<small>'+myshiftCompanyJobFileEscape([date,size].filter(Boolean).join(" · "))+'</small>':"")+(isNote?'<p>'+myshiftCompanyJobFileEscape((file.note_text||"").slice(0,1200))+'</p>':actions)+'</article>';
 }).join("");
}
async function myshiftCompanyVaultLoad(){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 const host=$("companyVaultList"),status=$("companyVaultStatus");
 if(!host)return;
 if(!myshiftSupabase||!myshiftCloudUser||!myshiftCompanyOrganizationId){host.innerHTML='<div class="company-vault-empty">A céges dokumentumtárhoz aktív céges munkamenet szükséges.</div>';return;}
 if(status)status.textContent="A jogosultságod szerint elérhető dokumentumok betöltése…";
 host.innerHTML='<div class="company-vault-empty">Dokumentumok betöltése…</div>';
 try{
  if(!Array.isArray(myshiftCompanyProjects)||!myshiftCompanyProjects.length)await myshiftCompanyLoadProjects();
 if(!isCurrent())return;
  const {data,error}=await myshiftSupabase.from("organization_job_files").select("id,organization_id,project_id,folder_id,uploaded_by,storage_path,file_name,mime_type,size_bytes,file_kind,note_text,created_at,updated_at").eq("organization_id",myshiftCompanyOrganizationId).order("created_at",{ascending:false});
 if(!isCurrent())return;
  if(error)throw error;
  const accessibleProjectIds=new Set((myshiftCompanyProjects||[]).filter(project=>project.organization_id===myshiftCompanyOrganizationId&&myshiftCompanyJobFileCanAccessProject(project.id)).map(project=>project.id));
  myshiftCompanyVaultFiles=(data||[]).filter(file=>file.organization_id===myshiftCompanyOrganizationId&&accessibleProjectIds.has(file.project_id));
  myshiftCompanyVaultRender();
  if(status)status.textContent="A Vault naprakész · a szerveroldali céges hozzáférési szabályok érvényesülnek.";
 }catch(error){if(!isCurrent())return;
  myshiftCompanyVaultFiles=[];
  host.innerHTML='<div class="company-vault-empty">A céges Vault nem tölthető be: '+myshiftCompanyJobFileEscape(error?.message||"Ismeretlen hiba")+'</div>';
  if(status)status.textContent="Betöltési hiba";
 }
}
async function myshiftCompanyVaultPreview(fileId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const file=myshiftCompanyVaultFiles.find(item=>item.id===fileId);if(!file||file.file_kind==="note")return;
 const modal=$("companyJobFilePreviewModal"),content=$("companyJobFilePreviewContent"),title=$("companyJobFilePreviewTitle");if(!modal||!content)return;
 if(title)title.textContent=file.file_name||"Céges dokumentum";
 content.innerHTML='<div class="company-audit-empty">Előnézet betöltése…</div>';modal.classList.add("open");modal.setAttribute("aria-hidden","false");
 try{
  const {data,error}=await myshiftSupabase.storage.from(MYSHIFT_COMPANY_JOBFILE_BUCKET).createSignedUrl(file.storage_path,300);
  if(!isCurrent())return;
  if(error)throw error;if(!data?.signedUrl)throw new Error("Nem készült előnézeti hivatkozás.");
  const url=data.signedUrl.replace(/&/g,"&amp;").replace(/"/g,"&quot;");
  if(file.mime_type?.startsWith("image/"))content.innerHTML='<img src="'+url+'" alt="'+myshiftCompanyJobFileEscape(file.file_name)+'">';
  else if(file.mime_type==="application/pdf")content.innerHTML='<iframe title="'+myshiftCompanyJobFileEscape(file.file_name)+'" src="'+url+'"></iframe>';
  else content.innerHTML='<div class="company-audit-empty">Ehhez a fájltípushoz nincs beépített előnézet.<p><a href="'+url+'" target="_blank" rel="noopener noreferrer">Fájl megnyitása új lapon</a></p></div>';
 }catch(error){if(!isCurrent())return;content.innerHTML='<div class="company-audit-empty">Az előnézet nem tölthető be: '+myshiftCompanyJobFileEscape(error?.message||"Ismeretlen hiba")+'</div>';}
}
async function myshiftCompanyVaultDownload(fileId){
 const workspaceGeneration=myshiftCompanyWorkspaceGeneration,organizationId=myshiftCompanyOrganizationId,sessionUserId=myshiftCloudUser?.id,authRevision=window.MYSHIFT_RUNTIME?.revision;
 const isCurrent=()=>myshiftCompanyIsCurrentWorkspace(workspaceGeneration,organizationId,sessionUserId,authRevision);
 if(!isCurrent())return;
 const file=myshiftCompanyVaultFiles.find(item=>item.id===fileId);if(!file||file.file_kind==="note")return;
 const popup=window.open("about:blank","_blank");
 if(!popup){if($("companyVaultStatus"))$("companyVaultStatus").textContent="A böngésző blokkolta a letöltési ablakot. Engedélyezd az előugró ablakokat ehhez az oldalhoz.";return;}
 try{
  popup.opener=null;
  const {data,error}=await myshiftSupabase.storage.from(MYSHIFT_COMPANY_JOBFILE_BUCKET).createSignedUrl(file.storage_path,120);
  if(!isCurrent()){try{popup.close();}catch(_){}return;}
  if(error)throw error;if(!data?.signedUrl)throw new Error("Nem készült letöltési hivatkozás.");
  popup.location.href=data.signedUrl;
 }catch(error){if(!isCurrent())return;try{popup.close();}catch(_){}if($("companyVaultStatus"))$("companyVaultStatus").textContent="A letöltés nem sikerült: "+(error?.message||"Ismeretlen hiba");}
}
function myshiftCompanyShowPage(page){
 if(window.MYSHIFT_APP_KIND==="sajat")return;
 void myshiftCompanyRefreshNotificationBadge();
 if(page==="garage"&&!myshiftCompanyCanManageVehicles()){page="home";}
 if(page==="inspection-expiries"&&!myshiftCompanyCanViewInspectionDashboard()){page="home";}
 const routes={
  home:{title:"Céges kezdőlap",description:"A kiválasztott vállalkozás áttekintése."},
  calendar:{title:"Munkaidő-naptár",description:"A céges naptárban rögzítheted és tekintheted meg a vállalkozáshoz tartozó munkaidő-bejegyzéseket."},
  schedule:{title:"Műszakbeosztás",description:"A céges dolgozók tervezett műszakjainak kezelése."},
  timeline:{title:"Céges napi idővonal",description:"A kiválasztott munkatárs céges munkanapjának időbeli áttekintése."},
  employees:{title:"Munkatársak",description:"A jogosultságod alapján elérhető céges munkatársak adatlapja és tevékenységei."},
  "daily-report":{title:"Céges napi jelentés",description:"Dolgozónkénti és projektenkénti napi munkaidő-jelentés."},
  driving:{title:"Céges vezetési napló",description:"A céges utak, kilométerek és vezetési idők nyilvántartása."},
  garage:{title:"Céges járművek",description:"A céges járművek és azok adatai külön céges nyilvántartást kapnak."},
  "inspection-expiries":{title:"Műszaki lejáratok",description:"A céges járművek műszaki vizsgáinak áttekintése."},notifications:{title:"Értesítési központ",description:"A céges értesítések."},
  monthly:{title:"Céges havi kimutatás",description:"Havi céges munkaidő-összesítés dolgozónként és projektenként."},
  "my-payroll":{title:"Saját béradataim",description:"A saját céges órabéred, pótlékaid és havi bérkimutatásod."},
  statistics:{title:"Céges statisztikák",description:"Éves munkaidő-, távollét- és projektstatisztikák a számodra elérhető céges adatokból."},
  yearly:{title:"Céges éves kimutatás",description:"Az éves összesítés a céges munkaidő-adatokra épül majd."},
  projects:{title:"Céges projektkezelés",description:"A céges projektek és munkahelyek külön céges adatként lesznek kezelve."},
  "project-map":{title:"Céges projektek térképe",description:"A vállalkozás projektjeinek címei és helyszínei térképen."},
  "job-file":{title:"Céges JOB FILE",description:"Közös céges projektmappák, fotók, PDF-ek, munkalapok és jegyzetek."},
  vault:{title:"Céges Vault",description:"A céges dokumentumok és bizalmas adatok elkülönített kezelése."},
  settings:{title:"Céges beállítások",description:"A jogosultságnak megfelelő céges beállítások és adminisztráció."}
 };
 if(!routes[page])page="home";
 const pageTitle=$("companyWorkspacePageTitle");
 if(pageTitle)pageTitle.textContent=routes[page].title;
 document.querySelectorAll(".page").forEach(section=>{
  section.classList.add("hidden");
  section.style.setProperty("display","none","important");
  section.setAttribute("aria-hidden","true");
 });
 const workspace=$("company-workspace");
 if(workspace){
  workspace.classList.remove("hidden");
  workspace.style.removeProperty("display");
  workspace.setAttribute("aria-hidden","false");
 }
 const panelIds=["companyNotificationsPanel","companyHomePanel","companySchedulePanel","companyEmployeeProfilePanel","companyDrivingPanel","companyGaragePanel","companyInspectionExpiriesPanel","companyTimelinePanel","companyDailyReportPanel","companyMonthlyReportPanel","companyStatisticsPanel","companyYearlyReportPanel","companyMyPayrollPanel","companyProjectsPanel","companyProjectMapPanel","companyJobFilePanel","companyVaultPanel","companySettingsOverviewPanel","companyRoutePlaceholder","companyCalendarPanel","companyWorkEntriesPanel","companyAuditPanel","companyApprovalPanel","companyMembersPanel","companyWorkGroupsPanel"];
 panelIds.forEach(id=>$(id)?.classList.add("hidden"));
 $("companyWorkspaceEmpty")?.classList.add("hidden");
 if(page==="home"){
  $("companyHomePanel")?.classList.remove("hidden");
  const canViewCompanyWork=myshiftCompanyCanViewWorkEntries();
  const canReviewCompanyWork=myshiftCompanyCanReviewWork();
  $("companyWorkEntriesPanel")?.classList.toggle("hidden",!canViewCompanyWork);
  if(canViewCompanyWork){
   const heading=$("companyWorkEntriesPanel")?.querySelector("h3");
   const description=$("companyWorkEntriesPanel")?.querySelector(".company-audit-toolbar p");
   if(heading)heading.textContent=canReviewCompanyWork?"Munkaidő-jóváhagyás":"Céges munkaidő-bejegyzések";
   if(description)description.textContent=canReviewCompanyWork?"A jogosultságodnak megfelelő munkaidő-bejegyzések és jóváhagyási kérelmek.":"A céges munkaidő-bejegyzések és jóváhagyási állapotok megtekintése. Döntést nem hozhatsz.";
   void myshiftCompanyLoadWorkEntries();
  }
  $("companyWorkGroupsPanel")?.classList.add("hidden");
 }else if(page==="schedule"){
  $("companySchedulePanel")?.classList.remove("hidden");
  void myshiftCompanyLoadSchedule();
 }else if(page==="driving"){$("companyDrivingPanel")?.classList.remove("hidden");if(!$("companyDriveDate")?.value){const d=myshiftCompanyDriveDateKey(new Date());$("companyDriveDate").value=d;myshiftCompanyDrivesSelectedDate=d;}void myshiftCompanyLoadDrives();void myshiftCompanyLoadVehicles();myshiftCompanyGpsInitMap();void myshiftCompanyGpsRestore();
 }else if(page==="garage"){
  $("companyGaragePanel")?.classList.remove("hidden");
  void myshiftCompanyLoadVehicles();
 }else if(page==="inspection-expiries"){
  $("companyInspectionExpiriesPanel")?.classList.remove("hidden");
  void myshiftCompanyLoadInspectionExpiryDashboard();
 }else if(page==="notifications"){$("companyNotificationsPanel")?.classList.remove("hidden");void myshiftCompanyLoadNotifications();
 }else if(page==="employees"){
  $("companyEmployeeProfilePanel")?.classList.remove("hidden");
  void myshiftCompanyLoadEmployeeProfile();
 }else if(page==="timeline"){
  $("companyTimelinePanel")?.classList.remove("hidden");
  void myshiftCompanyLoadTimeline();
 }else if(page==="daily-report"){
  $("companyDailyReportPanel")?.classList.remove("hidden");
  void myshiftCompanyLoadDailyReport();
 }else if(page==="monthly"){
  $("companyMonthlyReportPanel")?.classList.remove("hidden");
  void myshiftCompanyLoadMonthlyReport();
 }else if(page==="yearly"){
  $("companyYearlyReportPanel")?.classList.remove("hidden");
  void myshiftCompanyLoadYearlyReport();
 }else if(page==="my-payroll"){
  $("companyMyPayrollPanel")?.classList.remove("hidden");
  void myshiftCompanyLoadMyPayroll();
 }else if(page==="projects"){
  $("companyProjectsPanel")?.classList.remove("hidden");
  void myshiftCompanyLoadProjects();
 }else if(page==="project-map"){
  $("companyProjectMapPanel")?.classList.remove("hidden");
  void myshiftCompanyLoadProjects();
  setTimeout(()=>{myshiftCompanyRenderProjectMap();if(myshiftCompanyProjectMap)myshiftCompanyProjectMap.invalidateSize({pan:false});},180);
 }else if(page==="job-file"){
  $("companyJobFilePanel")?.classList.remove("hidden");
  void myshiftCompanyJobFileLoad();
 }else if(page==="vault"){
  $("companyVaultPanel")?.classList.remove("hidden");
  void myshiftCompanyVaultLoad();
 }else if(page==="calendar"){
  $("companyCalendarPanel")?.classList.remove("hidden");
  $("companyWorkEntriesPanel")?.classList.remove("hidden");
  const entriesHeading=$("companyWorkEntriesPanel")?.querySelector("h3");if(entriesHeading)entriesHeading.textContent="Céges munkaidő-bejegyzések";
  void myshiftCompanyLoadCalendar();
  void myshiftCompanyLoadWorkEntries();
 }else if(page==="settings"){
  $("companySettingsOverviewPanel")?.classList.remove("hidden");
  const activeMembership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId&&x.status==="active");
  const activeOrganization=myshiftCompanyOrganizations.find(x=>x.id===myshiftCompanyOrganizationId);
  const orgName=$("companySettingsOrganizationName"),roleName=$("companySettingsRole"),accessName=$("companySettingsAccess");
  if(orgName)orgName.textContent=activeOrganization?.name||$("companyWorkspaceName")?.textContent||"Céges munkaterület";
  if(roleName)roleName.textContent=myshiftCompanyRoleLabel(activeMembership?.role||"worker");
  if(accessName)accessName.textContent=activeMembership?.status==="active"?"Aktív céges tagság":"Nincs aktív tagság";
  $("companyAuditPanel")?.classList.toggle("hidden",!myshiftCompanyCanViewAudit());
  $("companyApprovalPanel")?.classList.toggle("hidden",!myshiftCompanyCanManageApproval());
  $("companyMembersPanel")?.classList.toggle("hidden",!myshiftCompanyCanManageMembers());
  $("companyWorkGroupsPanel")?.classList.toggle("hidden",!myshiftCompanyCanViewWorkGroups());
  if(myshiftCompanyCanViewWorkGroups())void myshiftCompanyLoadWorkGroups();
  if($("companyWorkspaceEmpty")&&!myshiftCompanyCanViewAudit()&&!myshiftCompanyCanViewWorkGroups()&&!myshiftCompanyCanManageMembers())$("companyWorkspaceEmpty").classList.remove("hidden");
  const firstSettingsPanel=["companySettingsOverviewPanel","companyAuditPanel","companyApprovalPanel","companyMembersPanel","companyWorkGroupsPanel"].map(id=>$(id)).find(panel=>panel&&!panel.classList.contains("hidden"));
  if(firstSettingsPanel)firstSettingsPanel.scrollIntoView({block:"start",behavior:"auto"});
 }else if(page==="statistics"){
  $("companyStatisticsPanel")?.classList.remove("hidden");
  void myshiftCompanyLoadStatistics();
 }else{const route=routes[page];
  if($("companyRouteTitle"))$("companyRouteTitle").textContent=route.title;
  if($("companyRouteDescription"))$("companyRouteDescription").textContent=route.description;
  $("companyRoutePlaceholder")?.classList.remove("hidden");
 }
 document.querySelectorAll("nav button[data-page]").forEach(button=>{
  if(["garage","inspection-expiries"].includes(button.dataset.page)){const group=button.closest(".garage-nav-group");if(group)group.classList.toggle("hidden",!myshiftCompanyCanManageVehicles());}
  if(button.dataset.page==="inspection-expiries")button.classList.toggle("hidden",!myshiftCompanyCanViewInspectionDashboard());
  const active=button.dataset.page===page;
  button.classList.toggle("active",active);
  button.setAttribute("aria-current",active?"page":"false");
 });
 window.scrollTo({top:0,left:0,behavior:"auto"});
 const mainContent=document.querySelector("main");
 if(mainContent)mainContent.scrollTo({top:0,left:0,behavior:"auto"});
}
function myshiftCompanyCanViewAudit(){return myshiftCompanyAuditAccess;}
function myshiftCompanyCanViewWorkEntries(){
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId);
 if(!membership||membership.status!=="active")return false;
 const role=membership.role;
 // A dolgozó a saját bejegyzéseit is láthatja; a szerver RLS-e korlátozza a rekordkört.
 return ["worker","admin","company_admin","office_admin","company_owner","group_leader"].includes(role)
  ||membership.permissions?.company_owner===true||myshiftCompanyProjectManagerAccess;
}function myshiftCompanyCanReviewWork(){
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId);
 if(!membership||membership.status!=="active"||membership.role==="office_admin")return false;
 return ["admin","company_admin","company_owner"].includes(membership.role)
  ||membership.permissions?.company_owner===true
  ||membership.role==="group_leader"||myshiftCompanyProjectManagerAccess;
}
function myshiftCompanyCanManageApproval(){
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId);
 return membership?.status==="active"
  &&(membership.role==="company_owner"||membership.permissions?.company_owner===true);
}
function myshiftCompanyCanManageMembers(){
 const membership=myshiftCompanyMemberships.find(x=>x.organization_id===myshiftCompanyOrganizationId);
 return membership?.status==="active"&&(["admin","company_admin","company_owner"].includes(membership.role)||membership.permissions?.company_owner===true);
}
