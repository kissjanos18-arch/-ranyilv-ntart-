
const $=id=>document.getElementById(id);
const today=()=>{
 let d=new Date();
 let y=d.getFullYear();
 let m=String(d.getMonth()+1).padStart(2,"0");
 let day=String(d.getDate()).padStart(2,"0");
 return `${y}-${m}-${day}`;
};
let works=JSON.parse(localStorage.getItem("works")||localStorage.getItem("mp_works")||"[]");
let drives=JSON.parse(localStorage.getItem("drives")||"[]");
let garageVehicles=(()=>{try{return JSON.parse(localStorage.getItem("myshift_garage_vehicles_v1")||"[]")}catch(e){return []}})();
let settings={
 commuteDistance:0,
 commuteRate:30,
 kmRate:7,
 ...(()=>{const old=JSON.parse(localStorage.getItem("settings")||localStorage.getItem("mp_settings")||"{}");return {...old,rate:old.rate??old.hourlyRate,overtime:old.overtime??old.overtimePercent,sick:old.sick??old.sickPercent,vacation:old.vacation??old.vacationAllowance};})()
};
  let projects=JSON.parse(localStorage.getItem("projects")||"[]").map(p=>
 typeof p==="string"?{name:p,hours:8}:p
);

let selectedDate = today();
  let selectedDriveDate = today();
let driveCalendarMonth = new Date();
function persist(){
 localStorage.setItem("works",JSON.stringify(works));
 localStorage.setItem("drives",JSON.stringify(drives));
 localStorage.setItem("myshift_garage_vehicles_v1",JSON.stringify(garageVehicles));
 localStorage.setItem("projects",JSON.stringify(projects));

 let status=$("saveStatus");
 if(status){
  status.textContent="● Adatok mentve";
  status.style.color="#55d982";
 }
}
  function fmt(n){return Number(n||0).toLocaleString("hu-HU",{minimumFractionDigits:2,maximumFractionDigits:2})}
function money(n){return Math.round(n||0).toLocaleString("hu-HU")+" Ft"}
function hours(e){
 if(!e || e.category!=="Munka")return 0;
 if(!e.start || !e.end)return 0;

 let [sh,sm]=e.start.split(":").map(Number);
 let [eh,em]=e.end.split(":").map(Number);

 if(!Number.isFinite(sh)||!Number.isFinite(sm)||
    !Number.isFinite(eh)||!Number.isFinite(em))return 0;

 let a=sh*60+sm;
 let b=eh*60+em;

 if(b<a)b+=1440;

 return Math.max(0,(b-a-(Number(e.breakMinutes)||0))/60);
}
function overtime(e){return Math.max(0,hours(e)-(Number(e.planned)||0))}
function monthEntries(m){return works.filter(e=>e.date.startsWith(m))}
function currentMonth(){return selectedDate.slice(0,7)}
function changeTimelineDate(delta){
 let input=$("timelineDate");
 let d=new Date((input?.value||today())+"T12:00:00");
 d.setDate(d.getDate()+delta);
 if(input)input.value=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
 renderDailyTimeline();
}
function renderDailyTimeline(){
 const input=$("timelineDate");
 if(!input)return;
 const date=input.value||today();
 input.value=date;
 const entry=works.find(e=>e.date===date);
 const trips=drives.filter(e=>e.date===date).slice().sort((a,b)=>(a.departure||"").localeCompare(b.departure||""));
 const safeTimeline=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
 const dateLabel=new Date(date+"T12:00:00").toLocaleDateString("hu-HU",{weekday:"long",year:"numeric",month:"long",day:"numeric"});
 $("timelineDateTitle").textContent=dateLabel;
 const workHours=entry?hours(entry):0;
 const driveHours=trips.reduce((sum,t)=>sum+duration(t.departure,t.arrival),0);
 const km=trips.reduce((sum,t)=>sum+Number(t.km||0),0);
 const breakHours=entry?Math.max(0,Number(entry.breakMinutes)||0)/60:0;
 const overtimeHours=entry?overtime(entry):0;
 $("timelineSummary").innerHTML=[
  ["Ledolgozott idő",fmt(workHours)+" óra","◷"],
  ["Szünet",fmt(breakHours)+" óra","Ⅱ"],
  ["Vezetés",fmt(driveHours)+" óra","↗"],
  ["Túlóra",fmt(overtimeHours)+" óra","+"],
  ["Megtett út",fmt(km)+" km","⌁"]
 ].map(([label,value,icon])=>'<article class="timeline-stat"><span class="timeline-stat-icon">'+icon+'</span><small>'+label+'</small><strong>'+value+'</strong></article>').join("");
 const events=[];
 if(entry&&entry.category==="Munka"){
  const start=entry.start||"08:00",end=entry.end||"16:00";
  events.push({time:start,title:"Munkakezdés",detail:entry.workplace||"Munkavégzés",kind:"work",order:timeMinutes(start)});
  if(Number(entry.breakMinutes)>0){
   const startMin=timeMinutes(start),endMin=timeMinutes(end);
   const midpoint=(startMin+((endMin<startMin?endMin+1440:endMin)-startMin)/2);
   const breakStart=((Math.round(midpoint-Number(entry.breakMinutes)/2)+1440)%1440);
   events.push({time:minutesTime(breakStart),title:"Szünet",detail:fmt(Number(entry.breakMinutes)/60)+" óra",kind:"break",order:breakStart});
  }
  events.push({time:end,title:"Munka vége",detail:fmt(workHours)+" ledolgozott óra",kind:"finish",order:timeMinutes(end)});
 }
 trips.forEach(t=>{
  events.push({time:t.departure||"—",title:"Indulás",detail:(t.note||"Vezetési nap")+(t.km!=null?" · "+fmt(t.km)+" km":""),kind:"drive",order:timeMinutes(t.departure)});
  events.push({time:t.arrival||"—",title:"Érkezés",detail:"Vezetés vége",kind:"arrival",order:timeMinutes(t.arrival)});
 });
 events.sort((a,b)=>a.order-b.order);
 if(!entry&&!trips.length){
  $("dailyTimelineContent").innerHTML='<div class="timeline-empty"><span>◷</span><strong>Erre a napra még nincs adat</strong><p>Rögzíts munkaidőt a Naptárban vagy utat a Vezetés menüben, és itt automatikusan megjelenik.</p><button class="primary" type="button" onclick="showPage(\'calendar\')">Megnyitom a naptárat</button></div>';
  return;
 }
 const categoryText=entry&&entry.category!=="Munka"?'<div class="timeline-category-note">'+safeTimeline(entry.category)+(entry.leaveHours?' · '+fmt(entry.leaveHours)+' óra':'')+'</div>':"";
 $("dailyTimelineContent").innerHTML=categoryText+'<div class="timeline-events">'+events.map((e,i)=>'<div class="timeline-event"><div class="timeline-event-time">'+safeTimeline(e.time)+'</div><div class="timeline-event-rail"><i class="timeline-dot dot-'+e.kind+'"></i>'+(i<events.length-1?'<span></span>':"")+'</div><div class="timeline-event-card"><strong>'+safeTimeline(e.title)+'</strong><small>'+safeTimeline(e.detail)+'</small></div></div>').join("")+'</div>';
}
function timeMinutes(value){
 if(!value||!value.includes(":"))return 0;
 const [h,m]=value.split(":").map(Number);
 return (h||0)*60+(m||0);
}
function minutesTime(value){
 const n=((value%1440)+1440)%1440;
 return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
}
function showPage(p){
 const target=$(p);
 if(!target || !target.classList.contains("page")) return;

 // Hide every page with an explicit priority so layout-specific grid/flex
 // rules can never expose another section at the same time.
 document.querySelectorAll(".page").forEach(page=>{
  page.classList.add("hidden");
  page.style.setProperty("display","none","important");
  page.setAttribute("aria-hidden","true");
 });

 target.classList.remove("hidden");
 target.classList.remove("page-enter");
 target.style.removeProperty("display");
 target.setAttribute("aria-hidden","false");

 // A single immediate reset prevents the viewport from moving twice
 // when both the window and the main content area are scrollable.
 window.scrollTo({top:0,left:0,behavior:"auto"});
 const mainContent=document.querySelector("main");
 if(mainContent)mainContent.scrollTo({top:0,left:0,behavior:"auto"});

 document.querySelectorAll("nav button[data-page]").forEach(button=>{
  const active=button.dataset.page===p;
  button.classList.toggle("active",active);
  button.setAttribute("aria-current",active?"page":"false");
 });
 // Keep the mobile category visibly selected for the currently open page.
 syncMobileActiveGroup(p);

 if(p==="timeline")renderDailyTimeline();
 if(p==="garage")renderGarage();
 if(p==="calendar")renderProjectOptions();
 if(p==="home"){renderHome();renderWatchdog();}
 if(p==="statistics")renderStatistics();
 if(p==="settings")renderAchievementsPreview();
 if(p==="projects")renderProjects();
 if(p==="monthly")renderMonthly();
 if(p==="yearly")renderYearly();
 if(p==="driving"){
  renderDriveVehicleOptions();
  driveCalendarMonth=new Date(today()+"T12:00:00");
  selectedDriveDate=today();
  renderDrives();
  renderDriveGps();
 }
}
function syncMobileActiveGroup(page){
 const nav=document.querySelector("nav.glass-nav");if(!nav)return;
 const pageGroups={
  "home":"", "calendar":"MUNKAVÉGZÉS","timeline":"MUNKAVÉGZÉS","driving":"MUNKAVÉGZÉS",
  "garage":"JÁRMŰVEK","monthly":"PÉNZÜGYEK","vault":"PÉNZÜGYEK",
  "statistics":"ELEMZÉSEK","yearly":"ELEMZÉSEK","projects":"PROJEKTEK","settings":"RENDSZER"
 };
 const activeLabel=pageGroups[page]||"";
 nav.querySelectorAll(".nav-group").forEach(group=>{
  const label=(group.querySelector(".nav-group-label")?.textContent||"").trim().toUpperCase();
  const active=!!activeLabel&&label===activeLabel;
  // A kategóriagomb a nav-group ELŐTTI testvér elem, nem annak gyereke.
  const previous=group.previousElementSibling;
  const toggle=previous?.classList.contains("mobile-group-toggle")
   ? previous
   : group.querySelector(".mobile-group-toggle");
  if(toggle){
   toggle.classList.toggle("active",active);
   toggle.setAttribute("aria-current",active?"location":"false");
   toggle.dataset.activePage=active?page:"";
  }
 });
}
function setupMobileGroupNavigation(){
 const nav=document.querySelector("nav.glass-nav");
 if(!nav||nav.dataset.mobileGroupsReady==="true")return;
 nav.dataset.mobileGroupsReady="true";
 const iconPaths={
  home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>',
  timeline:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M4 5 2.8 6.2"/>',
  driving:'<path d="m5 11 1.5-5h11L19 11"/><path d="M3 11h18v8H3z"/><path d="M5 19v2M19 19v2M3 15h3m12 0h3"/><circle cx="7.5" cy="15" r="1"/><circle cx="16.5" cy="15" r="1"/>',
  garage:'<path d="M3 10 12 3l9 7v11H3z"/><path d="M7 21v-8h10v8M7 16h10M7 18.5h10"/><path d="M9 10h6"/>',
  monthly:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M7 14h4m-4 3h7M16 14h2"/>',
  statistics:'<path d="M4 20V11h4v9M10 20V4h4v16M16 20v-7h4v7"/><path d="M2 20h20"/>',
  yearly:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M7 2v4m10-4v4M3 9h18"/><path d="M7 13h3m4 0h3M7 17h3"/>',
  projects:'<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z"/><path d="M3 10h18"/>',
  vault:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9h16"/><circle cx="12" cy="14" r="2"/><path d="M12 12v4"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.4-1.8 1.8-1.5-1.5a7.8 7.8 0 0 1-2 .8V20h-2.6v-2.1a7.8 7.8 0 0 1-2-.8l-1.5 1.5-1.8-1.8 1.5-1.5a7.8 7.8 0 0 1-.8-2H6.3v-2.6h2.1a7.8 7.8 0 0 1 .8-2L7.7 7.2l1.8-1.8L11 6.9a7.8 7.8 0 0 1 2-.8V4h2.6v2.1a7.8 7.8 0 0 1 2 .8l1.5-1.5 1.8 1.8-1.5 1.5a7.8 7.8 0 0 1 .8 2h2.1v2.6h-2.1a7.8 7.8 0 0 1-.8 2z"/>',
  work:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2"/>',
  money:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M7 9h.01M17 15h.01"/>',
  insights:'<path d="M4 19V5m0 14h16"/><path d="m7 15 4-4 3 2 5-6"/><path d="M16 7h3v3"/>',
  folder:'<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z"/><path d="M3 10h18"/>',
  system:'<path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="2"/>'
 };
 const svg=key=>'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+(iconPaths[key]||iconPaths.work)+'</svg>';
 const pageIcons={home:"home",calendar:"calendar",timeline:"timeline",driving:"driving",garage:"garage",monthly:"monthly",statistics:"statistics",yearly:"yearly",projects:"projects",vault:"vault",settings:"settings"};
 nav.querySelectorAll("button[data-page]").forEach(button=>{
  const key=pageIcons[button.dataset.page];
  const icon=button.querySelector(".nav-icon");
  if(key&&icon)icon.innerHTML=svg(key);
 });
 const configs={
  "MUNKAVÉGZÉS":["Munkavégzés","work"],"JÁRMŰVEK":["Járművek","driving"],
  "PÉNZÜGYEK":["Pénzügyek","money"],"ELEMZÉSEK":["Elemzések","insights"],
  "PROJEKTEK":["Projektek","folder"],"RENDSZER":["Rendszer","system"]
 };
 const groups=[...nav.querySelectorAll(".nav-group")];
 groups.forEach(group=>{
  const label=group.querySelector(".nav-group-label");
  const config=configs[(label?.textContent||"").trim().toUpperCase()];if(!config)return;
  const toggle=document.createElement("button");
  toggle.type="button";toggle.className="mobile-group-toggle";
  toggle.setAttribute("aria-expanded","false");
  toggle.innerHTML='<span class="nav-icon">'+svg(config[1])+'</span><span>'+config[0]+'</span>';
  toggle.addEventListener("click",event=>{
   event.stopPropagation();
   const willOpen=!group.classList.contains("mobile-open");
   groups.forEach(other=>{
    other.classList.toggle("mobile-open",other===group&&willOpen);
    const t=other.querySelector(".mobile-group-toggle");
    if(t){t.setAttribute("aria-expanded",String(other===group&&willOpen));}
   });
   syncMobileActiveGroup(document.querySelector("nav button[data-page][aria-current='page']")?.dataset.page||"home");
  });
  nav.insertBefore(toggle,group);
 });
 document.addEventListener("click",event=>{
  if(nav.contains(event.target))return;
  groups.forEach(group=>{
   group.classList.remove("mobile-open");
   const toggle=group.querySelector(".mobile-group-toggle");
   if(toggle)toggle.setAttribute("aria-expanded","false");
  });
  syncMobileActiveGroup(document.querySelector("nav button[data-page][aria-current='page']")?.dataset.page||"home");
 });
 nav.addEventListener("click",event=>{
  const pageButton=event.target.closest("button[data-page]");
  if(!pageButton)return;
  groups.forEach(group=>{
   group.classList.remove("mobile-open");
   const toggle=group.querySelector(".mobile-group-toggle");
   if(toggle)toggle.setAttribute("aria-expanded","false");
  });
  syncMobileActiveGroup(pageButton.dataset.page);
 });
}
setupMobileGroupNavigation();
/* A menüoldal-váltást közvetlenül a gombok kezelik, így nem függ
   a nav eseménydelegálásától vagy az ikonokra érkező kattintástól. */

  
