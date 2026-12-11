/*
 * MYSHIFT shared work-entry helpers.
 * Used by SAJÁT and CÉGES; authorization and persistence remain app-specific.
 */
(function(root){
 "use strict";
 function categoryToDb(value){
  const map={"Munka":"work","Szabadság":"vacation","Betegszabadság":"sick_leave","Nem dolgoztam":"not_worked",work:"work",vacation:"vacation",sick_leave:"sick_leave",not_worked:"not_worked"};
  return map[String(value||"").trim()]||"";
 }
 function entryMinutes(entry){
  const category=categoryToDb(entry?.category);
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
 function categoryLabel(value){
  const map={work:"Munka",vacation:"Szabadság",sick_leave:"Betegszabadság",not_worked:"Nem dolgoztam"};
  return map[value]||value||"Munka";
 }
 function dateKey(date){return root.MYSHIFT_DATE.toLocalDateKey(date);}
 function isValidDateKey(value){return root.MYSHIFT_DATE.isValidDateKey(value);}
 const api=Object.freeze({categoryToDb,entryMinutes,categoryLabel,dateKey,isValidDateKey});
 root.MYSHIFT_WORK_ENTRY_UTILS=api;
 root.myshiftCompanyCategoryToDb=categoryToDb;
 root.myshiftCompanyEntryMinutes=entryMinutes;
 root.myshiftCompanyCategoryLabel=categoryLabel;
 root.myshiftCompanyDateKey=dateKey;
 root.myshiftCompanyIsValidDateKey=isValidDateKey;
})(window);
