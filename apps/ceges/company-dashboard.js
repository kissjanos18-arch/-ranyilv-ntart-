/* MYSHIFT CÉGES dashboard: organization-scoped live summaries only. */
(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 const set=(id,value)=>{const el=$(id);if(el)el.textContent=String(value);};
 const escape=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
 const minutesFor=row=>{
  if(row.leave_hours!=null&&Number.isFinite(Number(row.leave_hours)))return Math.max(0,Number(row.leave_hours)*60);
  if(!row.start_time||!row.end_time)return 0;
  const parse=v=>{const m=String(v).match(/^(\d{1,2}):(\d{2})/);return m?Number(m[1])*60+Number(m[2]):NaN;};
  let start=parse(row.start_time),end=parse(row.end_time);if(!Number.isFinite(start)||!Number.isFinite(end))return 0;
  if(end<start)end+=1440;return Math.max(0,end-start-Math.max(0,Number(row.break_minutes)||0));
 };
 let running=false,lastOrg="";
 async function render(){
  const org=typeof myshiftCompanyOrganizationId!=="undefined"?myshiftCompanyOrganizationId:"";
  const user=typeof myshiftCloudUser!=="undefined"?myshiftCloudUser:null;
  const db=typeof myshiftSupabase!=="undefined"?myshiftSupabase:null;
  if(!org||!user||!db||running)return;
  running=true;lastOrg=org;
  const now=new Date(),from=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0")+"-01";
  const safe=()=>lastOrg===org&&(typeof myshiftCompanyOrganizationId==="undefined"||myshiftCompanyOrganizationId===org);
  try{
   const [members,vehicles,projects,entries,notices]=await Promise.all([
    db.from("organization_members").select("user_id",{count:"exact",head:true}).eq("organization_id",org).eq("status","active"),
    db.from("organization_vehicles").select("id,plate,make,model,display_name,is_active,inspection_expiry_date",{count:"exact"}).eq("organization_id",org).eq("is_active",true).order("plate").limit(5),
    db.from("organization_projects").select("id,name,status,created_at",{count:"exact"}).eq("organization_id",org).eq("status","active").order("created_at",{ascending:false}).limit(5),
    db.from("organization_work_entries").select("id,user_id,work_date,category,start_time,end_time,break_minutes,leave_hours,approval_status").eq("organization_id",org).gte("work_date",from).lte("work_date",now.toISOString().slice(0,10)),
    db.from("organization_notifications").select("id,title,body,created_at,read_at").eq("organization_id",org).eq("recipient_user_id",user.id).order("created_at",{ascending:false}).limit(5)
   ]);
   if(!safe())return;
   const failed=[["munkatársak",members],["járművek",vehicles],["projektek",projects],["munkaidő",entries],["értesítések",notices]].filter(([,result])=>result.error);
   const errors=failed.length>0;
   set("ceDashMemberCount",members.error?"—":members.count??0);
   set("ceDashVehicleCount",vehicles.error?"—":vehicles.count??(vehicles.data||[]).length);
   set("ceDashProjectCount",projects.error?"—":projects.count??(projects.data||[]).length);
   const rows=entries.data||[];
   let total=0,approved=0,pending=0;
   rows.forEach(row=>{total+=minutesFor(row);if(row.approval_status==="approved")approved++;if(row.approval_status==="pending")pending++;});
   const hours=entries.error?"—":(total/60).toLocaleString("hu-HU",{maximumFractionDigits:1})+" óra";
   set("ceDashHours",hours);set("ceDashHoursPanel",hours);
   set("ceDashApproved",entries.error?"—":approved);set("ceDashApprovedPanel",entries.error?"—":approved);set("ceDashPending",entries.error?"—":pending);
   const ring=$("ceDashApproved")?.closest(".ce-dashboard-ring");
   if(ring){const pct=rows.length?Math.round(approved/rows.length*100):0;ring.style.background="radial-gradient(circle,#172333 58%,transparent 60%),conic-gradient(#ef3151 0 "+pct+"%,rgba(255,255,255,.1) "+pct+"% 100%)";}
   const vehicleHost=$("ceDashVehicleList");
   if(vehicleHost)vehicleHost.innerHTML=vehicles.error?'<p class="ce-dash-empty">A járműadatok most nem tölthetők be.</p>':(vehicles.data||[]).map(v=>'<div class="ce-dash-list-row"><span><strong>'+escape([v.plate,v.make,v.model].filter(Boolean).join(" · ")||v.display_name||"Céges jármű")+'</strong><small>'+escape(v.inspection_expiry_date?"Műszaki: "+v.inspection_expiry_date:"Aktív jármű")+'</small></span><i class="ce-dash-status-dot"></i></div>').join("")||'<p class="ce-dash-empty">Nincs aktív jármű rögzítve.</p>';
   const projectHost=$("ceDashProjectList");
   if(projectHost)projectHost.innerHTML=projects.error?'<p class="ce-dash-empty">A projektlista most nem tölthető be.</p>':(projects.data||[]).map(p=>'<div class="ce-dash-list-row"><span><strong>'+escape(p.name||"Névtelen projekt")+'</strong><small>Aktív projekt</small></span><b>›</b></div>').join("")||'<p class="ce-dash-empty">Még nincs aktív céges projekt.</p>';
   const noticeHost=$("ceDashNoticeList");
   if(noticeHost)noticeHost.innerHTML=notices.error?'<p class="ce-dash-empty">Az értesítések most nem tölthetők be.</p>':(notices.data||[]).map(n=>'<div class="ce-dash-list-row"><span><strong>'+escape(n.title||"Értesítés")+'</strong><small>'+escape(n.body||"")+'</small></span><i class="ce-dash-status-dot '+(n.read_at?"is-read":"")+'"></i></div>').join("")||'<p class="ce-dash-empty">Nincs új értesítés.</p>';
   const orgName=$("companyWorkspaceName")?.textContent?.trim();if(orgName)set("ceDashOrganizationName",orgName);
   set("ceDashUpdated",errors?"Betöltési hiba: "+failed.map(([name,result])=>name+" ("+result.error.message+")").join(" · "):"Élő céges adatok · frissítve");
  }catch(error){set("ceDashUpdated","Az áttekintés frissítése nem sikerült");console.warn("MYSHIFT CÉGES dashboard:",error?.message||error);}
  finally{running=false;}
 }
 function hook(){
  if(typeof window.showPage==="function"&&!window.showPage.__ceDashHook){const original=window.showPage;const wrapped=function(page){const result=original.apply(this,arguments);if(page==="home")void render();return result;};wrapped.__ceDashHook=true;window.showPage=wrapped;}
  if(typeof myshiftCompanyShowPage==="function"&&!myshiftCompanyShowPage.__ceDashHook){const original=myshiftCompanyShowPage;const wrapped=function(page){const result=original.apply(this,arguments);if(page==="home")void render();return result;};wrapped.__ceDashHook=true;myshiftCompanyShowPage=wrapped;}
  if(typeof window.MYSHIFT_RUNTIME!=="undefined"&&window.MYSHIFT_RUNTIME.subscribe)window.MYSHIFT_RUNTIME.subscribe(()=>void render());
  void render();
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",hook,{once:true});else hook();
 window.myshiftCompanyRefreshDashboard=render;
})();