function loadSettings(){
 $("employeeName").value=settings.name||"Kiss János";
 $("hourlyRate").value=settings.rate??3000;
 $("overtimePercent").value=settings.overtime??150;
 $("sickPercent").value=settings.sick??70;
 $("holidayPercent").value=settings.holiday??100;
 $("vacationAllowance").value=settings.vacation??25;
 $("monthlyGoalHours").value=settings.monthlyGoal??168;

 $("commuteDistance").value=settings.commuteDistance??0;
 $("commuteRate").value=settings.commuteRate??30;
 $("kmRate").value=settings.kmRate??7;

 $("reminderEnabled").checked=settings.reminderEnabled===true;
 $("reminderTime").value=settings.reminderTime||"18:00";
 $("achievementsEnabled").checked=settings.achievementsEnabled===true;
 renderAchievementsPreview();
 updateHeader();
}
function updateHeader(){$("heading").textContent=settings.name||"Munkaidő-nyilvántartó"}
function exportBackup(){
 const backup={
  app:"Munkaidő-nyilvántartó",
  version:1,
  createdAt:new Date().toISOString(),
  works:works,
  drives:drives,
  projects:projects,
  settings:settings,
  garageVehicles:garageVehicles
 };

 const blob=new Blob(
  [JSON.stringify(backup,null,2)],
  {type:"application/json"}
 );

 const url=URL.createObjectURL(blob);
 const a=document.createElement("a");

 a.href=url;
 a.download="munkaido-mentes-"+new Date().toISOString().slice(0,10)+".json";

 document.body.appendChild(a);
 a.click();
 a.remove();

 setTimeout(()=>URL.revokeObjectURL(url),1000);

 alert("A biztonsági mentés letöltése elindult.");
}

function importBackup(event){
 const file=event.target.files?.[0];
 const input=event.target;

 if(!file)return;

 const reader=new FileReader();

 reader.onload=()=>{
  try{
   const data=JSON.parse(reader.result);

   if(
    !data ||
    !Array.isArray(data.works) ||
    !Array.isArray(data.drives) ||
    !Array.isArray(data.projects) ||
    !data.settings ||
    typeof data.settings!=="object" ||
    Array.isArray(data.settings)
   ){
    throw new Error("Hibás mentés");
   }

   if(!confirm(
    "A visszaállítás lecseréli a jelenlegi munkaidő-, vezetési, projekt- és beállításadatokat. Folytatod?"
   )){
    input.value="";
    return;
   }

   works=data.works;
   drives=data.drives;
   projects=data.projects.map(p=>
    typeof p==="string"?{name:p,hours:8}:p
   );
   settings=data.settings;
   garageVehicles=Array.isArray(data.garageVehicles)?data.garageVehicles:[];

   persist();
   localStorage.setItem("settings",JSON.stringify(settings));

   alert("A biztonsági mentés visszaállítása sikerült.");
   location.reload();

  }catch(error){
   alert("A mentés nem olvasható vagy nem megfelelő formátumú.");
  }

  input.value="";
 };

 reader.onerror=()=>{
  alert("A fájl beolvasása nem sikerült.");
  input.value="";
 };

 reader.readAsText(file);
}
  function exportBackup(){
 const backup={
  app:"Munkaidő-nyilvántartó",
  version:1,
  createdAt:new Date().toISOString(),
  works:works,
  drives:drives,
  projects:projects,
  settings:settings
 };

 const blob=new Blob(
  [JSON.stringify(backup,null,2)],
  {type:"application/json"}
 );

 const url=URL.createObjectURL(blob);
 const a=document.createElement("a");

 a.href=url;
 a.download="munkaido-mentes-"+today()+".json";

 document.body.appendChild(a);
 a.click();
 a.remove();

 URL.revokeObjectURL(url);

 alert("A biztonsági mentés letöltése elindult.");
}

