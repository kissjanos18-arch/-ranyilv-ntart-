"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");

test("SAJÁT migration preparation classifies both existing owner targets as merge-only", () => {
  assert.match(html, /const targetPresence=targetNames\.map\(name=>inventory\.some\(row=>row&&row\.name===name\)\)/);
  assert.match(html, /if\(targetPresence\.some\(Boolean\)&&!targetPresence\.every\(Boolean\)\)/);
  assert.match(html, /strategy="merge-existing-targets"/);
  assert.match(html, /buildExistingTargetMergePlan\(/);
  assert.match(html, /overwritesTargetRecords!==false/);
  assert.match(html, /deletesSourceRecords!==false/);
});

test("SAJÁT migration preparation refuses a partial existing-target pair before copy", () => {
  const partialGuard = html.indexOf("if(targetPresence.some(Boolean)&&!targetPresence.every(Boolean))");
  const createPlan = html.indexOf("buildIndexedDBCopyPlan(", partialGuard);
  assert.ok(partialGuard >= 0);
  assert.ok(createPlan > partialGuard);
  assert.match(html.slice(partialGuard, createPlan), /throw new Error\(/);
  assert.match(html.slice(partialGuard, createPlan), /részleges célállapot/);
});

test("SAJÁT execution routes existing targets through the journaled merge executor", () => {
  const branch = html.indexOf('if(prepared.strategy==="merge-existing-targets")');
  const merge = html.indexOf("executeExistingTargetMerge(indexedDB", branch);
  const copy = html.indexOf("copyIndexedDBTargets(indexedDB", branch);
  assert.ok(branch >= 0 && merge > branch && copy > merge);
  assert.match(html.slice(branch, copy), /existing-target-merge-verified/);
  assert.match(html.slice(branch, copy), /mergeResult/);
});

test("SAJÁT fresh-target path remains separate and legacy sources are retained", () => {
  const branch = html.indexOf('if(prepared.strategy==="merge-existing-targets")');
  const copy = html.indexOf("copyIndexedDBTargets(indexedDB", branch);
  const validation = html.indexOf('if(!result.ok)', copy);
  assert.ok(copy > branch && validation > copy);
  assert.match(html.slice(copy, validation), /copyPlan:prepared\.plan/);
  assert.match(html, /deletesLegacyData:false/);
});
