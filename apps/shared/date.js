/*
 * MYSHIFT shared date-key helpers.
 * Date keys are calendar dates (YYYY-MM-DD), not timestamps; validation is
 * timezone-independent and local key formatting deliberately uses local fields.
 */
(function(root){
 "use strict";
 function isValidDateKey(value){
  if(typeof value!=="string"||!/^\\d{4}-\\d{2}-\\d{2}$/.test(value))return false;
  const [year,month,day]=value.split("-").map(Number);
  if(year<100||month<1||month>12||day<1||day>31)return false;
  const date=new Date(Date.UTC(year,month-1,day));
  return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day;
 }
 function toLocalDateKey(date){
  if(!(date instanceof Date)||!Number.isFinite(date.getTime()))throw new TypeError("Érvényes dátum szükséges.");
  return date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");
 }
 root.MYSHIFT_DATE=Object.freeze({isValidDateKey,toLocalDateKey});
})(window);