function importBackup(event){
 const file=event.target.files?.[0];
 if(!file)return;

 const reader=new FileReader();

 reader.onload=()=>{
  try{
   const data=JSON.parse(reader.result);

   if(
    !data ||
    !Array.isArray(data.works) ||
    !Array.isArray(data.drives) ||
    !Array.isArray(data.projects) ||
    !data.settings ||
    typeof data.settings!=="object"
   ){
    throw new Error("Hibás mentés");
   }

   if(!confirm(
    "A visszaállítás lecseréli a jelenlegi munkaidő-, vezetési-, projekt- és beállításadatokat. Folytatod?"
   ))return;

   works=data.works;
   drives=data.drives;
   projects=data.projects.map(p=>
    typeof p==="string"?{name:p,hours:8}:p
   );
   settings=data.settings;

   persist();
   localStorage.setItem("settings",JSON.stringify(settings));

   alert("A biztonsági mentés visszaállítása sikerült.");
   location.reload();

  }catch(error){
   alert("A mentés nem olvasható vagy nem megfelelő formátumú.");
  }
 };

 reader.onerror=()=>{
  alert("A fájl beolvasása nem sikerült.");
 };

 reader.readAsText(file);
 event.target.value="";
}
  function saveSettings(){
 settings={
  ...settings,
  name:$("employeeName").value,
  rate:Number($("hourlyRate").value)||0,
  overtime:Number($("overtimePercent").value)||150,
  sick:Number($("sickPercent").value)||70,
  holiday:Math.max(0,Number($("holidayPercent").value)||0),
  vacation:Number($("vacationAllowance").value)||0,
  monthlyGoal:Math.max(1,Number($("monthlyGoalHours").value)||168),
  commuteDistance:Number($("commuteDistance").value)||0,
  commuteRate:Number($("commuteRate").value)||30,
  kmRate:Number($("kmRate").value)||7,
  reminderEnabled:$("reminderEnabled").checked,
  reminderTime:$("reminderTime").value||"18:00",
  achievementsEnabled:$("achievementsEnabled").checked
 };

 localStorage.setItem("settings",JSON.stringify(settings));
 updateHeader();
 renderAll();
 showSaveFeedback("Beállítások elmentve");
}
function changeMonth(delta){
 let d=new Date(selectedDate+"T12:00:00");d.setMonth(d.getMonth()+delta);selectedDate=d.toISOString().slice(0,10);renderCalendar();
}
function getHungarianEasterSunday(year){
 // Meeus/Jones/Butcher algorithm: Gregorian Easter Sunday.
 const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
 const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
 const month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;
 return new Date(year,month-1,day,12);
}
function getHungarianCalendarDayInfo(date){
 const [year,month,day]=date.split("-").map(Number);
 const easter=getHungarianEasterSunday(year);
 const goodFriday=new Date(easter);goodFriday.setDate(easter.getDate()-2);
 const easterMonday=new Date(easter);easterMonday.setDate(easter.getDate()+1);
 const whitMonday=new Date(easter);whitMonday.setDate(easter.getDate()+50);
 const key=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
 const holidays={
  [year+"-01-01"]:"Újév",
  [year+"-03-15"]:"Nemzeti ünnep",
  [key(goodFriday)]:"Nagypéntek",
  [key(easterMonday)]:"Húsvéthétfő",
  [year+"-05-01"]:"A munka ünnepe",
  [key(whitMonday)]:"Pünkösdhétfő",
  [year+"-08-20"]:"Államalapítás ünnepe",
  [year+"-10-23"]:"Nemzeti ünnep",
  [year+"-11-01"]:"Mindenszentek",
  [year+"-12-25"]:"Karácsony",
  [year+"-12-26"]:"Karácsony másnapja"
 };
 if(holidays[date])return {className:"public-holiday",label:holidays[date]};
 // Officially ordered changes for 2026. The December change was repealed
 // by 4/2026. (XI. 13.) SZCSM, effective 2026-11-14.
 const shifted={
  "2026-01-10":{className:"makeup-workday",label:"Áthelyezett munkanap"},
  "2026-08-08":{className:"makeup-workday",label:"Áthelyezett munkanap"},
 };
 return shifted[date]||null;
}
function renderCalendar(){
 let d=new Date(selectedDate+"T12:00:00"),y=d.getFullYear(),m=d.getMonth();
 $("monthTitle").textContent=d.toLocaleDateString("hu-HU",{year:"numeric",month:"long"});
 let first=new Date(y,m,1),offset=(first.getDay()+6)%7,days=new Date(y,m+1,0).getDate();
 let html=["H","K","Sze","Cs","P","Szo","V"].map(x=>`<div class="dayname">${x}</div>`).join("");
 for(let i=0;i<offset;i++)html+='<div></div>';
 for(let day=1;day<=days;day++){
  let date=`${y}-${String(m+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
  let e=works.find(x=>x.date===date);
let cls="";
if(e){
 if(e.category==="Szabadság") cls="vacation";
 else if(e.category==="Betegszabadság") cls="sick";
 else if(e.category==="Nem dolgoztam") cls="off";
 else if(e.category==="Munka") cls=overtime(e)>0?"overtime":"work";
}
const todayClass=date===new Date().toISOString().slice(0,10)?"today":"";
const dayInfo=getHungarianCalendarDayInfo(date);
const specialClass=dayInfo?" "+dayInfo.className:"";
const dayLabel=dayInfo?dayInfo.label:"";
const title=[e?e.category:"Nincs bejegyzés",dayLabel].filter(Boolean).join(" · ");
const workHours=e&&e.category==="Munka"?hours(e):0;
const extraHours=e&&e.category==="Munka"?overtime(e):0;
const dayDetail=e&&e.category==="Munka"
 ? `<span class="calendar-day-hours">${fmt(workHours)} óra</span>${extraHours>0?`<span class="calendar-day-overtime">+${fmt(extraHours)} túlóra</span>`:""}`
 : e&&e.category==="Szabadság"?'<span class="calendar-day-status vacation">SZABADSÁG</span>'
 : e&&e.category==="Betegszabadság"?'<span class="calendar-day-status sick">BETEGNAP</span>'
 : e&&e.category==="Nem dolgoztam"?'<span class="calendar-day-status off">PIHENŐ</span>'
 : "";
html+=`<button type="button" class="day ${cls}${specialClass} ${todayClass} ${date===selectedDate?"selected":""}" title="${title}" aria-label="${date} — ${title}${workHours>0?", "+fmt(workHours)+" óra":""}" onclick="selectDay('${date}')"><span class="calendar-day-number">${day}</span>${dayDetail}</button>`;
 }
 $("calendarGrid").innerHTML=html;
 let month=monthEntries(selectedDate.slice(0,7)),normal=month.reduce((s,e)=>s+Math.max(0,hours(e)-overtime(e)),0),extra=month.reduce((s,e)=>s+overtime(e),0),pay=calculate(month).total;
let workDays=month.filter(e=>e.category==="Munka").length;
let vacationDays=month.filter(e=>e.category==="Szabadság").length;
let sickDays=month.filter(e=>e.category==="Betegszabadság").length;

$("topMetrics").innerHTML=
 metricHTML("Ledolgozott idő",fmt(normal+extra)+" óra")+
 metricHTML("Túlóra",fmt(extra)+" óra")+
 metricHTML("Ledolgozott napok",workDays+" nap")+
 metricHTML("Szabadság",vacationDays+" nap")+
 metricHTML("Betegszabadság",sickDays+" nap");
 animateCountUps($("topMetrics"));
  renderWeek();
}
function metricHTML(t,v){return `<div class="metric"><small>${t}</small><strong data-countup>${v}</strong></div>`}
function animateCountUps(root){
 if(!root||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 root.querySelectorAll("[data-countup]").forEach(node=>{
  if(node.dataset.counted==="true")return;
  const original=node.textContent||"";
  const match=original.match(/[-+]?\d[\d\s\u00a0]*(?:[,.]\d+)?/);
  if(!match)return;
  const raw=match[0].replace(/[\s\u00a0]/g,"").replace(",",".");
  const target=Number(raw);
  if(!Number.isFinite(target))return;
  const decimals=(raw.split(".")[1]||"").length;
  const before=original.slice(0,match.index),after=original.slice(match.index+match[0].length);
  node.dataset.counted="true";
  const start=performance.now(),duration=620;
  const tick=now=>{
   const progress=Math.min(1,(now-start)/duration),eased=1-Math.pow(1-progress,3);
   const value=target*eased;
   node.textContent=before+value.toLocaleString("hu-HU",{minimumFractionDigits:decimals,maximumFractionDigits:decimals})+after;
   if(progress<1)requestAnimationFrame(tick);
  };
  node.textContent=before+(0).toLocaleString("hu-HU",{minimumFractionDigits:decimals,maximumFractionDigits:decimals})+after;
  requestAnimationFrame(tick);
 });
}
function selectDay(date){selectedDate=date;let e=works.find(x=>x.date===date);loadWork(e);renderCalendar()}
function newWork(){editDate=null;loadWork(null)}
function quickNewWorkToday(){
 const date=today();
 showPage("calendar");
 selectedDate=date;
 renderCalendar();
 selectDay(date);
 requestAnimationFrame(()=>{
  const panel=$("calendarEditorPanel");
  if(panel)panel.scrollIntoView({behavior:"smooth",block:"start"});
  $("workDate")?.focus({preventScroll:true});
 });
}
function loadWork(e){
 let date=e?.date||selectedDate;
 $("workDate").value=date;
 $("category").value=e?.category||"Munka";
 $("start").value=e?.start||"08:00";
 $("end").value=e?.end||"16:00";
 $("breakMinutes").value=e?.breakMinutes??0;
 $("planned").value=e?.planned??8;

 let oldPlace=e?.workplace||"Műhely";
 renderProjectOptions(oldPlace);
 $("workplace").value=oldPlace;
$("dailyTask").value=e?.dailyTask||"";
 $("bonus").value=e?.bonus??0;
 $("leaveHours").value=e?.leaveHours??8;

 $("commuteTo").checked=e?.commuteTo===true;
 $("commuteHome").checked=e?.commuteHome===true;

 $("commuteOptions").style.display=
  ($("category").value==="Munka" && oldPlace && oldPlace!=="Műhely")
  ?"block":"none";

 editDate=e?date:null;
 $("deleteWorkButton").classList.toggle("hidden",!e);
 toggleWorkFields();
 preview();
}
function toggleWorkFields(){
 let c=$("category").value;

 $("workFields").classList.toggle("hidden",c!=="Munka");

 $("leaveFields").classList.toggle(
  "hidden",
  c!=="Szabadság" && c!=="Betegszabadság"
 );

 let place=$("workplace").value;
 let showCommute=c==="Munka" && place!=="" && place!=="Műhely";

 $("commuteOptions").style.display=showCommute?"block":"none";

 if(!showCommute){
  $("commuteTo").checked=false;
  $("commuteHome").checked=false;
 }
}
function preview(){
 let e={category:"Munka",start:$("start").value,end:$("end").value,breakMinutes:$("breakMinutes").value};
 $("workedPreview").textContent="Ledolgozott idő: "+fmt(hours(e))+" óra";
}
["start","end","breakMinutes"].forEach(id=>$(id).addEventListener("input",preview));
function copyPreviousWorkday(){
 let targetDate=$("workDate").value;

 if(!targetDate){
  alert("Először válassz ki egy napot!");
  return;
 }

 let previous=works
  .filter(e=>e.date<targetDate && e.category==="Munka")
  .sort((a,b)=>b.date.localeCompare(a.date))[0];

 if(!previous){
  alert("Nem található korábbi munkanap!");
  return;
 }

 $("category").value=previous.category;
 $("start").value=previous.start||"08:00";
 $("end").value=previous.end||"16:00";
 $("breakMinutes").value=previous.breakMinutes??0;
 $("planned").value=previous.planned??8;
 $("bonus").value=previous.bonus??0;
 $("leaveHours").value=previous.leaveHours??0;

 renderProjectOptions(previous.workplace||"");
 $("workplace").value=previous.workplace||"";

 toggleWorkFields();
 preview();

 alert("Az előző munkanap adatai átvéve!");
}
  function startWorkNow(){
 let now=new Date();
 let time=String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0");

 $("start").value=time;
 preview();
}

function endWorkNow(){
 let now=new Date();
 let time=String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0");

 $("end").value=time;
 preview();
}
  function checkSmartFlow(){
 const status=$("smartFlowStatus");
 if(!status)return;
 const issues=[];
 if(!$("workDate").value)issues.push("nincs kiválasztva dátum");
 if($("category").value==="Munka"){
  const start=$("start").value,end=$("end").value;
  if(!start||!end)issues.push("hiányzik a kezdés vagy a befejezés");
  if(Number($("breakMinutes").value)<0)issues.push("a szünet nem lehet negatív");
  if(Number($("breakMinutes").value)>1440)issues.push("a szünet túl hosszú");
  if(!$("workplace").value)issues.push("nincs megadva munkavégzési hely");
 }
 status.classList.remove("is-warning","is-good");
 if(issues.length){
  status.classList.add("is-warning");
  status.textContent="Ellenőrizendő: "+issues.join("; ")+".";
 }else{
  status.classList.add("is-good");
  status.textContent="Az alapadatok rendben vannak, a bejegyzés menthető.";
 }
}
function showSaveFeedback(message){
 const status=$("saveStatus");
 if(status){
  status.textContent="✓ Adatok mentve";
  status.classList.add("save-feedback");
 }
 let toast=$("myshift-save-toast");
 if(!toast){
  toast=document.createElement("div");
  toast.id="myshift-save-toast";
  toast.setAttribute("role","status");
  toast.setAttribute("aria-live","polite");
  toast.innerHTML='<span class="save-check"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg></span><span class="save-message"></span>';
  document.body.appendChild(toast);
 }
 toast.querySelector(".save-message").textContent=message;
 toast.classList.remove("visible");
 void toast.offsetWidth;
 toast.classList.add("visible");
 clearTimeout(showSaveFeedback.timer);
 showSaveFeedback.timer=setTimeout(()=>{
  toast.classList.remove("visible");
  if(status){status.textContent="● Adatok mentve";status.classList.remove("save-feedback")}
 },2600);
}
function getTotalWorkedHours(entries){
 return entries.filter(e=>e?.category==="Munka").reduce((sum,e)=>sum+hours(e),0);
}
function showMilestoneCelebration(hoursReached){
 const existing=$("myshift-milestone");if(existing)existing.remove();
 const colors=["#ffe7a1","#f4bd4e","#fff7d8","#d88a26","#fff"];
 const confetti=Array.from({length:86},(_,i)=>{
  const x=(i*47)%100,w=3+(i%4)*2,h=7+(i%5)*3,delay=((i*17)%30)/10,duration=4.5+((i*11)%30)/10,drift=((i*23)%240)-120;
  return '<i style="--x:'+x+'%;--w:'+w+'px;--h:'+h+'px;--c:'+colors[i%colors.length]+';--r:'+(i*31%360)+'deg;--delay:'+delay+'s;--d:'+duration+'s;--drift:'+drift+'px"></i>';
 }).join("");
 const sparks=Array.from({length:28},(_,i)=>'<i style="--delay:'+((i%9)*.13)+'s;--angle:'+(i*47)+'deg;--distance:'+(110+(i%6)*24)+'px"></i>').join("");
 const overlay=document.createElement("div");
 overlay.id="myshift-milestone";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-modal","true");overlay.setAttribute("aria-label","MYSHIFT mérföldkő elérése");
 overlay.innerHTML='<div class="milestone-backdrop"><div class="milestone-rays"></div></div><div class="milestone-energy"></div><div class="milestone-shockwave"></div><div class="milestone-pillars"><i style="--delay:0s"></i><i style="--delay:0.045s"></i><i style="--delay:0.09s"></i><i style="--delay:0.135s"></i><i style="--delay:0.18s"></i><i style="--delay:0.22499999999999998s"></i><i style="--delay:0.27s"></i><i style="--delay:0.315s"></i><i style="--delay:0.36s"></i><i style="--delay:0.40499999999999997s"></i><i style="--delay:0.44999999999999996s"></i><i style="--delay:0.495s"></i><i style="--delay:0.54s"></i><i style="--delay:0.585s"></i><i style="--delay:0.63s"></i><i style="--delay:0.6749999999999999s"></i><i style="--delay:0.72s"></i></div><div class="milestone-confetti">'+confetti+'</div><div class="milestone-sparks">'+sparks+'</div><section class="milestone-card"><div class="milestone-kicker">MYSHIFT / PERSONAL BEST UNLOCKED</div><div class="milestone-stage"><div class="milestone-ring"></div><div class="milestone-medal"><div><strong data-target="'+hoursReached+'">0</strong><small>óra</small></div></div><div class="milestone-ribbon">ELÉRTED A CÉLT</div></div><div class="milestone-stars">✦ ✦ ✦</div><h2>Mérföldkő elérve!</h2><p class="milestone-copy"><b>EZ MÁR TELJESÍTMÉNY!</b><br>Elérted az <b>'+hoursReached.toLocaleString("hu-HU")+'</b> ledolgozott órát.</p><p class="milestone-thanks">A kitartásodnak nyoma van.</p><button class="milestone-close" type="button" onclick="closeMilestoneCelebration()">Tovább a MYSHIFT-hez</button></section>';
 document.body.appendChild(overlay);requestAnimationFrame(()=>overlay.classList.add("visible"));
 const counter=overlay.querySelector("[data-target]"),target=Number(hoursReached)||0,start=performance.now()+450,duration=1700;
 function countFrame(now){const progress=Math.min(1,Math.max(0,(now-start)/duration)),ease=1-Math.pow(1-progress,4);counter.textContent=Math.round(target*ease).toLocaleString("hu-HU");if(progress<1&&overlay.isConnected)requestAnimationFrame(countFrame)}
 requestAnimationFrame(countFrame);
 overlay.addEventListener("click",event=>{if(event.target===overlay)closeMilestoneCelebration()});
 document.addEventListener("keydown",handleMilestoneEscape);clearTimeout(showMilestoneCelebration.timer);showMilestoneCelebration.timer=setTimeout(closeMilestoneCelebration,14000);
}
function handleMilestoneEscape(event){if(event.key==="Escape")closeMilestoneCelebration()}
function closeMilestoneCelebration(){
 const overlay=$("myshift-milestone");if(!overlay)return;overlay.classList.remove("visible");clearTimeout(showMilestoneCelebration.timer);document.removeEventListener("keydown",handleMilestoneEscape);setTimeout(()=>overlay.remove(),500);
}
function checkMilestoneCrossing(previousHours,currentHours){
 if(!settings.achievementsEnabled||currentHours<=previousHours)return;
 const milestones=[100,250,500,1000,1500,2000,3000,5000],crossed=milestones.filter(value=>previousHours<value&&currentHours>=value);
 if(!crossed.length)return;
 const highest=crossed[crossed.length-1],storageKey="mp_unlocked_workhour_milestones";let unlocked=[];
 try{unlocked=JSON.parse(localStorage.getItem(storageKey)||"[]");if(!Array.isArray(unlocked))unlocked=[]}catch(error){unlocked=[]}
 if(unlocked.includes(highest))return;
 crossed.forEach(value=>{if(!unlocked.includes(value))unlocked.push(value)});
 localStorage.setItem(storageKey,JSON.stringify(unlocked));showMilestoneCelebration(highest);
}
function saveWork(){
 let date=$("workDate").value;if(!date)return alert("Válassz dátumot!");
 const previousTotal=getTotalWorkedHours(works);
 let e={
 date,
 category:$("category").value,
 start:$("start").value,
 end:$("end").value,
 breakMinutes:Number($("breakMinutes").value)||0,
 planned:Number($("planned").value)||0,
 workplace:$("workplace").value||"Nincs megadva",
   dailyTask:$("dailyTask").value,
 bonus:Number($("bonus").value)||0,
 leaveHours:Number($("leaveHours").value)||0,
 commuteTo:$("commuteTo").checked,
 commuteHome:$("commuteHome").checked
};
    works=works.filter(x=>x.date!==date);works.push(e);selectedDate=date;const currentTotal=getTotalWorkedHours(works);persist();renderAll();showSaveFeedback("Napi bejegyzés elmentve");checkMilestoneCrossing(previousTotal,currentTotal);
}
function deleteWork(){if(!editDate)return;works=works.filter(x=>x.date!==editDate);persist();newWork();renderAll()}
function renderWeek(){
 let d=new Date(selectedDate+"T12:00:00"),day=(d.getDay()+6)%7;
 d.setDate(d.getDate()-day);

 let dates=Array.from({length:7},(_,i)=>{
   let x=new Date(d);
   x.setDate(x.getDate()+i);
   return x.toISOString().slice(0,10);
 });

 let es=works.filter(e=>dates.includes(e.date)&&e.category==="Munka");

 let total=es.reduce((s,e)=>s+hours(e),0);
 let extra=es.reduce((s,e)=>s+overtime(e),0);

 let vacation=works
   .filter(e=>dates.includes(e.date)&&e.category==="Szabadság")
   .reduce((s,e)=>s+(Number(e.leaveHours)||0),0);

 $("weekNormal").textContent=fmt(total-extra);
 $("weekExtra").textContent=fmt(extra);
 $("weekVacation").textContent=fmt(vacation);
 $("weekTotal").textContent=fmt(total+vacation);
}
function calculate(es){
 let normal=0,extra=0,vac=0,sick=0,bonus=0,holidayHours=0;
 es.forEach(e=>{
 if(e.category==="Munka"){let h=hours(e),o=overtime(e);normal+=h-o;extra+=o;if(getHungarianCalendarDayInfo(e.date)?.className==="public-holiday")holidayHours+=h;bonus+=h*(Number(e.bonus)||0)/100*(settings.rate||3000)}
 if(e.category==="Szabadság")vac+=Number(e.leaveHours)||0;
 if(e.category==="Betegszabadság")sick+=Number(e.leaveHours)||0;
 });
 let rate=Number(settings.rate??3000),holidayPremium=holidayHours*rate*(Number(settings.holiday??100)/100),total=normal*rate+extra*rate*(Number(settings.overtime??150)/100)+vac*rate+sick*rate*(Number(settings.sick??70)/100)+bonus+holidayPremium;
 return {normal,extra,vac,sick,bonus,holidayHours,holidayPremium,total};
}
  function duration(a,b){
 if(!a || !b)return 0;

 let [sh,sm]=a.split(":").map(Number);
 let [eh,em]=b.split(":").map(Number);

 if(!Number.isFinite(sh)||!Number.isFinite(sm)||
    !Number.isFinite(eh)||!Number.isFinite(em))return 0;

 let start=sh*60+sm;
 let end=eh*60+em;

 if(end<start)end+=1440;

 return Math.max(0,(end-start)/60);
}
 function changeReportMonth(direction){
 let input=$("reportMonth");
 let date=new Date(input.value+"-01T12:00:00");
 date.setMonth(date.getMonth()+direction);
 input.value=date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0");
 renderMonthly();
}
function renderMonthly(){
 let m=$("reportMonth").value||currentMonth();
 $("reportMonth").value=m;
$("reportMonthLabel").textContent=new Date(m+"-01T12:00:00").toLocaleDateString("hu-HU",{year:"numeric",month:"long"});
 let es=monthEntries(m);
 let c=calculate(es);
  let rate=Number(settings.rate??3000);
let normalPay=c.normal*rate;
let overtimePay=c.extra*rate*(Number(settings.overtime??150)/100);
let vacationPay=c.vac*rate;
let sickPay=c.sick*rate*(Number(settings.sick??70)/100);
let bonusPay=c.bonus;
let holidayPay=c.holidayPremium;

 let workEntries=es.filter(e=>e.category==="Munka");
 let totalHours=workEntries.reduce((s,e)=>s+hours(e),0);

 let km=drives.filter(e=>e.date.startsWith(m))
 .reduce((s,e)=>s+Number(e.km??Math.max(0,Number(e.endKm)-Number(e.startKm))),0);

let driving=drives.filter(e=>e.date.startsWith(m))
 .reduce((s,e)=>s+duration(e.departure,e.arrival),0);

let drivingPay=driving*rate;

let kmPay=km*Number(settings.kmRate??7);

// Munkába járás kilométereinek számítása
let commuteTrips=workEntries.reduce((sum,e)=>{
 if(e.workplace==="Műhely"){
  return sum+2;
 }

 return sum+(e.commuteTo?1:0)+(e.commuteHome?1:0);
},0);

let commuteKm=commuteTrips*Number(settings.commuteDistance??0);
let commutePay=commuteKm*Number(settings.commuteRate??30);

let totalWithDriving=c.total+drivingPay+kmPay+commutePay;

 // Heti munkaórák
 let [year,month]=m.split("-").map(Number);
 let first=new Date(year,month-1,1);
 let last=new Date(year,month,0);
 let weeks=[];
 let weekStart=new Date(first);

 const dateKey=d=>{
   let y=d.getFullYear();
   let mo=String(d.getMonth()+1).padStart(2,"0");
   let day=String(d.getDate()).padStart(2,"0");
   return `${y}-${mo}-${day}`;
 };

 while(weekStart<=last){
   let weekEnd=new Date(weekStart);
   weekEnd.setDate(weekEnd.getDate()+6);
   if(weekEnd>last) weekEnd=new Date(last);

   let startText=dateKey(weekStart);
   let endText=dateKey(weekEnd);

   let weekHours=workEntries
     .filter(e=>e.date>=startText && e.date<=endText)
     .reduce((s,e)=>s+hours(e),0);

   weeks.push(
     `<div class="row entry">
       <span>${weekStart.getDate()}–${weekEnd.getDate()}.</span>
       <strong>${fmt(weekHours)} óra</strong>
     </div>`
   );

   weekStart=new Date(weekEnd);
   weekStart.setDate(weekStart.getDate()+1);
 }

 // Munkahelyenkénti órák
 let places={};

 workEntries.forEach(e=>{
   let place=e.workplace||"Nincs megadva";
   places[place]=(places[place]||0)+hours(e);
 });

 let colors=["#c62828","#1976d2","#2e9d50","#f39c12","#8e44ad","#00897b"];
let originalPlaces=Object.entries(places);
let colorOrder=new Map(originalPlaces.map(([name],i)=>[name,i]));
let sortedPlaces=[...originalPlaces].sort((a,b)=>b[1]-a[1]);
let placeList=[];

while(sortedPlaces.length){
 placeList.push(sortedPlaces.shift());
 if(sortedPlaces.length) placeList.push(sortedPlaces.pop());
}
 let current=0;

 let gradient=placeList.map(([name,h],i)=>{
   let start=current;
   current+=totalHours>0?h/totalHours*100:0;
  return `${colors[colorOrder.get(name)%colors.length]} ${start}% ${current}%`;
 }).join(",");

 let safeName=name=>String(name).replace(/[&<>"']/g,ch=>({
   "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
 })[ch]);

 let chart="";
if(totalHours>0){
 let circumference=2*Math.PI*68;
 let offset=0;
 let segments="";
placeList.forEach(([name,h],i)=>{
  let length=h/totalHours*circumference;
  let percent=Math.round(h/totalHours*100);
  let angle=(offset+length/2)/circumference*2*Math.PI;
  let x=100+68*Math.cos(angle);
  let y=100+68*Math.sin(angle);

  segments+=`
   <circle cx="100" cy="100" r="68"
    fill="none"
   stroke="${colors[colorOrder.get(name)%colors.length]}"
    stroke-width="27"
    stroke-linecap="butt"
    stroke-dasharray="${Math.max(0,length-4)} ${circumference-length+4}"
    stroke-dashoffset="${-offset}"
    filter="url(#sliceGlow)"/>

   <text x="${x}" y="${y+3}"
    text-anchor="middle"
    fill="#ffffff"
    font-size="12"
    font-weight="800"
    stroke="#222631"
    stroke-width="1.5"
    paint-order="stroke"
    transform="rotate(90 ${x} ${y})">
    ${percent}%
   </text>
  `;
  offset+=length;
});

 chart=`
<div style="width:300px;height:300px;margin:20px auto;
 filter:drop-shadow(0 8px 18px rgba(0,0,0,.4));">
 <svg viewBox="0 0 200 200" width="100%" height="100%">
  <defs>
   <filter id="sliceGlow" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="4" result="blur"/>
    <feMerge>
     <feMergeNode in="blur"/>
     <feMergeNode in="SourceGraphic"/>
    </feMerge>
   </filter>
   <filter id="centerGlow" x="-100%" y="-100%" width="300%" height="300%">
    <feGaussianBlur stdDeviation="7" result="blur"/>
    <feMerge>
     <feMergeNode in="blur"/>
     <feMergeNode in="SourceGraphic"/>
    </feMerge>
   </filter>
  </defs>

  <circle cx="100" cy="100" r="68"
   fill="none" stroke="#252a34" stroke-width="27"/>

  <g transform="rotate(-90 100 100)">
   ${segments}
  </g>

  <circle cx="100" cy="100" r="34"
   fill="#ed1838" filter="url(#centerGlow)"/>

  <circle cx="100" cy="100" r="29"
   fill="#d90e30" stroke="#ff526f" stroke-width="1.5"/>

  <text x="100" y="98" text-anchor="middle"
  fill="#ffffff" font-size="15" font-weight="800"
   style="filter:drop-shadow(0 0 5px white)">
   ${fmt(totalHours)}
  </text>

  <text x="100" y="115" text-anchor="middle"
   fill="#ffffff" font-size="8" opacity=".95">
   összes óra
  </text>
 </svg>
 </div>`;
}else{
 chart=`<p>Nincs ledolgozott munkaóra ebben a hónapban.</p>`;
}
  
 let legend=placeList.map(([name,h],i)=>
   `<div class="row entry">
     <span>
       <span style="
         display:inline-block;
         width:12px;
         height:12px;
         border-radius:50%;
         background:${colors[colorOrder.get(name)%colors.length]};
         box-shadow:0 0 6px ${colors[colorOrder.get(name)%colors.length]}, 0 0 12px ${colors[colorOrder.get(name)%colors.length]};
         margin-right:9px;
       "></span>
       ${safeName(name)}
     </span>
     <strong>${fmt(h)} óra · ${totalHours>0?Math.round(h/totalHours*100):0}%</strong>
   </div>`
).join("");
 const reimbursements=drivingPay+kmPay+commutePay;
 const earnings=[["Alap munkabér",normalPay],["Túlóra díjazása",overtimePay],["Ünnepnapi pótlék",holidayPay],["Szabadság",vacationPay],["Betegszabadság",sickPay],["Bónusz",bonusPay],["Vezetési idő",drivingPay],["Kilométerdíj",kmPay],["Munkába járás",commutePay]];
 const positiveMax=Math.max(1,...earnings.map(x=>Math.max(0,x[1])));
 const moneyRows=earnings.map(([label,value],i)=>`<div class="money-break-row"><div class="money-break-top"><span>${label}</span><strong>${money(value)}</strong></div><div class="money-break-track"><i class="money-fill fill-${i}" style="width:${Math.max(0,value)/positiveMax*100}%"></i></div></div>`).join("");
 $("moneyCenter").innerHTML=`
 <section class="money-hero">
  <div class="money-hero-top"><span class="money-eyebrow">MYSHIFT / MONEY CENTER</span><span class="money-status"><i></i> HAVI ELSZÁMOLÁS</span></div>
  <div class="money-total-label">Összes várható kifizetés</div>
  <div class="money-total-value">${money(totalWithDriving)}</div>
  <div class="money-total-caption">A rögzített munkaidő, vezetés és kilométeradatok alapján</div>
  <div class="money-hero-bottom"><div><span>Nettó munkabér</span><strong>${money(c.total)}</strong></div><div><span>Út- és vezetési térítések</span><strong>${money(reimbursements)}</strong></div></div>
 </section>
 <div class="money-kpi-grid">
  <article class="money-kpi"><span>Alapórák bére</span><strong>${money(normalPay)}</strong><small>${fmt(c.normal)} normál óra</small></article>
  <article class="money-kpi money-kpi-red"><span>Túlóra díjazása</span><strong>${money(overtimePay)}</strong><small>${fmt(c.extra)} túlóra · ${Number(settings.overtime??150)}%</small></article>
  <article class="money-kpi"><span>Vezetés és térítések</span><strong>${money(reimbursements)}</strong><small>${fmt(driving)} vezetési óra · ${fmt(km)} km</small></article>
 </div>
 <div class="money-detail-grid">
  <article class="money-detail-card"><div class="money-card-heading"><div><span class="money-eyebrow">BEVÉTELI BONTÁS</span><h3>Honnan áll össze az összeg?</h3></div><span class="money-card-mark">₣</span></div>${moneyRows}</article>
  <article class="money-detail-card money-side-card"><span class="money-eyebrow">ELSZÁMOLÁSI ADATOK</span><h3>Havi mutatók</h3>
   <div class="money-side-stat"><span>Ledolgozott idő</span><strong>${fmt(totalHours)} óra</strong></div>
   <div class="money-side-stat"><span>Túlóra</span><strong>${fmt(c.extra)} óra</strong></div>
   <div class="money-side-stat"><span>Szabadság</span><strong>${fmt(c.vac)} óra</strong></div>
   <div class="money-side-stat"><span>Betegszabadság</span><strong>${fmt(c.sick)} óra</strong></div>
   <div class="money-side-stat"><span>Vezetett távolság</span><strong>${fmt(km)} km</strong></div>
   <div class="money-side-note">A bérek a Beállításokban megadott nettó órabérrel és pótlékokkal számolódnak. Ez becslés, nem hivatalos bérjegyzék.</div>
  </article>
 </div>`;
 $("monthlyResults").innerHTML=`
 <div class="payroll-summary">
  <article class="payroll-highlight primary-total"><span>ÖSSZES VÁRHATÓ KIFIZETÉS</span><strong>${money(totalWithDriving)}</strong></article>
  <article class="payroll-highlight"><span>Nettó munkabér</span><strong>${money(c.total)}</strong></article>
  <article class="payroll-highlight"><span>Ledolgozott idő</span><strong>${fmt(totalHours)} óra</strong></article>
 </div>
 <div class="payroll-section"><h3>Munkaidő és teljesítmény</h3><div class="payroll-secondary-grid">
  <div class="payroll-compact-list">
   <div class="payroll-compact-item"><span>Normál munkaóra</span><strong>${fmt(c.normal)} óra</strong></div>
   <div class="payroll-compact-item"><span>Túlóra</span><strong>${fmt(c.extra)} óra</strong></div>
   <div class="payroll-compact-item"><span>Szabadság</span><strong>${fmt(c.vac)} óra</strong></div>
   <div class="payroll-compact-item"><span>Betegszabadság</span><strong>${fmt(c.sick)} óra</strong></div>
  </div><div class="payroll-compact-list">
   <div class="payroll-compact-item"><span>Munkanapok</span><strong>${workEntries.length} nap</strong></div>
   <div class="payroll-compact-item"><span>Vezetési idő</span><strong>${fmt(driving)} óra</strong></div>
   <div class="payroll-compact-item"><span>Vezetett távolság</span><strong>${fmt(km)} km</strong></div>
   <div class="payroll-compact-item"><span>Munkába járás</span><strong>${fmt(commuteKm)} km · ${commuteTrips} út</strong></div>
  </div></div></div>
 <details class="payroll-details"><summary><span>Részletes bérbontás</span><strong>${money(totalWithDriving)}</strong></summary><div class="payroll-details-body">
  <div class="payroll-line"><span>Alap munkabér</span><strong>${money(normalPay)}</strong></div>
  <div class="payroll-line"><span>Túlóra díja</span><strong>${money(overtimePay)}</strong></div>
  <div class="payroll-line"><span>Szabadság díja</span><strong>${money(vacationPay)}</strong></div>
  <div class="payroll-line"><span>Betegszabadság díja</span><strong>${money(sickPay)}</strong></div>
  <div class="payroll-line"><span>Bónusz</span><strong>${money(bonusPay)}</strong></div>
  <div class="payroll-line"><span>Vezetési idő díja</span><strong>${money(drivingPay)}</strong></div>
  <div class="payroll-line"><span>Munkavégzés közbeni kilométer</span><strong>${money(kmPay)}</strong></div>
  <div class="payroll-line"><span>Munkába járás támogatása</span><strong>${money(commutePay)}</strong></div>
  <div class="payroll-line"><span>Nettó munkabér</span><strong>${money(c.total)}</strong></div>
  <div class="payroll-line"><span>Összesen kifizetendő</span><strong>${money(totalWithDriving)}</strong></div>
 </div></details>
 <div class="payroll-section"><h3>Munkaórák projektenként</h3>${chart}<div class="payroll-compact-list">${legend}</div></div>
 <div class="payroll-secondary-grid">
  <details class="payroll-details"><summary><span>Heti munkaórák</span><strong>${fmt(totalHours)} óra</strong></summary><div class="payroll-details-body">${weeks.join("")||'<p class="muted">Nincs heti adat.</p>'}</div></details>
  <details class="payroll-details"><summary><span>Egyéb útadatok</span><strong>${fmt(km+commuteKm)} km</strong></summary><div class="payroll-details-body">
   <div class="payroll-line"><span>Vezetett kilométer</span><strong>${fmt(km)} km</strong></div>
   <div class="payroll-line"><span>Munkába járás kilométere</span><strong>${fmt(commuteKm)} km</strong></div>
   <div class="payroll-line"><span>Munkába járások száma</span><strong>${commuteTrips} út</strong></div>
   <div class="payroll-line"><span>Vezetési idő</span><strong>${fmt(driving)} óra</strong></div>
  </div></details>
 </div>`;

}
  function renderDriveCalendar(){
 let y=driveCalendarMonth.getFullYear();
 let m=driveCalendarMonth.getMonth();
 let first=new Date(y,m,1);
 let offset=(first.getDay()+6)%7;
 let days=new Date(y,m+1,0).getDate();
 let html="";
 for(let i=0;i<offset;i++) html+='<div class="drive-calendar-empty" aria-hidden="true"></div>';
 for(let day=1;day<=days;day++){
  let date=y+"-"+String(m+1).padStart(2,"0")+"-"+String(day).padStart(2,"0");
  const dayDrives=drives.filter(e=>e && e.date===date && Number.isFinite(Number(e.km)) && Number(e.km)>0);
  const hasDrive=dayDrives.length>0;
  const dayKm=dayDrives.reduce((sum,e)=>sum+Number(e.km),0);
  let selected=date===selectedDriveDate;
  const kmLabel=hasDrive?Math.round(dayKm).toLocaleString("hu-HU")+" km":"";
  html+=`<button type="button" class="drive-day ${hasDrive?"has-drive":""} ${selected?"selected":""}" aria-label="${y}. ${m+1}. ${day}.${hasDrive?", vezetett nap, "+kmLabel:""}" aria-pressed="${selected}" onclick="selectDriveDate('${date}')"><span class="drive-day-number">${day}</span>${hasDrive?'<span class="drive-day-km">'+kmLabel+'</span>':""}</button>`;
 }
 $("driveCalendarGrid").innerHTML=html;
 $("driveDate").value=selectedDriveDate;
 let selectedDate=new Date(selectedDriveDate+"T12:00:00");
 $("driveSelectedDate").textContent="Kiválasztott nap: "+selectedDate.toLocaleDateString("hu-HU",{year:"numeric",month:"long",day:"numeric"});
}

function selectDriveDate(date){
 selectedDriveDate=date;
 renderDrives();
}
  
let driveGpsMap=null,driveGpsLine=null,driveGpsMarker=null,driveGpsWatch=null;
let driveGpsSession=null,driveGpsElapsedTimer=null;
const driveGpsStoreKey="myshift_drive_active_v1";
function driveGpsDistance(a,b){
 const rad=v=>v*Math.PI/180,R=6371000;
 const dLat=rad(b.lat-a.lat),dLon=rad(b.lng-a.lng);
 const x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
 return 2*R*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}
function driveGpsClock(ms){
 const sec=Math.max(0,Math.floor(ms/1000)),h=String(Math.floor(sec/3600)).padStart(2,"0"),m=String(Math.floor(sec%3600/60)).padStart(2,"0"),s=String(sec%60).padStart(2,"0");
 return h+":"+m+":"+s;
}
function driveGpsSaveSession(){
 if(driveGpsSession)localStorage.setItem(driveGpsStoreKey,JSON.stringify(driveGpsSession));
}
function initDriveGpsMap(){
 const host=$("driveGpsMap");
 if(!host||driveGpsMap||!window.L)return;
 driveGpsMap=L.map(host,{zoomControl:true,scrollWheelZoom:false}).setView([47.4979,19.0402],11);
 L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',maxZoom:19}).addTo(driveGpsMap);
 driveGpsLine=L.polyline([],{color:"#ed3448",weight:5,opacity:.95,lineCap:"round",lineJoin:"round"}).addTo(driveGpsMap);
 setTimeout(()=>driveGpsMap&&driveGpsMap.invalidateSize(),150);
}
function renderDriveGps(){
 initDriveGpsMap();
 const active=!!driveGpsSession;
 const status=$("driveGpsStatus"),indicator=$("driveGpsIndicator"),start=$("driveGpsStart"),stop=$("driveGpsStop");
 if(status)status.textContent=active?"Útvonal rögzítése folyamatban. Ne zárd be az oldalt.":"A GPS-rögzítés indításra kész.";
 if(indicator){indicator.textContent=active?"● RÖGZÍTÉS":"● KÉSZENLÉT";indicator.classList.toggle("active",active);}
 if(start)start.disabled=active;
 if(stop)stop.disabled=!active;
 if($("driveGpsKm"))$("driveGpsKm").textContent=fmt(active?driveGpsSession.km:0)+" km";
 if($("driveGpsPoints"))$("driveGpsPoints").textContent=String(active?driveGpsSession.route.length:0);
 if($("driveGpsElapsed"))$("driveGpsElapsed").textContent=active?driveGpsClock(Date.now()-driveGpsSession.startedAt):"00:00:00";
 if(driveGpsLine&&active)driveGpsLine.setLatLngs(driveGpsSession.route.map(p=>[p.lat,p.lng]));
 if(driveGpsMap&&active&&driveGpsSession.route.length){const p=driveGpsSession.route[driveGpsSession.route.length-1];driveGpsMap.setView([p.lat,p.lng],Math.max(driveGpsMap.getZoom(),15));}
 if(driveGpsElapsedTimer){clearInterval(driveGpsElapsedTimer);driveGpsElapsedTimer=null;}
 if(active)driveGpsElapsedTimer=setInterval(()=>{if($("driveGpsElapsed"))$("driveGpsElapsed").textContent=driveGpsClock(Date.now()-driveGpsSession.startedAt);},1000);
}
function startDriveTracking(){
 if(!navigator.geolocation){alert("Ez a böngésző nem támogatja a helymeghatározást.");return;}
 if(!window.isSecureContext){alert("A GPS használatához biztonságos HTTPS-kapcsolat szükséges. Nyisd meg a MYSHIFT GitHub Pages címét.");return;}
 if(driveGpsSession)return;
 driveGpsSession={startedAt:Date.now(),date:today(),km:0,route:[],lastPoint:null,vehicleId:$("driveGpsVehicle")?$("driveGpsVehicle").value:""};
 driveGpsSaveSession();renderDriveGps();
 driveGpsWatch=navigator.geolocation.watchPosition(pos=>{
  const point={lat:pos.coords.latitude,lng:pos.coords.longitude,at:Date.now(),accuracy:pos.coords.accuracy||0};
  if(driveGpsSession.lastPoint){
   const distance=driveGpsDistance(driveGpsSession.lastPoint,point);
   if(distance>=3&&distance<1000)driveGpsSession.km+=distance/1000;
   else if(distance>=1000){return;}
  }
  driveGpsSession.lastPoint=point;
  driveGpsSession.route.push(point);
  driveGpsSaveSession();
  if(driveGpsLine)driveGpsLine.addLatLng([point.lat,point.lng]);
  if(driveGpsMap){driveGpsMap.setView([point.lat,point.lng],Math.max(driveGpsMap.getZoom(),15));}
  if($("driveGpsKm"))$("driveGpsKm").textContent=fmt(driveGpsSession.km)+" km";
  if($("driveGpsPoints"))$("driveGpsPoints").textContent=String(driveGpsSession.route.length);
  if(driveGpsSession.route.length===1&&driveGpsMap){driveGpsMarker=L.circleMarker([point.lat,point.lng],{radius:7,color:"#fff",weight:3,fillColor:"#ed3448",fillOpacity:1}).addTo(driveGpsMap);}
  if(driveGpsMarker)driveGpsMarker.setLatLng([point.lat,point.lng]);
 },err=>{
  const messages={1:"A helymeghatározási engedélyt megtagadtad.",2:"A GPS-helyzet most nem érhető el.",3:"A GPS-helyzet lekérése időtúllépés miatt megszakadt."};
  if($("driveGpsStatus"))$("driveGpsStatus").textContent=messages[err.code]||"GPS-hiba történt.";
  if(err.code===1){stopDriveTracking(true);}
 },{enableHighAccuracy:true,maximumAge:2000,timeout:20000});
}
function stopDriveTracking(cancelled=false){
 if(driveGpsWatch!==null){navigator.geolocation.clearWatch(driveGpsWatch);driveGpsWatch=null;}
 if(driveGpsElapsedTimer){clearInterval(driveGpsElapsedTimer);driveGpsElapsedTimer=null;}
 if(!driveGpsSession){renderDriveGps();return;}
 const session=driveGpsSession;driveGpsSession=null;localStorage.removeItem(driveGpsStoreKey);
 if(!cancelled&&session.route.length>=2){
  const start=new Date(session.startedAt),end=new Date();
  const hh=d=>String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
  drives.push({date:session.date,km:Number(session.km.toFixed(2)),departure:hh(start),arrival:hh(end),note:"GPS útvonal",route:session.route,vehicleId:session.vehicleId||""});
  persist();renderDrives();renderMonthly();showSaveFeedback("GPS-útvonal elmentve a vezetési naplóba");
 }else if(!cancelled){alert("Az útvonal nem menthető: legalább két GPS-helyzet szükséges.");}
 if(driveGpsLine)driveGpsLine.setLatLngs([]);
 if(driveGpsMarker){driveGpsMap.removeLayer(driveGpsMarker);driveGpsMarker=null;}
 renderDriveGps();
 if($("driveGpsStatus")&&!cancelled)$("driveGpsStatus").textContent="Az útvonal mentése befejeződött.";
}
function restoreDriveGpsSession(){
 try{const saved=JSON.parse(localStorage.getItem(driveGpsStoreKey)||"null");if(saved&&saved.startedAt&&Array.isArray(saved.route)){driveGpsSession=saved;renderDriveGps();}}catch(e){localStorage.removeItem(driveGpsStoreKey);}
}

function renderDrives(){
 let selectedMonth=driveCalendarMonth.getFullYear()+"-"+String(driveCalendarMonth.getMonth()+1).padStart(2,"0");

 let list=drives
  .map((e,i)=>({...e,originalIndex:i}))
  .filter(e=>e.date&&e.date.startsWith(selectedMonth))
  .sort((a,b)=>b.date.localeCompare(a.date));

 if($("driveMonthTitle")){
  $("driveMonthTitle").textContent=driveCalendarMonth.toLocaleDateString("hu-HU",{year:"numeric",month:"long"});
 }

  const monthKm=list.reduce((sum,e)=>sum+Number(e.km||0),0);
 const monthHours=list.reduce((sum,e)=>sum+duration(e.departure,e.arrival),0);
 const heroKm=$("driveOdometer"),heroTrips=$("driveHeroTrips"),heroTime=$("driveHeroTime"),heroAverage=$("driveHeroAverage");
 if(heroKm)heroKm.textContent=fmt(monthKm);
 if(heroTrips)heroTrips.textContent=String(list.length);
 if(heroTime)heroTime.textContent=fmt(monthHours)+" óra";
 if(heroAverage)heroAverage.textContent=fmt(list.length?monthKm/list.length:0)+" km";
 const safeDrive=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
 $("driveList").innerHTML=list.length
 ?'<div class="drive-month-summary"><div><span>Utak</span><strong>'+list.length+'</strong></div><div><span>Összes km</span><strong>'+fmt(monthKm)+'</strong></div><div><span>Vezetési idő</span><strong>'+fmt(monthHours)+' óra</strong></div></div>'+list.map(e=>`
  <article class="panel drive-record"><div class="drive-record-head"><span class="drive-record-date">${safeDrive(new Date(e.date+"T12:00:00").toLocaleDateString("hu-HU",{month:"short",day:"numeric",year:"numeric"}))}</span><strong class="drive-record-km">${fmt(e.km||0)} km</strong></div>
  <div class="drive-record-meta"><span>${safeDrive(e.departure||"—")} → ${safeDrive(e.arrival||"—")}</span><span>${fmt(duration(e.departure,e.arrival))} óra</span></div>
  ${e.note?'<p class="drive-record-note">'+safeDrive(e.note)+'</p>':""}<button class="danger" onclick="removeDrive(${e.originalIndex})">Bejegyzés törlése</button></article>`).join("")
 :'<div class="drive-empty"><strong>Még nincs út ebben a hónapban</strong>Válassz napot a naptárban, majd rögzítsd az utazás adatait.</div>';

 if($("driveCalendarGrid")) renderDriveCalendar();
}

function changeDriveMonth(amount){
 driveCalendarMonth=new Date(
  driveCalendarMonth.getFullYear(),
  driveCalendarMonth.getMonth()+amount,
  1
 );

 let y=driveCalendarMonth.getFullYear();
 let m=String(driveCalendarMonth.getMonth()+1).padStart(2,"0");
 let selectedMonth=y+"-"+m;

 if(selectedMonth===today().slice(0,7)){
  selectedDriveDate=today();
 }else{
  selectedDriveDate=selectedMonth+"-01";
 }

 renderDrives();
}
function removeDrive(i){drives.splice(i,1);persist();renderDrives()}
  
function saveDrive(){
 let km=Number($("km").value);
 let departure=$("departure").value;
 let arrival=$("arrival").value;
 let note=$("driveNote").value.trim();

 if($("km").value==="" || km<0 || !departure || !arrival){
  alert("Kérlek, töltsd ki a kilométert, az indulást és az érkezést!");
  return;
 }

 drives.push({
  date:selectedDriveDate,
  km:km,
  vehicleId:$("driveVehicle")?$("driveVehicle").value:"",
  departure:departure,
  arrival:arrival,
  note:note
 });

 persist();
renderDrives();
renderMonthly();

 $("km").value="";
 $("driveNote").value="";

 showSaveFeedback("Vezetési bejegyzés elmentve");
}

function garageSafe(v){return String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function garageCurrentKm(v){return Math.max(0,Number(v.initialKm)||0)+drives.filter(d=>d.vehicleId===v.id).reduce((s,d)=>s+Math.max(0,Number(d.km)||0),0);}
function garageServiceState(v){return (Number(v.serviceKm)>0&&garageCurrentKm(v)>=Number(v.serviceKm))||(!!v.serviceDate&&v.serviceDate<=today());}
function renderDriveVehicleOptions(){const fill=(id,selected)=>{const el=$(id);if(!el)return;const prev=selected??el.value;el.innerHTML='<option value="">Nincs megadva</option>'+garageVehicles.map(v=>'<option value="'+garageSafe(v.id)+'">'+garageSafe(v.name||v.model||"Jármű")+' · '+garageSafe(v.plate||"rendszám nélkül")+'</option>').join("");if(garageVehicles.some(v=>v.id===prev))el.value=prev;};fill("driveVehicle");fill("driveGpsVehicle",driveGpsSession?driveGpsSession.vehicleId:"");}
function renderGarageServiceReminder(){const host=$("garageServiceAlert");if(!host)return;const due=garageVehicles.filter(garageServiceState);host.hidden=!due.length;if(due.length)host.innerHTML='<strong>GARAGE · Szervizfigyelmeztetés</strong><br>'+due.map(v=>garageSafe(v.name||v.plate)+' ('+garageSafe(v.plate)+')').join(" · ")+' — nyisd meg a GARAGE menüt a részletekért.';}
function renderGarage(){const list=$("garageVehicleList"),summary=$("garageSummary");if(!list||!summary)return;const due=garageVehicles.filter(garageServiceState).length,totalKm=garageVehicles.reduce((s,v)=>s+garageCurrentKm(v),0);summary.innerHTML='<div><small>NYILVÁNTARTOTT JÁRMŰ</small><strong>'+garageVehicles.length+'</strong></div><div><small>SZERVIZFIGYELMEZTETÉS</small><strong>'+due+'</strong></div><div><small>FLOTTA FUTÁSTELJESÍTMÉNYE</small><strong>'+Math.round(totalKm).toLocaleString("hu-HU")+' km</strong></div>';$("garageVehicleCount").textContent=garageVehicles.length+' JÁRMŰ';if(!garageVehicles.length){list.innerHTML='<div class="garage-empty">Még nincs felvett járműved.<br>Az első céges autót a fenti űrlapon tudod hozzáadni.</div>';return;}list.innerHTML=garageVehicles.map(v=>{const km=garageCurrentKm(v),due=garageServiceState(v),left=Number(v.serviceKm)>0?Math.max(0,Number(v.serviceKm)-km).toLocaleString("hu-HU")+" km múlva":"Nincs megadva",date=v.serviceDate?new Date(v.serviceDate+"T12:00:00").toLocaleDateString("hu-HU"):"Nincs megadva";return '<article class="garage-vehicle-card"><div class="garage-vehicle-top"><div><div class="garage-vehicle-name">'+garageSafe(v.name||"Jármű")+'</div><span class="garage-vehicle-plate">'+garageSafe(v.plate||"RENDSZÁM NÉLKÜL")+'</span><div class="garage-vehicle-meta">'+garageSafe([v.make,v.model].filter(Boolean).join(" · ")||"Típus nincs megadva")+'</div></div><span class="garage-status '+(due?"due":"")+'">'+(due?"SZERVIZ ESEDÉKES":"RENDBEN")+'</span></div><div class="garage-odometer"><small>BECSÜLT KILOMÉTERÓRA-ÁLLÁS</small><strong>'+Math.round(km).toLocaleString("hu-HU")+' km</strong></div><div class="garage-service-row"><span>Következő szerviz</span><strong>'+(Number(v.serviceKm)>0?Number(v.serviceKm).toLocaleString("hu-HU")+" km":"Nincs megadva")+'</strong></div><div class="garage-service-row"><span>Hátralévő távolság</span><strong>'+left+'</strong></div><div class="garage-service-row"><span>Szerviz dátuma</span><strong>'+date+'</strong></div>'+(v.notes?'<p class="garage-vehicle-notes">'+garageSafe(v.notes)+'</p>':"")+'<div class="garage-vehicle-actions"><button type="button" class="danger" onclick="removeGarageVehicle(\''+garageSafe(v.id)+'\')">Jármű törlése</button></div></article>';}).join("");}
function addGarageVehicle(){const name=$("garageName").value.trim(),plate=$("garagePlate").value.trim().toUpperCase(),odo=$("garageOdometer").value;if(!name||!plate||odo===""){alert("Add meg a jármű megnevezését, rendszámát és jelenlegi kilométeróra-állását.");return;}if(garageVehicles.some(v=>String(v.plate||"").toUpperCase()===plate)){alert("Ezzel a rendszámmal már szerepel jármű a GARAGE-ban.");return;}const initialKm=Number(odo),serviceKm=Number($("garageServiceKm").value||0);if(!Number.isFinite(initialKm)||initialKm<0||!Number.isFinite(serviceKm)||serviceKm<0){alert("Ellenőrizd a kilométeróra-értékeket.");return;}garageVehicles.push({id:"veh_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,7),name,plate,make:$("garageMake").value.trim(),model:$("garageModel").value.trim(),initialKm,serviceKm,serviceDate:$("garageServiceDate").value||"",notes:$("garageNotes").value.trim()});persist();["garageName","garagePlate","garageMake","garageModel","garageOdometer","garageServiceKm","garageServiceDate","garageNotes"].forEach(id=>$(id).value="");renderGarage();renderDriveVehicleOptions();renderGarageServiceReminder();showSaveFeedback("Jármű elmentve a GARAGE-ba");}
function removeGarageVehicle(id){const v=garageVehicles.find(x=>x.id===id);if(!v)return;if(!confirm("Törlöd a(z) "+(v.name||v.plate)+" járművet? A korábbi vezetési bejegyzések megmaradnak, de jármű nélküliek lesznek."))return;garageVehicles=garageVehicles.filter(x=>x.id!==id);persist();renderGarage();renderDriveVehicleOptions();renderGarageServiceReminder();}

function renderYearly(){
 let y=Number($("reportYear").value)||new Date().getFullYear();
 $("reportYear").value=y;
 let es=works.filter(e=>e.date.startsWith(String(y)));
 let c=calculate(es);
 let vacation=es.filter(e=>e.category==="Szabadság").length;
 let sick=es.filter(e=>e.category==="Betegszabadság").length;
 let totalHours=c.normal+c.extra;
 let workDays=es.filter(e=>e.category!=="Szabadság"&&e.category!=="Betegszabadság"&&e.category!=="Nem dolgoztam").length;
 let avgHours=totalHours/12;
 let months=["Jan","Feb","Már","Ápr","Máj","Jún","Júl","Aug","Szep","Okt","Nov","Dec"];
 let monthlyData=months.map((name,i)=>{
  let monthNumber=String(i+1).padStart(2,"0");
  let entries=es.filter(e=>e.date.startsWith(`${y}-${monthNumber}`));
  let result=calculate(entries);
  return {name,hours:result.normal+result.extra,pay:result.total,days:entries.length};
 });
 let quarters=[0,1,2,3].map(q=>{
  let rows=monthlyData.slice(q*3,q*3+3);
  return {name:["I. negyedév","II. negyedév","III. negyedév","IV. negyedév"][q],hours:rows.reduce((n,m)=>n+m.hours,0),pay:rows.reduce((n,m)=>n+m.pay,0)};
 });
 let bestMonth=monthlyData.reduce((best,m)=>m.hours>best.hours?m:best,monthlyData[0]);
 let maxHours=Math.max(1,...monthlyData.map(m=>m.hours));
 let maxPay=Math.max(1,...monthlyData.map(m=>m.pay));
 const compactPay=value=>value>=1000000?(value/1000000).toLocaleString("hu-HU",{maximumFractionDigits:1})+" M":value>=1000?(value/1000).toLocaleString("hu-HU",{maximumFractionDigits:0})+" e":Math.round(value).toLocaleString("hu-HU");
 const bars=(key,max,extraClass="")=>monthlyData.map(m=>{
  let value=m[key],height=value>0?Math.max(4,value/max*100):2;
  let label=value>0?(key==="hours"?fmt(value)+" ó":compactPay(value)+" Ft"):"—";
  let fullValue=value>0?(key==="hours"?fmt(value)+" óra":money(value)):"Nincs adat";
  return `<div class="yearly-month" title="${m.name}: ${fullValue}"><div class="yearly-month-track"><div class="yearly-month-bar ${extraClass}" style="height:${height}%">${value>0?`<span class="yearly-bar-value">${label}</span>`:""}</div></div><span class="yearly-month-label">${m.name}</span></div>`;
 }).join("");
 let quarterHtml=quarters.map(q=>`<article class="yearly-quarter"><span>${q.name}</span><strong>${fmt(q.hours)} óra</strong><small>${money(q.pay)} nettó</small></article>`).join("");
 let insights=es.length
 ?`<div class="yearly-insight"><div class="yearly-insight-icon">✦</div><div><strong>${bestMonth.hours>0?bestMonth.name+" volt a legerősebb hónapod": "Még nincs rögzített munkaidő ebben az évben"}</strong><span>${bestMonth.hours>0?fmt(bestMonth.hours)+" ledolgozott órával. Az éves átlag havi "+fmt(avgHours)+" óra.":"Rögzíts munkanapokat, és itt megjelenik az éves teljesítményed."}</span></div></div>`
 :`<div class="yearly-empty">Ehhez az évhez még nincs rögzített adat. Amint felviszel munkanapokat, itt életre kel az éves áttekintés.</div>`;
 $("yearlyResults").innerHTML=`
 <div class="yearly-hero"><div class="yearly-kicker">MYSHIFT · YEAR IN REVIEW</div><div class="yearly-hero-main"><strong>${money(c.total)}</strong><span>${y} éves nettó munkabér</span></div></div>
 <div class="yearly-kpis">
  <article class="yearly-kpi"><span>LEDOLGOZOTT IDŐ</span><strong>${fmt(totalHours)} óra</strong><small>Normál + túlóra</small></article>
  <article class="yearly-kpi"><span>TÚLÓRA</span><strong>${fmt(c.extra)} óra</strong><small>Éves többletmunka</small></article>
  <article class="yearly-kpi"><span>SZABADSÁG</span><strong>${vacation} nap</strong><small>${Math.max(0,Number(settings.vacation??25)-vacation)} nap maradt a keretből</small></article>
  <article class="yearly-kpi"><span>BETEGSZABADSÁG</span><strong>${sick} nap</strong><small>${workDays} rögzített munkanap</small></article>
 </div>
 <section class="yearly-section"><div class="yearly-section-head"><h3>Az év négy fejezete</h3><p>Negyedéves összesítés</p></div><div class="yearly-quarter-grid">${quarterHtml}</div></section>
 <section class="yearly-section"><div class="yearly-section-head"><h3>Munkaórák hónapról hónapra</h3><p>Ledolgozott órák</p></div><div class="yearly-month-chart">${bars("hours",maxHours)}</div></section>
 <section class="yearly-section"><div class="yearly-section-head"><h3>Nettó bér alakulása</h3><p>Havi munkabér</p></div><div class="yearly-month-chart">${bars("pay",maxPay,"yearly-pay-bar")}</div></section>
 ${insights}
 `;
}
function renderProjectOptions(selectedValue=""){
 let select=$("workplace");
 if(!select)return;

 let current=selectedValue||select.value;

 select.innerHTML='<option value="">Válassz projektet vagy helyszínt</option>';

 projects.forEach(p=>{
  let option=document.createElement("option");
  option.value=p.name;
  option.textContent=p.name;
  select.appendChild(option);
 });

 if(current && !projects.some(p=>p.name===current)){
  let option=document.createElement("option");
  option.value=current;
  option.textContent=current;
  select.appendChild(option);
 }

 let other=document.createElement("option");
 other.value="__other__";
 other.textContent="+ Egyéb helyszín megadása";
 select.appendChild(other);

 select.value=current;
}

function handleWorkplaceChange(){
 let select=$("workplace");
 if(!select)return;

 if(select.value==="__other__"){
  let place=prompt("Írd be az egyszeri munkavégzés helyét:");

  if(place && place.trim()){
   place=place.trim();

   let option=document.createElement("option");
   option.value=place;
   option.textContent=place;

   select.insertBefore(option,select.querySelector('option[value="__other__"]'));
   select.value=place;
  }else{
   select.value="";
  }

  toggleWorkFields();
  return;
 }
if(select.value==="Műhely"){
 $("start").value="07:30";
 $("end").value="16:00";
 $("breakMinutes").value=30;
}
 setPlannedFromProject();
 toggleWorkFields();
}
  function setPlannedFromProject(){
 let selected=$("workplace").value;
 let project=projects.find(p=>p.name===selected);

 if(project){
  $("planned").value=project.hours;
  preview();
 }
}
  
function addProject(){
 let name=$("newProject").value.trim();

 if(!name){
  alert("Írd be a projekt nevét!");
  return;
 }

 if(projects.some(p=>p.name.toLowerCase()===name.toLowerCase())){
  alert("Ez a projekt már létezik!");
  return;
 }

 let hours=Number(prompt("Alapértelmezett munkaóra:", "8"));

 if(!hours || hours<=0){
  alert("Adj meg érvényes óraszámot!");
  return;
 }

 projects.push({name:name,hours:hours});
 persist();
 $("newProject").value="";
 renderProjects();
}
function renderProjects(){
 let list=$("projectList");
 if(!list)return;
 const query=($("projectSearch")?.value||"").trim().toLocaleLowerCase("hu-HU");
 const count=$("projectCount");
 if(count)count.textContent=projects.length+" projekt";
 if(!projects.length){
  list.innerHTML='<div class="project-center-empty"><strong>Még nincs projekted</strong>Adj hozzá egy projektet fent, és itt követheted a teljesítményét.</div>';
  return;
 }
 const safe=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
 const rows=projects.map((p,i)=>{
  const entries=works.filter(e=>e.category==="Munka"&&(e.workplace||"")===p.name);
  const total=entries.reduce((a,e)=>a+hours(e),0);
  const extra=entries.reduce((a,e)=>a+overtime(e),0);
  const days=entries.length;
  const tasks=[...new Set(entries.map(e=>(e.dailyTask||"").trim()).filter(Boolean))].slice(0,2);
  return {p,i,total,extra,days,tasks};
 }).filter(x=>!query||x.p.name.toLocaleLowerCase("hu-HU").includes(query));
 if(!rows.length){
  list.innerHTML='<div class="project-center-empty"><strong>Nincs találat</strong>Próbálj másik projektnevet.</div>';
  return;
 }
 list.innerHTML='<div class="project-center-grid">'+rows.map(({p,i,total,extra,days,tasks})=>`
  <article class="project-card">
   <div class="project-card-top"><div><div class="project-card-name">${safe(p.name)}</div><div class="project-card-sub">PROJEKT · ALAPÉRTELMEZETT NAP ${fmt(p.hours)} ÓRA</div></div><span class="insight-symbol">▱</span></div>
   <div class="project-card-hours">${fmt(total)} <small>ledolgozott óra</small></div>
   <div class="project-card-metrics">
    <div><span>Munkanap</span><strong>${days}</strong></div>
    <div><span>Túlóra</span><strong>${fmt(extra)} óra</strong></div>
    <div><span>Átlag / nap</span><strong>${days?fmt(total/days):"0"} óra</strong></div>
   </div>
   ${tasks.length?'<div class="project-card-sub" style="margin-top:13px">Legutóbbi feladatok: '+tasks.map(safe).join(" · ")+'</div>':""}
   <div class="project-card-actions"><button class="secondary" onclick="setProjectHours(${i})">Munkaóra módosítása</button><button class="danger" onclick="removeProject(${i})">Projekt törlése</button></div>
  </article>`).join("")+'</div>';
}

function removeProject(i){
 projects.splice(i,1);
 persist();
 renderProjects();
}

function setProjectHours(i){
 let hours=Number(prompt("Új alapértelmezett munkaóra:",projects[i].hours));

 if(!hours || hours<=0){
  alert("Adj meg érvényes óraszámot!");
  return;
 }

 projects[i].hours=hours;
 persist();
 renderProjects();
}
  

function restoreVaultBackup(){
 const input=$("vaultBackupFile");
 if(!input?.files?.length){alert("Először válaszd ki a mentésfájlt.");return;}
 importBackup({target:input});
}
function exportVaultPDF(withPay){
 const month=$("vaultReportMonth").value||currentMonth();
 const r=reportSummary(month);
 const rate=Number(settings.rate??3000),otRate=Number(settings.overtime??150),sickRate=Number(settings.sick??70); const holidayRate=Number(settings.holiday??100);
 const normalPay=r.c.normal*rate,extraPay=r.c.extra*rate*otRate/100; const holidayPay=r.c.holidayPremium;
 const vacationPay=r.c.vac*rate,sickPay=r.c.sick*rate*sickRate/100;
 const drivePay=r.driving*rate,kmPay=r.km*Number(settings.kmRate??7),commutePay=r.commuteKm*Number(settings.commuteRate??30);
 const totalPay=r.c.total+drivePay+kmPay+commutePay;
 const rows=r.es.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(e=>'<tr><td>'+reportEscape(e.date)+'</td><td>'+reportEscape(e.category==="Munka"?(e.workplace||"Munka"):(e.category||""))+'</td><td>'+(e.category==="Munka"?reportEscape(e.start||"")+"–"+reportEscape(e.end||""):"")+'</td><td class="num">'+(e.category==="Munka"?fmt(hours(e))+" óra":fmt(Number(e.leaveHours)||0)+" óra")+'</td></tr>').join("");
 const moneyRows=withPay?'<h2>Bér és költségek</h2><table><tr><td>Normál munkabér</td><td class="num">'+money(normalPay)+'</td></tr><tr><td>Túlóra ('+otRate+'%)</td><td class="num">'+money(extraPay)+'</td></tr><tr><td>Ünnepnapi pótlék ('+holidayRate+'%, '+fmt(r.c.holidayHours)+' óra)</td><td class="num">'+money(holidayPay)+'</td></tr><tr><td>Szabadság</td><td class="num">'+money(vacationPay)+'</td></tr><tr><td>Betegszabadság ('+sickRate+'%)</td><td class="num">'+money(sickPay)+'</td></tr><tr><td>Bónusz</td><td class="num">'+money(r.c.bonus)+'</td></tr><tr><td>Vezetési idő</td><td class="num">'+money(drivePay)+'</td></tr><tr><td>Vezetett km</td><td class="num">'+money(kmPay)+'</td></tr><tr><td>Munkába járás</td><td class="num">'+money(commutePay)+'</td></tr><tr class="total"><td>Összes nettó kifizetés</td><td class="num">'+money(totalPay)+'</td></tr></table>':"";
 const html='<!doctype html><html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MYSHIFT – '+(withPay?"Bérjelentés":"Munkaidő-jelentés")+' '+month+'</title><style>body{font:14px Arial,sans-serif;color:#20232b;margin:28px;line-height:1.45}h1{color:#b51e39;margin-bottom:4px}h2{font-size:17px;margin:26px 0 8px;border-bottom:2px solid #ddd;padding-bottom:7px}.muted{color:#666;font-size:12px}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:20px 0}.tile{border:1px solid #ddd;border-radius:10px;padding:12px}.tile b{display:block;font-size:20px;margin-top:5px}table{width:100%;border-collapse:collapse;margin:10px 0}td,th{border:1px solid #ccc;padding:8px;text-align:left;font-size:12px}.num{text-align:right}.total{font-weight:bold;background:#eee}.actions{margin-bottom:20px}@media print{.actions{display:none}body{margin:12mm}}@media(max-width:600px){body{margin:12px}.summary{grid-template-columns:1fr 1fr}td,th{font-size:10px;padding:5px}}</style></head><body><div class="actions"><button onclick="window.print()">Nyomtatás / Mentés PDF-ként</button> <button onclick="if(window.opener&&!window.opener.closed){window.opener.focus();window.close()}else{window.location.href=location.origin+location.pathname}">Vissza a MYSHIFT-hez</button></div><h1>MYSHIFT</h1><div class="muted">'+(withPay?"Részletes nettó bérjelentés":"Havi munkaidő-jelentés")+' · '+month+' · '+reportEscape(settings.name||"Dolgozó")+'</div><div class="summary"><div class="tile">Ledolgozott idő<b>'+fmt(r.totalHours)+' óra</b></div><div class="tile">Túlóra<b>'+fmt(r.c.extra)+' óra</b></div><div class="tile">Munkanapok<b>'+r.workEntries.length+'</b></div><div class="tile">Szabadság<b>'+r.vacationDays+' nap</b></div><div class="tile">Betegszabadság<b>'+r.sickDays+' nap</b></div><div class="tile">Vezetett út<b>'+fmt(r.km)+' km</b></div></div><h2>Napi bejegyzések</h2><table><tr><th>Dátum</th><th>Hely / típus</th><th>Idő</th><th>Időtartam</th></tr>'+(rows||'<tr><td colspan="4">Nincs rögzített adat.</td></tr>')+'</table><h2>Munkaidő összesítése</h2><table><tr><td>Normál órák</td><td class="num">'+fmt(r.c.normal)+' óra</td></tr><tr><td>Túlóra</td><td class="num">'+fmt(r.c.extra)+' óra</td></tr><tr><td>Vezetési idő</td><td class="num">'+fmt(r.driving)+' óra</td></tr><tr><td>Munkába járás</td><td class="num">'+fmt(r.commuteKm)+' km</td></tr></table>'+moneyRows+'<p class="muted">A jelentés a MYSHIFT alkalmazásban rögzített adatokból és beállításokból készült.</p><script>window.addEventListener("load",()=>setTimeout(()=>window.print(),350));<\/script></body></html>';
 const win=window.open("","_blank");
 if(!win){alert("A böngésző blokkolta az új ablakot. Engedélyezd az előugró ablakokat a MYSHIFT számára, majd próbáld újra.");return;}
 win.document.open();win.document.write(html);win.document.close();
}

function downloadReportHTML(html,filename){
 let blob=new Blob([html],{type:"text/html;charset=utf-8"});
 let url=URL.createObjectURL(blob);
 let a=document.createElement("a");
 a.href=url;
 a.download=filename;
 document.body.appendChild(a);
 a.click();
 a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function reportEscape(value){
 return String(value??"").replace(/[&<>"']/g,ch=>({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
 })[ch]);
}

function buildReportPage(title,m,body){
 return `<!DOCTYPE html>
 <html lang="hu">
 <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>${reportEscape(title)} – ${reportEscape(m)}</title>
 <style>
 body{font-family:Arial,sans-serif;margin:24px;color:#222;line-height:1.4}
 h1{color:#b71c1c;margin-bottom:5px}
 h2{font-size:17px;margin:25px 0 8px;border-bottom:2px solid #ddd;padding-bottom:6px}
 p{margin:6px 0}
 table{border-collapse:collapse;width:100%;margin:10px 0 18px}
 th,td{border:1px solid #ccc;padding:7px;text-align:left;font-size:13px}
 th{background:#f1f1f1}
 .right{text-align:right}
 .total{font-weight:bold;background:#f3f3f3}
 @media(max-width:600px){body{margin:12px}th,td{padding:5px;font-size:11px}}
 
/* YEAR IN REVIEW — vertical values inside monthly columns, read bottom-to-top */
.yearly-month{height:100%;justify-content:flex-end;gap:8px}
.yearly-month-track{height:142px;align-items:flex-end;overflow:visible;padding:0 1px}
.yearly-month-bar{position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;min-height:2px}
.yearly-bar-value{writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap;font-size:10px;line-height:1;font-weight:900;letter-spacing:.1px;color:#fff;text-shadow:0 1px 5px #000b;padding:7px 0;pointer-events:none}
.yearly-pay-bar .yearly-bar-value{color:#08291b;text-shadow:0 1px 4px #ffffff66}
@media(max-width:560px){.yearly-month-track{height:108px}.yearly-bar-value{font-size:8px;padding:5px 0}.yearly-month-chart{gap:4px}}

/* MYSHIFT — highlight driving days and daily kilometres in calendar */
#driving .drive-day{display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:2px!important;padding:5px 2px!important;min-height:62px!important;line-height:1.05!important}
#driving .drive-day-number{display:block;font-size:13px;font-weight:800}
#driving .drive-day-km{display:block;color:#ff526f!important;font-size:9px!important;font-weight:900!important;letter-spacing:-.2px;white-space:nowrap;line-height:1.15}
#driving .drive-day.has-drive{border-color:rgba(255,60,91,.38)!important;background:linear-gradient(180deg,rgba(255,48,79,.14),rgba(255,48,79,.045))!important;box-shadow:inset 0 0 0 1px rgba(255,48,79,.08)}
#driving .drive-day.selected .drive-day-km{color:#fff!important}
#driving .drive-day.selected{background:linear-gradient(145deg,#b91636,#f33a59)!important;border-color:#ff647b!important;box-shadow:0 0 16px rgba(255,51,79,.28)!important}
@media(max-width:760px){#driving .drive-day{min-height:56px!important}#driving .drive-day-km{font-size:8px!important}}
</style></head><body>
 <h1>${reportEscape(title)}</h1>
 <p>Dolgozó neve: <strong>${reportEscape(settings.name||"Kiss János")}</strong></p>
 <p>Elszámolási hónap: <strong>${reportEscape(m)}</strong></p>
 ${body}
 </body></html>`;
}

function reportRows(es){
 return es.map(e=>`<tr>
 <td>${reportEscape(e.date)}</td>
 <td>${reportEscape(e.category==="Munka"?(e.workplace||""):(e.category||""))}</td>
 <td>${e.category==="Munka"?reportEscape(e.start||""):""}</td>
 <td>${e.category==="Munka"?reportEscape(e.end||""):""}</td>
 <td class="right">${e.category==="Munka"?fmt(hours(e))+" óra":(e.category==="Szabadság"||e.category==="Betegszabadság"?fmt(Number(e.leaveHours)||0)+" óra":"")}</td>
 </tr>`).join("");
}

function reportSummary(m){
 let es=monthEntries(m).slice().sort((a,b)=>a.date.localeCompare(b.date));
 let c=calculate(es);
 let workEntries=es.filter(e=>e.category==="Munka");
 let totalHours=workEntries.reduce((sum,e)=>sum+hours(e),0);
 let avgHours=workEntries.length?totalHours/workEntries.length:0;
 let vacationDays=es.filter(e=>e.category==="Szabadság").length;
 let sickDays=es.filter(e=>e.category==="Betegszabadság").length;
 let monthDrives=drives.filter(e=>e.date.startsWith(m));
 let km=monthDrives.reduce((sum,e)=>sum+Number(e.km??Math.max(0,Number(e.endKm)-Number(e.startKm))),0);
 let driving=monthDrives.reduce((sum,e)=>sum+duration(e.departure,e.arrival),0);
 let commuteTrips=workEntries.reduce((sum,e)=>{
  if(e.workplace==="Műhely")return sum+2;
  return sum+(e.commuteTo?1:0)+(e.commuteHome?1:0);
 },0);
 let commuteKm=commuteTrips*Number(settings.commuteDistance??0);
 let places={};
 workEntries.forEach(e=>{
  let name=e.workplace||"Nincs megadva";
  places[name]=(places[name]||0)+hours(e);
 });
 let placeRows=Object.entries(places).map(([name,h])=>
  `<tr><td>${reportEscape(name)}</td><td class="right">${fmt(h)} óra</td><td class="right">${totalHours?Math.round(h/totalHours*100):0}%</td></tr>`
 ).join("");
 return {es,c,workEntries,totalHours,avgHours,vacationDays,sickDays,monthDrives,km,driving,commuteTrips,commuteKm,placeRows};
}

function exportHTML(){
 let m=$("reportMonth").value||currentMonth();
 let r=reportSummary(m);
 let body=`
 <h2>Napi munkaidő-bejegyzések</h2>
 <table><tr><th>Dátum</th><th>Hely / nap típusa</th><th>Kezdés</th><th>Befejezés</th><th>Időtartam</th></tr>${reportRows(r.es)}</table>
 <h2>Munkaidő összesítése</h2>
 <table>
 <tr><td>Normál munkaóra</td><td class="right">${fmt(r.c.normal)} óra</td></tr>
 <tr><td>Túlóra</td><td class="right">${fmt(r.c.extra)} óra</td></tr>
 <tr><td>Összes ledolgozott munkaidő</td><td class="right">${fmt(r.totalHours)} óra</td></tr>
 <tr><td>Napi átlagos munkaidő</td><td class="right">${fmt(r.avgHours)} óra</td></tr>
 <tr><td>Szabadság</td><td class="right">${r.vacationDays} nap, ${fmt(r.c.vac)} óra</td></tr>
 <tr><td>Betegszabadság</td><td class="right">${r.sickDays} nap, ${fmt(r.c.sick)} óra</td></tr>
 <tr><td>Vezetési idő</td><td class="right">${fmt(r.driving)} óra</td></tr>
 <tr><td>Munkavégzés közbeni kilométer</td><td class="right">${fmt(r.km)} km</td></tr>
 <tr><td>Munkába járás</td><td class="right">${fmt(r.commuteKm)} km (${r.commuteTrips} út)</td></tr>
 </table>
 <h2>Munkahelyenkénti munkaidő és arány</h2>
 <table><tr><th>Munkahely / projekt</th><th>Ledolgozott idő</th><th>Arány</th></tr>${r.placeRows||"<tr><td colspan='3'>Nincs adat</td></tr>"}</table>`;
 downloadReportHTML(buildReportPage("Havi munkaidő-kimutatás",m,body),"munkaido-kimutatas-"+m+".html");
}

function exportPayHTML(){
 let m=$("reportMonth").value||currentMonth();
 let r=reportSummary(m);
 let rate=Number(settings.rate??3000);
 let overtimeRate=Number(settings.overtime??150);
 let sickRate=Number(settings.sick??70);
 let normalPay=r.c.normal*rate;
 let overtimePay=r.c.extra*rate*(overtimeRate/100);
 let vacationPay=r.c.vac*rate;
 let sickPay=r.c.sick*rate*(sickRate/100);
 let drivingPay=r.driving*rate;
 let kmPay=r.km*Number(settings.kmRate??7);
 let commutePay=r.commuteKm*Number(settings.commuteRate??30);
 let total=r.c.total+drivingPay+kmPay+commutePay;
 let body=`
 <h2>Napi munkaidő-bejegyzések</h2>
 <table><tr><th>Dátum</th><th>Hely / nap típusa</th><th>Kezdés</th><th>Befejezés</th><th>Időtartam</th></tr>${reportRows(r.es)}</table>
 <h2>Munkaidő összesítése</h2>
 <table>
 <tr><td>Normál munkaóra</td><td class="right">${fmt(r.c.normal)} óra</td></tr>
 <tr><td>Túlóra</td><td class="right">${fmt(r.c.extra)} óra</td></tr>
 <tr><td>Összes ledolgozott munkaidő</td><td class="right">${fmt(r.totalHours)} óra</td></tr>
 <tr><td>Napi átlagos munkaidő</td><td class="right">${fmt(r.avgHours)} óra</td></tr>
 <tr><td>Szabadság</td><td class="right">${r.vacationDays} nap, ${fmt(r.c.vac)} óra</td></tr>
 <tr><td>Betegszabadság</td><td class="right">${r.sickDays} nap, ${fmt(r.c.sick)} óra</td></tr>
 </table>
 <h2>Bér és díjazások részletezése</h2>
 <table>
 <tr><td>Nettó órabér</td><td class="right">${money(rate)}</td></tr>
 <tr><td>Normál munkabér (${fmt(r.c.normal)} óra × ${money(rate)})</td><td class="right">${money(normalPay)}</td></tr>
 <tr><td>Túlóra (${fmt(r.c.extra)} óra, ${overtimeRate}%)</td><td class="right">${money(overtimePay)}</td></tr>
 <tr><td>Ünnepnapi pótlék (${fmt(r.c.holidayHours)} óra, ${Number(settings.holiday??100)}%)</td><td class="right">${money(r.c.holidayPremium)}</td></tr>
 <tr><td>Szabadság (${r.vacationDays} nap, ${fmt(r.c.vac)} óra)</td><td class="right">${money(vacationPay)}</td></tr>
 <tr><td>Betegszabadság (${r.sickDays} nap, ${fmt(r.c.sick)} óra, ${sickRate}%)</td><td class="right">${money(sickPay)}</td></tr>
 <tr><td>Bónusz</td><td class="right">${money(r.c.bonus)}</td></tr>
 <tr><td>Vezetési idő (${fmt(r.driving)} óra × órabér)</td><td class="right">${money(drivingPay)}</td></tr>
 <tr><td>Munkavégzés közbeni kilométer (${fmt(r.km)} km × ${Number(settings.kmRate??7)} Ft/km)</td><td class="right">${money(kmPay)}</td></tr>
 <tr><td>Munkába járás (${fmt(r.commuteKm)} km × ${Number(settings.commuteRate??30)} Ft/km)</td><td class="right">${money(commutePay)}</td></tr>
 <tr class="total"><td>Összesen kifizetendő nettó</td><td class="right">${money(total)}</td></tr>
 </table>
 <h2>Munkahelyenkénti munkaidő és arány</h2>
 <table><tr><th>Munkahely / projekt</th><th>Ledolgozott idő</th><th>Arány</th></tr>${r.placeRows||"<tr><td colspan='3'>Nincs adat</td></tr>"}</table>
 <p><strong>Megjegyzés:</strong> A kimutatás az alkalmazásban rögzített adatokból és beállított díjakból készült.</p>`;
 downloadReportHTML(buildReportPage("Havi részletes bérkimutatás",m,body),"reszletes-berkimutatas-"+m+".html");
}

let lastReminderDate=localStorage.getItem("mp_last_reminder_date")||"";
function timeText(date){return String(date.getHours()).padStart(2,"0")+":"+String(date.getMinutes()).padStart(2,"0")}
function renderHome(){
 renderGarageServiceReminder();
 const now=today(),m=now.slice(0,7),es=monthEntries(m),c=calculate(es);
 const work=es.filter(e=>e.category==="Munka");
 const total=work.reduce((a,e)=>a+hours(e),0);
 const vacation=es.filter(e=>e.category==="Szabadság").length;
 const sick=es.filter(e=>e.category==="Betegszabadság").length;
 const year=now.slice(0,4);
 const vacationUsed=works.filter(e=>e.date.startsWith(year)&&e.category==="Szabadság").length;
 const vacationAllowance=Number(settings.vacation??25);
 const vacationRemaining=Math.max(0,vacationAllowance-vacationUsed);
 const drivesThis=drives.filter(e=>e.date.startsWith(m));
 const km=drivesThis.reduce((a,e)=>a+Number(e.km||Math.max(0,Number(e.endKm)-Number(e.startKm))),0);
 const safe=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
 $("homeMetrics").innerHTML=
  metricHTML("Ledolgozott idő",fmt(total)+" óra")+
  metricHTML("Túlóra",fmt(c.extra)+" óra")+
  metricHTML("Szabadság",vacation+" nap")+
  metricHTML("Betegszabadság",sick+" nap")+
  '<div class="metric home-vacation-remaining"><div class="home-vacation-top"><small>Maradék szabadság</small><span class="home-vacation-icon">✿</span></div><strong>'+vacationRemaining+' nap</strong></div>'+
  metricHTML("Becsült nettó bér",money(c.total));
 animateCountUps($("homeMetrics"));
 const monthlyGoal=Math.max(1,Number(settings.monthlyGoal??168));
 const goalPercentRaw=total/monthlyGoal*100;
 const goalPercent=Math.min(100,Math.max(0,goalPercentRaw));
 const goalPercentLabel=Math.round(goalPercentRaw);
 const goalOver=goalPercentRaw>100;
 const goalHost=$("homeMonthlyGoal");
 if(goalHost){const goalOffset=264*(1-goalPercent/100);goalHost.innerHTML=`<article class="cmd-panel cmd-goal-panel${goalOver?" is-over-goal":""}"><div class="goal-copy"><div class="goal-heading"><span class="eyebrow">HAVI CÉL / TELJESÍTÉS</span><span class="goal-live-dot"></span></div><h3>Munkaóra-cél</h3><div class="goal-summary"><strong>${fmt(total)} <span>/ ${fmt(monthlyGoal)} óra</span></strong><small>${goalOver?"A havi cél túlteljesítve · +"+fmt(total-monthlyGoal)+" óra":total>=monthlyGoal?"Havi cél teljesítve!":"Még "+fmt(Math.max(0,monthlyGoal-total))+" óra a cél eléréséig"}</small></div><div class="goal-status-line"><span>${goalOver?"CÉL FELETT":"HAVI TELJESÍTÉS"}</span><b>${goalOver?"+"+Math.round(goalPercentRaw-100)+"%":goalPercentLabel+"%"}</b></div></div><div class="goal-ring" role="img" aria-label="Havi cél teljesítése: ${goalPercentLabel} százalék, ${fmt(total)} a ${fmt(monthlyGoal)} órából"><div class="goal-ring-aura"></div><svg viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="goalRingGradient" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#ffb0bd"></stop><stop offset="50%" stop-color="#ff5577"></stop><stop offset="100%" stop-color="#d91e49"></stop></linearGradient></defs><circle class="goal-ring-track" cx="50" cy="50" r="42"></circle><circle class="goal-ring-progress" cx="50" cy="50" r="42" style="--goal-offset:${goalOffset}"></circle></svg><div class="goal-ring-center"><strong>${goalPercentLabel}%</strong><small>${goalOver?"CÉL FELETT":"TELJESÍTVE"}</small></div><span class="goal-ring-spark"></span></div></article>`;}
 const places={};
 work.forEach(e=>{const key=e.workplace||"Nincs megadva";places[key]=(places[key]||0)+hours(e)});
 const placeRows=Object.entries(places).sort((a,b)=>b[1]-a[1]).slice(0,4);
 const placeHtml=placeRows.length?placeRows.map(([name,h],i)=>`<div class="cmd-place-row"><span class="cmd-place-dot dot-${i}"></span><span>${safe(name)}</span><strong>${fmt(h)} óra</strong></div>`).join(""):'<p class="cmd-empty">Ebben a hónapban még nincs rögzített munkanap.</p>';
 const recent=work.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4);
 const recentHtml=recent.length?recent.map(e=>`<div class="cmd-recent-row"><span class="cmd-recent-date">${safe(new Date(e.date+"T12:00:00").toLocaleDateString("hu-HU",{month:"short",day:"numeric"}))}</span><span class="cmd-recent-name">${safe(e.workplace||"Munka")}</span><strong>${fmt(hours(e))} óra</strong></div>`).join(""):'<p class="cmd-empty">A legutóbbi bejegyzések itt jelennek majd meg.</p>';
 const trend=[];
 for(let i=5;i>=0;i--){
  const d=new Date(now+"T12:00:00");d.setDate(1);d.setMonth(d.getMonth()-i);
  const key=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");
  const monthWork=monthEntries(key).filter(e=>e.category==="Munka");
  trend.push({label:d.toLocaleDateString("hu-HU",{month:"short"}),hours:monthWork.reduce((a,e)=>a+hours(e),0)});
 }
 const maxTrend=Math.max(1,...trend.map(x=>x.hours));
 const trendHtml=trend.map(x=>`<div class="cmd-trend-col"><strong>${x.hours?fmt(x.hours):"–"}</strong><div class="cmd-trend-track"><i style="height:${x.hours?Math.max(5,x.hours/maxTrend*100):3}%"></i></div><span>${safe(x.label)}</span></div>`).join("");
 const avg=work.length?total/work.length:0;
 const dayCount=work.length;
 const projectCount=projects.length;
 const driveHours=drivesThis.reduce((a,e)=>a+duration(e.departure,e.arrival),0);
 const greeting="Havi összkép";
 renderWatchdog();
 const host=$("homeCommandGrid");
 if(host)host.innerHTML=`
  <div class="cmd-main-grid">
   <article class="cmd-panel cmd-trend-panel">
    <div class="cmd-panel-head"><div><span class="eyebrow">TELJESÍTMÉNY / 06 HÓNAP</span><h3>Munkaórák alakulása</h3></div><span class="cmd-panel-icon">↗</span></div>
    <div class="cmd-trend-chart">${trendHtml}</div>
    <div class="cmd-footnote">Az ábra a rögzített munkanapokból számol.</div>
   </article>
   <article class="cmd-panel cmd-focus-panel">
    <span class="eyebrow">HÓNAP / ÖSSZKÉP</span><h3>${greeting}</h3>
    <p class="cmd-focus-number">${fmt(total)}<small>óra</small></p>
    <p class="cmd-focus-copy">Ennyi munkaidőt rögzítettél ebben a hónapban.</p>
    <div class="cmd-focus-stats"><div><strong>${dayCount}</strong><span>munkanap</span></div><div><strong>${fmt(avg)}</strong><span>óra / nap</span></div></div>
    <button class="cmd-outline-btn" onclick="showPage('monthly')">Részletes havi kimutatás <b>↗</b></button>
   </article>
   <article class="cmd-panel">
    <div class="cmd-panel-head"><div><span class="eyebrow">MUNKAVÉGZÉS</span><h3>Helyszínek megoszlása</h3></div><span class="cmd-panel-icon">⌖</span></div>
    <div class="cmd-place-list">${placeHtml}</div>
    <button class="cmd-text-btn" onclick="showPage('projects')">Projektek megnyitása →</button>
   </article>
   <article class="cmd-panel">
    <div class="cmd-panel-head"><div><span class="eyebrow">NAPLÓ</span><h3>Legutóbbi munkanapok</h3></div><span class="cmd-panel-icon">◷</span></div>
    <div class="cmd-recent-list">${recentHtml}</div>
    <button class="cmd-text-btn" onclick="showPage('calendar')">Naptár megnyitása →</button>
   </article>
  </div>
  <div class="cmd-bottom-strip">
   <div><span class="cmd-strip-icon">⌁</span><span><small>Vezetett távolság</small><strong>${fmt(km)} km</strong></span></div>
   <div><span class="cmd-strip-icon">◴</span><span><small>Vezetési idő</small><strong>${fmt(driveHours)} óra</strong></span></div>
   <div><span class="cmd-strip-icon">▱</span><span><small>Aktív projektek</small><strong>${projectCount} db</strong></span></div>
   <div><span class="cmd-strip-icon">✳</span><span><small>Becsült nettó bér</small><strong>${money(c.total)}</strong></span></div>
  </div>`;
}
function renderStatistics(){
 const input=$("statsMonth");if(!input.value)input.value=today().slice(0,7);
 const month=input.value,es=monthEntries(month),c=calculate(es);
 const work=es.filter(e=>e.category==="Munka"),total=work.reduce((a,e)=>a+hours(e),0);
 const days=work.length,avg=days?total/days:0;
 const byPlace={};work.forEach(e=>{const k=e.workplace||"Nincs megadva";byPlace[k]=(byPlace[k]||0)+hours(e)});
 const safe=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
 const placeRows=Object.entries(byPlace).sort((a,b)=>b[1]-a[1]);
 const placeHtml=placeRows.slice(0,5).map(([k,v],i)=>`<div class="insight-rank-row"><span class="insight-rank">${String(i+1).padStart(2,"0")}</span><span class="insight-rank-name">${safe(k)}</span><strong>${fmt(v)} óra</strong><div class="insight-rank-track"><i style="width:${total?Math.max(2,v/total*100):0}%"></i></div></div>`).join("")||'<p class="insight-empty">Nincs rögzített munkanap.</p>';
 const drivesThis=drives.filter(e=>e.date.startsWith(month));
 const km=drivesThis.reduce((a,e)=>a+Number(e.km||0),0);
 const driveHours=drivesThis.reduce((a,e)=>a+duration(e.departure,e.arrival),0);
 const prevDate=new Date(month+"-01T12:00:00");prevDate.setMonth(prevDate.getMonth()-1);
 const prevKey=prevDate.getFullYear()+"-"+String(prevDate.getMonth()+1).padStart(2,"0");
 const prevWork=monthEntries(prevKey).filter(e=>e.category==="Munka");
 const prevTotal=prevWork.reduce((a,e)=>a+hours(e),0);
 const delta=total-prevTotal,deltaLabel=delta>0?"+"+fmt(delta):fmt(delta);
 const monthDate=new Date(month+"-01T12:00:00");
 const trend=[];
 for(let i=5;i>=0;i--){const d=new Date(monthDate);d.setMonth(d.getMonth()-i);const key=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");const rows=monthEntries(key).filter(e=>e.category==="Munka");trend.push({label:d.toLocaleDateString("hu-HU",{month:"short"}),hours:rows.reduce((a,e)=>a+hours(e),0)});}
 const maxTrend=Math.max(1,...trend.map(x=>x.hours));
 const trendHtml=trend.map(x=>`<div class="insight-trend-col"><strong>${x.hours?fmt(x.hours):"–"}</strong><div class="insight-trend-track"><i style="height:${x.hours?Math.max(4,x.hours/maxTrend*100):2}%"></i></div><span>${safe(x.label)}</span></div>`).join("");
 const weekdays=["H","K","Sze","Cs","P","Szo","V"],weekData=Array(7).fill(0);
 work.forEach(e=>{const d=new Date(e.date+"T12:00:00");weekData[(d.getDay()+6)%7]+=hours(e)});
 const maxWeek=Math.max(1,...weekData);
 const weekHtml=weekData.map((v,i)=>`<div class="insight-week-col"><div class="insight-week-track"><i style="height:${v?Math.max(4,v/maxWeek*100):2}%"></i></div><strong>${v?fmt(v):"–"}</strong><span>${weekdays[i]}</span></div>`).join("");
 const vacations=es.filter(e=>e.category==="Szabadság").length,sick=es.filter(e=>e.category==="Betegszabadság").length;
 const statCards=[["Ledolgozott idő",fmt(total)+" óra"],["Túlóra",fmt(c.extra)+" óra"],["Munkanapok",days+" nap"],["Napi átlag",fmt(avg)+" óra"],["Nettó bér",money(c.total)],["Vezetett út",fmt(km)+" km"]];
 $("statisticsResults").innerHTML=`
 <div class="insight-kpis">${statCards.map((x,i)=>`<article class="insight-kpi"><span>${x[0]}</span><strong>${x[1]}</strong><i class="insight-kpi-line line-${i}"></i></article>`).join("")}</div>
 <div class="insight-grid">
  <article class="insight-panel insight-wide"><div class="insight-heading"><div><span class="insight-eyebrow">TELJESÍTMÉNY / 6 HÓNAP</span><h3>Munkaórák trendje</h3></div><span class="insight-symbol">↗</span></div><div class="insight-trend-chart">${trendHtml}</div><div class="insight-compare"><span>Előző hónaphoz képest</span><strong class="${delta>=0?"insight-up":"insight-down"}">${deltaLabel} óra</strong></div></article>
  <article class="insight-panel"><div class="insight-heading"><div><span class="insight-eyebrow">MUNKARITMUS</span><h3>Heti eloszlás</h3></div><span class="insight-symbol">◷</span></div><div class="insight-week-chart">${weekHtml}</div><p class="insight-footnote">Ledolgozott órák a hét napjai szerint.</p></article>
  <article class="insight-panel"><div class="insight-heading"><div><span class="insight-eyebrow">MUNKAVÉGZÉS</span><h3>Helyszínek rangsora</h3></div><span class="insight-symbol">⌖</span></div><div class="insight-rank-list">${placeHtml}</div></article>
  <article class="insight-panel"><div class="insight-heading"><div><span class="insight-eyebrow">HAVI EGYENSÚLY</span><h3>Munka és távollét</h3></div><span class="insight-symbol">◈</span></div><div class="insight-balance-row"><span>Munka</span><strong>${days} nap</strong></div><div class="insight-balance-bar"><i style="width:${Math.min(100,days/Math.max(1,days+vacations+sick)*100)}%"></i></div><div class="insight-balance-row"><span>Szabadság</span><strong>${vacations} nap</strong></div><div class="insight-balance-bar vacation"><i style="width:${Math.min(100,vacations/Math.max(1,days+vacations+sick)*100)}%"></i></div><div class="insight-balance-row"><span>Betegszabadság</span><strong>${sick} nap</strong></div><div class="insight-balance-bar sick"><i style="width:${Math.min(100,sick/Math.max(1,days+vacations+sick)*100)}%"></i></div><div class="insight-side-note">Vezetési idő: <strong>${fmt(driveHours)} óra</strong> · Rögzített utak: <strong>${drivesThis.length}</strong></div></article>
 </div>
 <section class="heatmap-section"><div class="heatmap-heading"><div><span class="insight-eyebrow">ÉVES ÁTTEKINTÉS</span><h3>Munkaév hőtérképe</h3><p class="insight-footnote">A színek a ténylegesen rögzített napokat mutatják.</p></div><strong>${month.slice(0,4)}</strong></div><div class="heatmap-legend"><span><i class="heat-dot work"></i> Munka</span><span><i class="heat-dot vacation"></i> Szabadság</span><span><i class="heat-dot sick"></i> Betegszabadság</span><span><i class="heat-dot off"></i> Pihenő</span></div><div class="year-heatmap">${buildYearHeatmap(Number(month.slice(0,4)))}</div></section>
 <p class="insight-disclaimer">Az elemzések a kiválasztott hónapban rögzített adatokból készülnek. Az üres napok nem számítanak ledolgozott időnek.</p>`;
}
function buildYearHeatmap(year){
 const months=[];
 const safe=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
 for(let m=0;m<12;m++){
  const first=new Date(year,m,1),count=new Date(year,m+1,0).getDate(),offset=(first.getDay()+6)%7;
  const cells=Array(offset).fill('<span class="heat-empty"></span>');
  for(let day=1;day<=count;day++){
   const date=year+"-"+String(m+1).padStart(2,"0")+"-"+String(day).padStart(2,"0");
   const e=works.find(x=>x.date===date);
   let kind="";
   if(e?.category==="Munka")kind="work";
   else if(e?.category==="Szabadság")kind="vacation";
   else if(e?.category==="Betegszabadság")kind="sick";
   else if(e?.category==="Nem dolgoztam")kind="off";
   const title=kind?date+" · "+e.category:date+" · nincs bejegyzés";
   cells.push('<span class="heat-day '+kind+'" title="'+safe(title)+'">'+day+'</span>');
  }
  months.push('<article class="heat-month"><h4>'+new Date(year,m,1).toLocaleDateString("hu-HU",{month:"long"})+'</h4><div class="heat-weekdays"><span>H</span><span>K</span><span>Sze</span><span>Cs</span><span>P</span><span>Szo</span><span>V</span></div><div class="heat-days">'+cells.join("")+'</div></article>');
 }
 return months.join("");
}
function exportStatisticsReport(){
 const month=$("statsMonth")?.value||today().slice(0,7);
 const entries=monthEntries(month),work=entries.filter(e=>e.category==="Munka");
 const summary=calculate(entries),kmRows=drives.filter(e=>e.date?.startsWith(month));
 const km=kmRows.reduce((sum,e)=>sum+Math.max(0,Number(e.km)||0),0);
 const totalHours=work.reduce((sum,e)=>sum+hours(e),0);
 const safe=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
 const rows=entries.slice().sort((a,b)=>(a.date||"").localeCompare(b.date||"")).map(e=>'<tr><td>'+safe(e.date)+'</td><td>'+safe(e.category)+'</td><td>'+safe(e.workplace||"—")+'</td><td>'+(e.category==="Munka"?fmt(hours(e))+" óra":"—")+'</td></tr>').join("");
 const popup=window.open("","_blank");
 if(!popup){alert("A böngésző letiltotta a jelentés ablakát. Engedélyezd az előugró ablakokat a MYSHIFT számára.");return;}
 popup.document.open();
 popup.document.write('<!doctype html><html lang="hu"><head><meta charset="utf-8"><title>MYSHIFT jelentés · '+safe(month)+'</title><style>body{font:14px Arial,sans-serif;color:#20242b;padding:32px;max-width:900px;margin:auto}h1{color:#b91c32;margin-bottom:4px}.muted{color:#687080}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:24px 0}.card{border:1px solid #ddd;border-radius:10px;padding:14px}.card b{display:block;font-size:21px;margin-top:8px}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{text-align:left;padding:9px;border-bottom:1px solid #ddd}th{background:#f1f2f4}@media print{body{padding:0}.no-print{display:none}}\n
/* MYSHIFT WORK CALENDAR — legible day cards on desktop and mobile */
#calendarGrid .day{display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:4px;padding:8px 3px;min-height:82px;line-height:1.15;overflow:hidden;white-space:normal;word-break:normal}
#calendarGrid .calendar-day-number{display:block;flex:0 0 auto;font-size:15px;line-height:1.1;font-weight:900;font-variant-numeric:tabular-nums;white-space:nowrap}
#calendarGrid .calendar-day-hours{display:block;max-width:100%;font-size:10px;line-height:1.15;font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums}
#calendarGrid .calendar-day-overtime{display:block;max-width:100%;font-size:8px;line-height:1.1;font-weight:900;white-space:nowrap;color:#ff9aaa}
#calendarGrid .calendar-day-status{display:block;max-width:100%;font-size:8px;line-height:1.1;font-weight:900;letter-spacing:.2px;white-space:nowrap}
#calendarGrid .calendar-day-status.vacation{color:#8ce5b2}
#calendarGrid .calendar-day-status.sick{color:#ffd18a}
#calendarGrid .calendar-day-status.off{color:#c0c8d4}
#calendarGrid .day.selected .calendar-day-hours,#calendarGrid .day.selected .calendar-day-overtime,#calendarGrid .day.selected .calendar-day-status{color:#fff}
@media(max-width:680px){
 #calendarMonthPanel{padding:12px!important}
 #calendarGrid{grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
 #calendarGrid .dayname{font-size:9px;padding:5px 0}
 #calendarGrid .day{min-height:68px;padding:7px 1px;gap:4px;border-radius:9px!important}
 #calendarGrid .calendar-day-number{font-size:13px}
 #calendarGrid .calendar-day-hours{font-size:9px;letter-spacing:-.25px}
 #calendarGrid .calendar-day-overtime,#calendarGrid .calendar-day-status{font-size:7px;letter-spacing:-.25px}
}

</style></head><body><h1>MYSHIFT · Havi jelentés</h1><p class="muted">'+safe(month)+' · '+safe(settings.name||"")+'</p><div class="cards"><div class="card">Ledolgozott idő<b>'+fmt(totalHours)+' óra</b></div><div class="card">Túlóra<b>'+fmt(summary.extra)+' óra</b></div><div class="card">Becsült nettó bér<b>'+money(summary.total)+'</b></div><div class="card">Munkanapok<b>'+work.length+'</b></div><div class="card">Vezetett utak<b>'+kmRows.length+'</b></div><div class="card">Vezetett kilométer<b>'+fmt(km)+' km</b></div></div><h2>Napi bejegyzések</h2><table><thead><tr><th>Dátum</th><th>Típus</th><th>Helyszín</th><th>Munkaidő</th></tr></thead><tbody>'+rows+'</tbody></table><p class="muted">A jelentés a MYSHIFT-ben rögzített adatokból készült. A nettó bér becslés a beállított díjazás alapján.</p><button class="no-print" onclick="window.print()">Nyomtatás / Mentés PDF-ként</button><script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>');
 popup.document.close();
}
function getWatchdogIssues(){
 const issues=[];
 const seen=new Set();
 works.forEach(e=>{
  if(!e?.date)return;
  if(seen.has(e.date))issues.push(e.date+": több munkabejegyzés ugyanarra a napra.");
  seen.add(e.date);
  if(e.category==="Munka"){
   if(!e.start||!e.end)issues.push(e.date+": hiányzik a kezdés vagy a befejezés.");
   else if(Number(e.breakMinutes||0)>(hours(e)*60+Number(e.breakMinutes||0)))issues.push(e.date+": a szünet hosszabb a teljes időtartamnál.");
  }
 });
 drives.forEach(e=>{
  if(Number(e.km)<0)issues.push((e.date||"Vezetési napló")+": negatív kilométerérték.");
  if(e.departure&&e.arrival&&duration(e.departure,e.arrival)<0)issues.push((e.date||"Vezetési napló")+": ellenőrizendő vezetési idő.");
 });
 return [...new Set(issues)];
}
function renderWatchdog(){
 const host=$("watchdogHint");if(!host)return;
 const issues=getWatchdogIssues();
 if(!issues.length){
  host.innerHTML='<div class="watchdog-quiet"><span class="watchdog-dot"></span><span>Adatok ellenőrizve</span></div>';
  return;
 }
 host.innerHTML='<details class="watchdog-quiet watchdog-has-issues"><summary><span class="watchdog-dot"></span><span>'+issues.length+' ellenőrizendő adat</span><span class="watchdog-open">Részletek</span></summary><ul>'+issues.slice(0,8).map(x=>'<li>'+String(x).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]))+'</li>').join("")+'</ul></details>';
}
function renderAchievementsPreview(){
 const host=$("achievementPreview"),toggle=$("achievementsEnabled");
 if(!host||!toggle)return;
 if(!toggle.checked){host.innerHTML='<p class="muted">Kikapcsolva – a rekordok nem jelennek meg.</p>';return;}
 const total=works.filter(e=>e.category==="Munka").reduce((sum,e)=>sum+hours(e),0);
 const bestDay=works.filter(e=>e.category==="Munka").reduce((best,e)=>Math.max(best,hours(e)),0);
 const km=drives.reduce((sum,e)=>sum+Math.max(0,Number(e.km)||0),0);
 const cards=[["Összes munkaóra",fmt(total)+" óra"],["Leghosszabb munkanap",fmt(bestDay)+" óra"],["Összes vezetett út",fmt(km)+" km"]];
 host.innerHTML='<div class="achievement-cards">'+cards.map(([label,value])=>'<div class="achievement-card"><small>'+label+'</small><strong>'+value+'</strong></div>').join("")+'</div>';
}
function enableNotifications(){
 if(!("Notification" in window)){alert("Ez a böngésző nem támogatja az értesítéseket.");return;}
 Notification.requestPermission().then(permission=>{if(permission==="granted")alert("Az értesítések engedélyezve vannak.");else alert("Az értesítési engedélyt nem kaptuk meg.");});
}
function checkReminder(){
 if(!settings.reminderEnabled||!("Notification" in window)||Notification.permission!=="granted")return;
 const now=new Date(),date=today();
 if(timeText(now)===settings.reminderTime&&lastReminderDate!==date){
  new Notification("MYSHIFT",{body:"Ne felejtsd el rögzíteni a mai munkaidődet!"});
  lastReminderDate=date;localStorage.setItem("mp_last_reminder_date",date);
 }
}
setInterval(checkReminder,15000);

  function renderAll(){renderCalendar();renderMonthly();renderYearly();renderDrives();renderHome();renderStatistics()}
restoreDriveGpsSession();
$("reportMonth").value=currentMonth();$("statsMonth").value=currentMonth();$("reportYear").value=new Date().getFullYear();
  driveCalendarMonth=new Date(currentMonth()+"-01T12:00:00");
selectedDriveDate=today();
$("driveDate").value=today();localStorage.removeItem("mp_timer");loadSettings();loadWork(null);renderAll();showPage("home");
