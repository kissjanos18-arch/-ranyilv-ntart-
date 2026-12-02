(function(){
function myshiftSelectPlatformOrgTab(button,tab){
 const card=button.closest(".platform-org-card");
 if(!card)return;
 card.querySelectorAll("[data-org-tab]").forEach(item=>{
  const active=item===button;
  item.classList.toggle("is-active",active);
  item.setAttribute("aria-selected",active?"true":"false");
 });
 card.querySelectorAll("[data-org-pane]").forEach(panel=>{
  panel.hidden=panel.getAttribute("data-org-pane")!==tab;
 });
 if(tab==="members")myshiftLoadPlatformOrganizationMembers(card);
}

})();