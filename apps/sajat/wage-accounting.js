(function(root){
"use strict";
function validMonth(value){return typeof value==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(value);}
function clone(value){return JSON.parse(JSON.stringify(value));}
function monthOf(date){return typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)?date.slice(0,7):"";}
function findClosure(closures,month){return (Array.isArray(closures)?closures:[]).find(x=>x&&x.month===month)||null;}
function createClosure(month,workEntries,driveEntries,payroll,drivingPay,createdAt){
 if(!validMonth(month))throw new TypeError("Érvényes elszámolási hónap szükséges.");
 return {id:"wage-month-"+month,month,closedAt:createdAt||new Date().toISOString(),
  workEntries:clone(Array.isArray(workEntries)?workEntries:[]),lateEntries:[],latePayroll:{},
  driveEntries:clone(Array.isArray(driveEntries)?driveEntries:[]),lateDriveEntries:[],lateDrivingPay:0,
  payroll:clone(payroll||{}),drivingPay:Number(drivingPay)||0};
}
function appendClosure(closures,closure){
 const rows=Array.isArray(closures)?closures:[];
 if(findClosure(rows,closure.month))throw new Error("Ez a hónap már le van zárva.");
 return [...rows,clone(closure)].sort((a,b)=>a.month.localeCompare(b.month));
}
function appendCorrection(corrections,correction){
 if(!correction||!validMonth(correction.month)||!Array.isArray(correction.entries))throw new TypeError("Érvénytelen bérkorrekció.");
 const rows=Array.isArray(corrections)?corrections:[];
 if(rows.some(x=>x&&x.id===correction.id))throw new Error("Ez a korrekció már szerepel a naplóban.");
 return [...rows,clone(correction)];
}
function correctionsForMonth(corrections,month){
 return (Array.isArray(corrections)?corrections:[]).filter(x=>x&&x.month===month).reduce((sum,x)=>sum+(Number(x.workDelta)||0)+(Number(x.drivingDelta)||0),0);
}
function mergePayroll(snapshot,latePayroll,workDelta){
 const base=snapshot||{},late=latePayroll||{},out={};
 for(const key of new Set([...Object.keys(base),...Object.keys(late)])){
  const a=Number(base[key]),b=Number(late[key]);
  out[key]=Number.isFinite(a)||Number.isFinite(b)?(Number.isFinite(a)?a:0)+(Number.isFinite(b)?b:0):(base[key]??late[key]);
 }
 out.total=(Number(base.total)||0)+(Number(late.total)||0)+(Number(workDelta)||0);
 out.correctionAmount=Number(workDelta)||0;
 return out;
}
root.MYSHIFT_WAGE_ACCOUNTING=Object.freeze({validMonth,monthOf,findClosure,createClosure,appendClosure,appendCorrection,correctionsForMonth,mergePayroll});
})(typeof window!=="undefined"?window:globalThis);
