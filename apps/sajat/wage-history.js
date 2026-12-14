(function(root){
"use strict";
function validDate(value){return typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+"T12:00:00"))&&new Date(value+"T12:00:00").toISOString().slice(0,10)===value;}
function normalize(history,legacyRate){
 const rows=Array.isArray(history)?history.filter(x=>x&&validDate(x.effectiveFrom)&&Number.isFinite(Number(x.rate))&&Number(x.rate)>0).map(x=>({...x,rate:Number(x.rate)})):[];
 if(!rows.some(x=>x.effectiveFrom==="0001-01-01"))rows.push({id:"legacy-initial",effectiveFrom:"0001-01-01",rate:Number(legacyRate)>0?Number(legacyRate):3000,createdAt:null,source:"legacy"});
 const byDate=new Map();rows.forEach(x=>byDate.set(x.effectiveFrom,x));
 return [...byDate.values()].sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
}
function rateAt(history,date,legacyRate){
 const rows=normalize(history,legacyRate);
 if(!validDate(date))return rows[0].rate;
 let selected=rows[0];for(const row of rows){if(row.effectiveFrom<=date)selected=row;else break;}return selected.rate;
}
function add(history,legacyRate,rate,effectiveFrom,createdAt){
 const amount=Number(rate);if(!Number.isSafeInteger(amount)||amount<1||amount>10000000)throw new RangeError("Az órabér 1 és 10 000 000 Ft közötti egész szám legyen.");
 if(!validDate(effectiveFrom)||effectiveFrom==="0001-01-01")throw new TypeError("Érvényes kezdődátumot adj meg.");
 const rows=normalize(history,legacyRate);if(rows.some(x=>x.effectiveFrom===effectiveFrom))throw new Error("Erre a dátumra már van bérváltozás. Módosítás helyett válassz másik kezdődátumot.");
 const previousRate=rateAt(rows,effectiveFrom,legacyRate);
 const entry={id:"wage-"+effectiveFrom+"-"+String(createdAt||new Date().toISOString()),effectiveFrom,rate:amount,previousRate,createdAt:createdAt||new Date().toISOString(),source:"user"};
 const sorted=[...rows,entry].sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));\n return sorted.map((row,index)=>index===0?row:{...row,previousRate:sorted[index-1].rate});
}
root.MYSHIFT_WAGE_HISTORY=Object.freeze({validDate,normalize,rateAt,add});
})(typeof window!=="undefined"?window:globalThis);
