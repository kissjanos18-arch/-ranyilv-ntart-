/* CÉGES compatibility entry point. Shared work-entry helpers are loaded first. */
(function(root){
 "use strict";
 if(!root.MYSHIFT_WORK_ENTRY_UTILS)throw new Error("A közös munkaidő-segédmodul nem töltődött be.");
})(window);
