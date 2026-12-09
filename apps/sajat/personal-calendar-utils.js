function getHungarianEasterSunday(year){
 // Meeus/Jones/Butcher algorithm: Gregorian Easter Sunday.
 const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
 const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
 const month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;
 return new Date(year,month-1,day,12);
}
window.getHungarianEasterSunday = getHungarianEasterSunday;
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
window.getHungarianCalendarDayInfo = getHungarianCalendarDayInfo;
window.MYSHIFT_PERSONAL_CALENDAR_UTILS = Object.freeze({ getHungarianEasterSunday, getHungarianCalendarDayInfo });
