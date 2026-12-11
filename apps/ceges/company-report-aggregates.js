/* MYSHIFT CÉGES – shared, pure work-entry reporting aggregates.
 * Callers own organization scoping, authorization, fetching and presentation.
 */
(function(root){
 "use strict";
 function summarizeWorkEntries(rows,categoryToDb,entryMinutes){
  const entries=Array.isArray(rows)?rows:[];
  const kind=e=>categoryToDb(e.category);
  const minutes=e=>Math.max(0,Number(entryMinutes(e))||0);
  const work=entries.filter(e=>kind(e)==="work");
  const vacation=entries.filter(e=>kind(e)==="vacation");
  const sick=entries.filter(e=>kind(e)==="sick_leave");
  const other=entries.filter(e=>!["work","vacation","sick_leave"].includes(kind(e)));
  const sum=list=>list.reduce((n,e)=>n+minutes(e),0);
  const byMonth=Array(12).fill(0),byMonthWork=Array(12).fill(0),byMember=new Map(),byProject=new Map(),byMemberProject=new Map();
  for(const entry of entries){
   const uid=entry.user_id||"";
   if(uid){if(!byMember.has(uid))byMember.set(uid,[]);byMember.get(uid).push(entry);}
   const date=String(entry.work_date||"");
   const month=Number(date.slice(5,7));
   if(month>=1&&month<=12){byMonth[month-1]+=minutes(entry);if(kind(entry)==="work")byMonthWork[month-1]+=minutes(entry);}
   if(kind(entry)==="work"){
    const project=entry.project_id||"none";
    byProject.set(project,(byProject.get(project)||0)+minutes(entry));
    if(uid){if(!byMemberProject.has(uid))byMemberProject.set(uid,new Map());const projects=byMemberProject.get(uid);projects.set(project,(projects.get(project)||0)+minutes(entry));}
   }
  }
  return Object.freeze({
   entryCount:entries.length,uniqueMembers:new Set(entries.map(e=>e.user_id).filter(Boolean)).size,
   work,vacation,sick,other,workMinutes:sum(work),vacationMinutes:sum(vacation),sickMinutes:sum(sick),
   otherMinutes:sum(other),breakMinutes:work.reduce((n,e)=>n+Math.max(0,Number(e.break_minutes)||0),0),
   approved:entries.filter(e=>e.approval_status==="approved").length,
   pending:entries.filter(e=>e.approval_status==="pending").length,
   rejected:entries.filter(e=>e.approval_status==="rejected").length,
   byMonth,byMonthWork,byMember,byProject,byMemberProject,
   daily:Object.freeze({entryCount:entries.length,uniqueMembers:new Set(entries.map(e=>e.user_id).filter(Boolean)).size,
    totalMinutes:entries.reduce((n,e)=>n+minutes(e),0),
    breakMinutes:entries.reduce((n,e)=>n+Math.max(0,Number(e.break_minutes)||0),0),
    pending:entries.filter(e=>e.approval_status==="pending").length})
  });
 }
 root.myshiftCompanySummarizeWorkEntries=summarizeWorkEntries;
})(typeof window!=="undefined"?window:globalThis);
