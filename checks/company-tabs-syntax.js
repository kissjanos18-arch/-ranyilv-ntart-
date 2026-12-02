(function(){
function myshiftSelectPlatformOrgTab(button,tab){
 const card=button.closest(".platform-org-card");
 if(!card)return;
 card.querySelectorAll("[data-org-tab]").forEach(item=>{
  const active=item===button;
  item.classList.toggle("is-active",active);
  item.setAttribute("aria-selected",active?"true":"false");
  item.tabIndex=active?0:-1;
 });
 card.querySelectorAll("[data-org-pane]").forEach(panel=>{
  panel.hidden=panel.getAttribute("data-org-pane")!==tab;
 });
 if(tab==="members")myshiftLoadPlatformOrganizationMembers(card);
}

function myshiftHandlePlatformOrgTabKey(event,button){
 const card=button.closest(".platform-org-card");
 if(!card)return;
 const tabs=Array.from(card.querySelectorAll("[data-org-tab]"));
 const index=tabs.indexOf(button);
 if(index<0)return;
 let next=index;
 if(event.key==="ArrowRight")next=(index+1)%tabs.length;
 else if(event.key==="ArrowLeft")next=(index-1+tabs.length)%tabs.length;
 else if(event.key==="Home")next=0;
 else if(event.key==="End")next=tabs.length-1;
 else return;
 event.preventDefault();
 const target=tabs[next];
 target.focus();
 myshiftSelectPlatformOrgTab(target,target.getAttribute("data-org-tab"));
}

})();