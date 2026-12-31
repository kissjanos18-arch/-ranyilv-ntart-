export function isWithinReminderWindow(currentHHMM:string,targetHHMM:string,windowMinutes=15):boolean{
 const valid=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 if(!valid.test(currentHHMM)||!valid.test(targetHHMM)||!Number.isInteger(windowMinutes)||windowMinutes<0)return false;
 const toMinutes=(value:string)=>Number(value.slice(0,2))*60+Number(value.slice(3,5));
 const elapsed=toMinutes(currentHHMM)-toMinutes(targetHHMM);
 return elapsed>=0&&elapsed<=windowMinutes;
}
