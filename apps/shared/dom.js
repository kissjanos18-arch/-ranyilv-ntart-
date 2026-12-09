/*
 * MYSHIFT shared browser helpers.
 * Presentation-only DOM lookup and paginated PostgREST helper.
 * This module intentionally exports one namespace and no application globals.
 */
(function(global){
 "use strict";
 function getElementById(id){return document.getElementById(id);}
 function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,character=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[character]));}
 function querySelectorAll(selector){return document.querySelectorAll(selector);}
 async function fetchAllRows(queryFactory,pageSize=1000){
  if(typeof queryFactory!=="function")throw new TypeError("A lapozott lekérdezéshez függvény szükséges.");
  if(!Number.isSafeInteger(pageSize)||pageSize<1)throw new RangeError("Az oldalméret pozitív egész szám kell legyen.");
  const rows=[];
  for(let from=0;;from+=pageSize){
   const {data,error}=await queryFactory().range(from,from+pageSize-1);
   if(error)return {data:null,error};
   const page=Array.isArray(data)?data:[];
   rows.push(...page);
   if(page.length<pageSize)break;
  }
  return {data:rows,error:null};
 }
 global.MYSHIFT_DOM=Object.freeze({getElementById,querySelectorAll,fetchAllRows,escapeHtml});
})(window);
