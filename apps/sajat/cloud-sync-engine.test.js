/* Run: node --test apps/sajat/cloud-sync-engine.test.js */
"use strict";
const assert=require("node:assert/strict");
const {test}=require("node:test");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"cloud-sync-engine.js"),"utf8");
const window={};
let nextTimerId=0;const activeTimers=new Set();const timerContext={setInterval(callback,delay){const timer={id:++nextTimerId,callback,delay};activeTimers.add(timer);return timer;},clearInterval(timer){activeTimers.delete(timer);},setTimeout,clearTimeout};
vm.runInNewContext(source,{window,globalThis:window,Date,JSON,Map,Set,Symbol,Object,Array,String,Number,Math,...timerContext});
const engine=window.MYSHIFT_SYNC_ENGINE;
const plain=value=>JSON.parse(JSON.stringify(value));

test("cloud snapshots are explicitly personal MYSHIFT data and preserve supported collections",()=>{
 const snapshot=engine.createSnapshot({works:[{id:"w1"}],drives:[{id:"d1"}],projects:[{name:"Műhely"}],settings:{rate:3000},garageVehicles:[{id:"v1"}]});
 assert.equal(snapshot.app,"MYSHIFT");
 assert.equal(snapshot.version,1);
 assert.deepEqual(plain(snapshot.works),[{id:"w1"}]);
 assert.deepEqual(plain(snapshot.drives),[{id:"d1"}]);
 assert.deepEqual(plain(snapshot.projects),[{name:"Műhely"}]);
 assert.deepEqual(plain(snapshot.garageVehicles),[{id:"v1"}]);
 assert.ok(Number.isFinite(Date.parse(snapshot.updatedAt)));
});

test("snapshot validation rejects wrong app identity, missing arrays and malformed settings",()=>{
 const valid={app:"MYSHIFT",works:[],drives:[],projects:[],settings:{}};
 assert.equal(engine.validateSnapshot(valid).ok,true);
 for(const invalid of [
  {...valid,app:"MYSHIFT CÉGES"},
  {...valid,works:null},
  {...valid,drives:{}},
  {...valid,projects:""},
  {...valid,settings:null},
  {...valid,settings:[]},
  {...valid,garageVehicles:{}}
 ]) assert.equal(engine.validateSnapshot(invalid).ok,false);
});

test("legacy project strings normalize without changing already structured projects",()=>{
 const projects=engine.normalizeProjects(["Műhely",{name:"Telephely",hours:6}]);
 assert.deepEqual(plain(projects),[{name:"Műhely",hours:8},{name:"Telephely",hours:6}]);
});

test("three-way merge preserves independent edits from local and cloud",()=>{
 const result=engine.merge3({settings:{rate:3000,theme:"dark"}},{settings:{rate:3500,theme:"dark"}},{settings:{rate:3000,theme:"light"}});
 assert.deepEqual(plain(result.value),{settings:{rate:3500,theme:"light"}});
 assert.deepEqual(plain(result.conflicts),[]);
});

test("three-way merge reports same-field conflicts and keeps local value for explicit resolution",()=>{
 const result=engine.merge3({settings:{rate:3000}},{settings:{rate:3500}},{settings:{rate:4000}});
 assert.equal(result.value.settings.rate,3500);
 assert.deepEqual(plain(result.conflicts),["adatok.settings.rate"]);
});

test("three-way merge retains additions and deletions when the other side is unchanged",()=>{
 const base={works:[{id:"a"},{id:"b"}]};
 const local={works:[{id:"a"},{id:"c"}]};
 const remote={works:[{id:"a"},{id:"b"},{id:"d"}]};
 const result=engine.merge3(base,local,remote);
 assert.deepEqual(plain(result.value.works),[{id:"a"},{id:"c"},{id:"d"}]);
 assert.deepEqual(plain(result.conflicts),[]);
});

