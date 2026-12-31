"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const test=require("node:test");
const root=__dirname;
const entry=fs.readFileSync(path.join(root,"index.html"),"utf8");
const css=fs.readFileSync(path.join(root,"project-work-location.css"),"utf8");
const worker=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");

test("SAJÁT project selection is optional and location bubbles appear only for a selected project",()=>{
 assert.match(entry,/id="workProject" onchange="handleWorkProjectChange\(\)"/);
 assert.match(entry,/id="workLocationWrap" class="hidden"/);
 assert.match(entry,/data-work-location="workshop"/);
 assert.match(entry,/data-work-location="site"/);
 assert.match(entry,/onclick="setWorkLocation\('workshop'\)"/);
 assert.match(entry,/onclick="setWorkLocation\('site'\)"/);
 assert.match(entry,/id="workplace" value="Műhely"/);
 assert.match(entry,/function handleWorkProjectChange\(\)/);
 assert.match(entry,/function setWorkLocation\(location\)/);
 assert.match(css,/\.work-location-pill\.active/);
});

test("the legacy one-off custom workplace remains available without becoming a project",()=>{
 assert.match(entry,/id="workCustomPlaceStatus"/);
 assert.match(entry,/onclick="setCustomWorkplace\(\)"/);
 assert.match(entry,/function setCustomWorkplace\(\)/);
 assert.match(entry,/\$\("workProject"\)\.value=""/);
 assert.match(entry,/\$\("workplace"\)\.value=place\.trim\(\)/);
});

test("project and location are saved separately without changing the existing time calculation",()=>{
 assert.match(entry,/projectName:\$\("workProject"\)\.value\|\|null/);
 assert.match(entry,/workLocation:\$\("workProject"\)\.value\?/);
 assert.match(entry,/workplace:\$\("workplace"\)\.value\|\|"Műhely"/);
 assert.match(entry,/const currentTotal=getTotalWorkedHours\(works\)/);
 assert.match(entry,/works\.push\(e\)/);
});

test("legacy work entries keep their project association when opened and copied",()=>{
 assert.match(entry,/function myshiftWorkEntryProjectName\(entry\)/);
 assert.match(entry,/const legacyProject=legacyPlace==="Műhely"\?null:projects\.find\(p=>p\.name===String\(e\?\.projectName\|\|legacyPlace\)\)/);
 assert.match(entry,/if\(legacyPlace==="Műhely"\)return ""/);
 assert.match(entry,/const previousProject=previousPlace==="Műhely"\?null:projects\.find\(p=>p\.name===String\(previous\.projectName\|\|previousPlace\)\)/);
 assert.match(entry,/myshiftWorkEntryProjectName\(e\)===p\.name/);
});

test("SAJÁT offline cache includes the new selector stylesheet and has a new version",()=>{
 assert.match(worker,/const CACHE_VERSION = "v[0-9]+"/);
 assert.match(worker,/"\.\/project-work-location\.css"/);
 assert.match(entry,/<link rel="stylesheet" href="\.\/project-work-location\.css">/);
});
