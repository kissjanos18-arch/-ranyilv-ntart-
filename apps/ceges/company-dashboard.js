/* MYSHIFT CÉGES dashboard: organization-scoped live summaries only. */
(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 const esc=value=>typeof myshiftCompanyEscape==="function"?myshiftCompanyEscape(value):String(value??"");
 const set=(id,value)=>{const el=$(id);if(el)el.textContent=String(value);};
 let running=false,lastOrg="";
 async function render(){
  const org=typeof myshiftCompanyOrganizationId!=="undefined"?myshiftCompanyOrganizationId:"";
  const user=typeof myshiftCloudUser!=="undefined"?myshiftCloudUser:null;
  const db=typeof myshiftSupabase!=="undefined"?myshiftSupabase:null;
  if(!org||!user||!db||running)return;
  running=true;lastOrg=org;
  const month=new Date(),from=month.getFullYear()+"-"+String(month.getMonth()+1).padStart(2,"0")+"-01";
  const safe=()=>lastOrg===org&&(typeof myshiftCompanyOrganizationId==="undefined"||myshiftCompanyOrganizationId===org);
  try{
   const [members,vehicles,projects,entries,notices]=await Promise.all([
    db.from("organization_members").select("user_id",{count:"exact",head:true}).eq("organization_id",org).eq("status","active"),
    db.from("organization_vehicles").select("id,plate,make,model,is_active,inspection_expiry_date",{count:"exact"}).eq("organization_id",org).eq("is_active",true).order("plate").limit(5),
    db.from("organization_projects").select("id,name,status,created_at").eq("organization_id",org).order("created_at",{ascending:false}).limit(5),
    db.from("organization_work_entries").select("id,user_id,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status").eq("organization_id",org).gte("work_date",from).lte("work_date",month.toISOString().slice(0,10)),
    db.from("organization_notifications").select("id,title,message,created_at,read_at").eq("organization_id",org).eq("recipient_user_id",user.id).order("created_at",{ascending:false}).limit(5)
   ]);
   if(!safe())return;
   const error=[members,vehicles,projects,entries,notices].find(x=>x.error);
   set("ceDashMemberCount",members.error?"—":members.count??0);
   set("ceDashVehicleCount",vehicles.error?"—":vehicles.count??(vehicles.data||[]).length);
   set("ceDashProjectCount",projects.error?"—":(projects.data||[]).filter(x=>!["completed","closed","archived"].includes(String(x.status||"").toLowerCase())).length);
   const rows=entries.data||[];
   let minutes=0,approved=0,pending=0;
   rows.forEach(row=>{if(row.approval_status==="approved")approved++;if(row.approval_status==="pending")pending++;if(typeof myshiftCompanyEntryMinutes==="function")minutes+=myshiftCompanyEntryMinutes(row);});
   set("ceDashHours",entries.error?"—":(minutes/60).toLocaleString("hu-HU",{maximumFractionDigits:1})+" óra");
   set("ceDashApproved",entries.error?"—":approved);
   set("ceDashPending",entries.error?"—":pending);
   const vehicleHost=$("ceDashVehicleList");
   if(vehicleHost)vehicleHost.innerHTML=vehicles.error?'<p class="ce-dash-empty">A járműadatok most nem tölthetők be.</p>':(vehicles.data||[]).map(v=>'<div class="ce-dash-list-row"><span><strong>'+esc([v.plate,v.make,v.model].filter(Boolean).join(" · ")||"Céges jármű")+'</strong><small>'+esc(v.inspection_expiry_date?"Műszaki: "+v.inspection_expiry_date:"Aktív jármű")+'</small></span><i class="ce-dash-status-dot"></i></div>').join("")||'<p class="ce-dash-empty">Nincs aktív jármű rögzítve.</p>';
   const projectHost=$("ceDashProjectList");
   if(projectHost)projectHost.innerHTML=projects.error?'<p class="ce-dash-empty">A projektlista most nem tölthető be.</p>':(projects.data||[]).map(p=>'<div class="ce-dash-list-row"><span><strong>'+esc(p.name||"Névtelen projekt")+'</strong><small>'+esc(p.status||"Aktív")+'</small></span><b>›</b></div>').join("")||'<p class="ce-dash-empty">Még nincs céges projekt.</p>';
   const noticeHost=$("ceDashNoticeList");
   if(noticeHost)noticeHost.innerHTML=notices.error?'<p class="ce-dash-empty">Az értesítések most nem tölthetők be.</p>':(notices.data||[]).map(n=>'<div class="ce-dash-list-row"><span><strong>'+esc(n.title||"Értesítés")+'</strong><small>'+esc(n.message||"")+'</small></span><i class="ce-dash-status-dot '+(n.read_at?"is-read":"")+'"></i></div>').join("")||'<p class="ce-dash-empty">Nincs új értesítés.</p>';
   set("ceDashUpdated",error?"Egyes adatok nem tölthetők be":"Élő céges adatok · frissítve");
  }catch(error){set("ceDashUpdated","Az áttekintés frissítése nem sikerült");console.warn("MYSHIFT CÉGES dashboard:",error?.message||error);}
  finally{running=false;}
 }
 function hook(){
  if(typeof window.showPage==="function"&&!window.showPage.__ceDashHook){
   const original=window.showPage;
   const wrapped=function(page){const result=original.apply(this,arguments);if(page==="home")void render();return result;};
   wrapped.__ceDashHook=true;window.showPage=wrapped;
  }
  if(typeof myshiftCompanyShowPage==="function"&&!myshiftCompanyShowPage.__ceDashHook){
   const original=myshiftCompanyShowPage;
   const wrapped=function(page){const result=original.apply(this,arguments);if(page==="home")void render();return result;};
   wrapped.__ceDashHook=true;myshiftCompanyShowPage=wrapped;
  }
  void render();
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",hook,{once:true});else hook();
 window.myshiftCompanyRefreshDashboard=render;
})();