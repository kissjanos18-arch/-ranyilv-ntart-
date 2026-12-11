/* MYSHIFT SAJÁT – desktop navigation layout adjustment.
 * Kept as a classic script at the original execution point, before <main>,
 * so the legacy page markup and global navigation behavior remain unchanged.
 */
"use strict";

(function(){
 const nav=document.querySelector('nav.glass-nav');
 if(!nav || !window.matchMedia('(min-width: 761px)').matches) return;
 nav.querySelectorAll('.nav-group').forEach(group=>{
  group.classList.remove('is-collapsed');
  group.classList.add('is-expanded');
  const label=group.querySelector('.nav-group-label');
  if(label){
   label.removeAttribute('role');
   label.removeAttribute('tabindex');
   label.removeAttribute('aria-expanded');
  }
 });
})();