test("drive merge refuses ambiguous legacy or duplicate identifiers instead of silently merging",()=>{
 const result=engine.merge3({drives:[{date:"2026-12-01",km:10}]},{drives:[{date:"2026-12-01",km:12}]},{drives:[{date:"2026-12-01",km:14}]});
 assert.deepEqual(plain(result.value.drives),[{date:"2026-12-01",km:12}]);
 assert.deepEqual(plain(result.conflicts),["adatok.drives.legacy-or-duplicate-id"]);
});

test("array diff accounts for duplicate values without losing multiplicity",()=>{
 const result=engine.arrayDiff([{id:"a"},{id:"a"},{id:"b"}],[{id:"a"},{id:"c"}]);
 assert.deepEqual(plain(result.localOnly),[{id:"a"},{id:"b"}]);
 assert.deepEqual(plain(result.remoteOnly),[{id:"c"}]);
});

test("local-data detection recognizes all personal data sources and empty state",()=>{
 assert.equal(engine.hasLocalData({works:[],drives:[],projects:[],garageVehicles:[],storedKeys:[]}),false);
 assert.equal(engine.hasLocalData({works:[{}],drives:[],projects:[],garageVehicles:[],storedKeys:[]}),true);
 assert.equal(engine.hasLocalData({works:[],drives:[],projects:[],garageVehicles:[{}],storedKeys:[]}),true);
 assert.equal(engine.hasLocalData({works:[],drives:[],projects:[],garageVehicles:[],storedKeys:["legacy"]}),true);
});

test("retry policy is bounded and only retries transient failures",()=>{
 assert.deepEqual(plain(engine.retryDelays()),[2000,5000,10000]);
 for(const status of [408,425,429,500,503])assert.equal(engine.isRetryableError({status}),true);
 for(const status of [400,401,403,404])assert.equal(engine.isRetryableError({status}),false);
 assert.equal(engine.isRetryableError({message:"Failed to fetch"}),true);
 assert.equal(engine.isRetryableError({message:"invalid input"}),false);
});

test("remote read and write adapters target only the personal storage table and user key",async()=>{
 const calls=[];
 const client={from(table){calls.push(["from",table]);return {select(fields){calls.push(["select",fields]);return this;},eq(key,value){calls.push(["eq",key,value]);return this;},maybeSingle(){return Promise.resolve({data:null,error:null});},update(value){calls.push(["update",value]);return this;},insert(value){calls.push(["insert",value]);return this;}};}};
 await engine.readRemote(client,"user-1");
 await engine.readRemoteVersion(client,"user-1");
 await engine.writeRemote(client,"user-1",{app:"MYSHIFT"},null,"2026-12-09T12:00:00Z");
 assert.ok(calls.some(call=>call[0]==="from"&&call[1]==="myshift_user_data"));
 assert.ok(calls.some(call=>call[0]==="eq"&&call[1]==="user_id"&&call[2]==="user-1"));
 assert.ok(calls.some(call=>call[0]==="insert"&&call[1].user_id==="user-1"));
 assert.ok(calls.every(call=>call[0]!=="from"||call[1]==="myshift_user_data"));
});

test("conditional remote update uses the expected version to avoid overwriting newer cloud data",async()=>{
 const calls=[];
 const client={from(table){return {update(value){calls.push(["update",value]);return this;},eq(key,value){calls.push(["eq",key,value]);return this;},select(){return this;},maybeSingle(){return Promise.resolve({data:null,error:null});}};}};
 await engine.writeRemote(client,"user-2",{app:"MYSHIFT"},"previous-version","next-version");
 assert.ok(calls.some(call=>call[0]==="eq"&&call[1]==="updated_at"&&call[2]==="previous-version"));
});

test("polling timer helpers replace and stop an existing timer",()=>{
 const callback=()=>{};
 const first=engine.startPolling(callback,null,1234);
 assert.equal(first.delay,1234);
 assert.equal(activeTimers.has(first),true);
 const second=engine.startPolling(callback,first,4321);
 assert.equal(activeTimers.has(first),false);
 assert.equal(activeTimers.has(second),true);
 assert.equal(second.delay,4321);
 const stopped=engine.stopPolling(second);
 assert.equal(stopped,null);
 assert.equal(activeTimers.has(second),false);
});
