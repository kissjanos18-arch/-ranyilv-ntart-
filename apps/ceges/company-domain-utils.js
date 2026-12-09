/* MYSHIFT CÉGES – pure work-entry domain helpers. Loaded before company.js. */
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
