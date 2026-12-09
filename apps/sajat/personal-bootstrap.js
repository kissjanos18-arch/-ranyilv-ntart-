/* MYSHIFT SAJÁT – earliest app identity bootstrap.
 * Must load in the document head before shared runtime and application scripts.
 */
"use strict";
window.MYSHIFT_APP_KIND = "sajat";
try { localStorage.setItem("myshift_sajat_last_workspace_v1", "personal"); } catch (error) {}
