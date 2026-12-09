/*
 * MYSHIFT shared browser helpers.
 * Source snapshot: architecture/three-app-separation-plan / apps/sajat/index.html
 * Shared DOM lookup and paginated PostgREST helper only.
 */
const $=id=>document.getElementById(id);
async function myshiftFetchAllRows(queryFactory,pageSize=1000){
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