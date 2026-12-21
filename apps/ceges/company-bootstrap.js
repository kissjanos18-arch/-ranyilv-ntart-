    window.MYSHIFT_APP_KIND="company";
    let myshiftSupabase=null,myshiftCloudUser=null,myshiftIsPlatformAdmin=false;
    let myshiftCompanyLastAuthRevision=-1;
    const myshiftCurrentWorkspace=()=> "company";
    function myshiftCloudStatus(message,isError=false){const el=document.getElementById("companyCloudStatus");if(el){el.textContent=message;el.style.color=isError?"#ff8b99":"";}}
    function syncMobileActiveGroup(page,expandActiveGroup=true,closeGroups=false){
      const nav=document.querySelector("nav.glass-nav");if(!nav)return;
      const pageGroups={home:"",calendar:"MUNKAVÉGZÉS",timeline:"MUNKAVÉGZÉS",employees:"MUNKAVÉGZÉS",schedule:"MUNKAVÉGZÉS","daily-report":"MUNKAVÉGZÉS",driving:"MUNKAVÉGZÉS",garage:"JÁRMŰVEK","inspection-expiries":"JÁRMŰVEK",monthly:"PÉNZÜGYEK","my-payroll":"PÉNZÜGYEK",statistics:"ELEMZÉSEK",yearly:"ELEMZÉSEK",projects:"PROJEKTEK","project-map":"PROJEKTEK","job-file":"PROJEKTEK",vault:"RENDSZER",notifications:"RENDSZER",settings:"RENDSZER"};
      const activeLabel=pageGroups[page]||"";
      nav.querySelectorAll(".nav-group").forEach(group=>{
        const label=(group.querySelector(".nav-group-label")?.textContent||"").trim().toUpperCase();
        const toggle=group.previousElementSibling?.classList.contains("mobile-group-toggle")?group.previousElementSibling:null;
        const active=!!activeLabel&&label===activeLabel;
        if(toggle){toggle.classList.toggle("active",active);toggle.setAttribute("aria-current",active?"location":"false");}
        if(expandActiveGroup||closeGroups){
          const shouldOpen=expandActiveGroup&&active;
          group.classList.toggle("mobile-open",shouldOpen);
          if(toggle)toggle.setAttribute("aria-expanded",String(shouldOpen));
        }
      });
      nav.querySelectorAll("button[data-page]").forEach(button=>{
        const active=button.dataset.page===page;
        button.classList.toggle("active",active);button.setAttribute("aria-current",active?"page":"false");
      });
    }
    function setupMobileGroupNavigation(){
      const nav=document.querySelector("nav.glass-nav");if(!nav||nav.dataset.mobileGroupsReady==="true")return;
      nav.dataset.mobileGroupsReady="true";
      const configs={"MUNKAVÉGZÉS":["Munkavégzés","▣"],"JÁRMŰVEK":["Járművek","◈"],"PÉNZÜGYEK":["Pénzügyek","₣"],"ELEMZÉSEK":["Elemzések","▥"],"PROJEKTEK":["Projektek","▱"],"RENDSZER":["Rendszer","⚙"]};
      const groups=[...nav.querySelectorAll(".nav-group")];
      groups.forEach(group=>{
        const label=(group.querySelector(".nav-group-label")?.textContent||"").trim().toUpperCase();
        const config=configs[label];if(!config)return;
        const toggle=document.createElement("button");toggle.type="button";toggle.className="mobile-group-toggle";
        toggle.setAttribute("aria-expanded","false");toggle.setAttribute("aria-label",config[0]+" menü");
        toggle.innerHTML='<span class="nav-icon" aria-hidden="true">'+config[1]+'</span><span>'+config[0]+'</span>';
        toggle.addEventListener("click",event=>{
          event.stopPropagation();const willOpen=!group.classList.contains("mobile-open");
          groups.forEach(other=>{
            other.classList.toggle("mobile-open",other===group&&willOpen);
            const otherToggle=other.previousElementSibling?.classList.contains("mobile-group-toggle")?other.previousElementSibling:null;
            if(otherToggle)otherToggle.setAttribute("aria-expanded",String(other===group&&willOpen));
          });
          const currentPage=nav.querySelector("button[data-page][aria-current='page']")?.dataset.page||"home";
          syncMobileActiveGroup(currentPage,false);
        });
        nav.insertBefore(toggle,group);
      });
      // Capture the route selection before inline onclick handlers run. This guarantees
      // that a mobile submenu is closed even when a page handler stops bubbling later.
      nav.addEventListener("click",event=>{
        const pageButton=event.target.closest("button[data-page]");if(!pageButton)return;
        const mobile=window.matchMedia("(max-width:760px)").matches;
        syncMobileActiveGroup(pageButton.dataset.page,!mobile,mobile);
      },true);
      syncMobileActiveGroup("home",true);
    }
    function showPage(page){if(typeof myshiftCompanyShowPage==="function")myshiftCompanyShowPage(page);const mobile=window.matchMedia("(max-width:760px)").matches;syncMobileActiveGroup(page,!mobile,mobile);}
    async function myshiftCompanySignIn(){
      const email=document.getElementById("companyLoginEmail")?.value.trim(),password=document.getElementById("companyLoginPassword")?.value||"";
      if(!email||!password){myshiftCloudStatus("Add meg az e-mail-címedet és a jelszavadat.",true);return;}
      const authRevision=window.MYSHIFT_RUNTIME.revision;
      try{myshiftCloudStatus("Bejelentkezés…");await window.MYSHIFT_RUNTIME.signIn(email,password);}
      catch(error){if(!window.MYSHIFT_RUNTIME.isCurrentRevision(authRevision,authRevision))return;myshiftCloudStatus(error?.message||"A bejelentkezés nem sikerült.",true);}
    }
    async function myshiftCompanySignUp(){
      const email=document.getElementById("companyLoginEmail")?.value.trim(),password=document.getElementById("companyLoginPassword")?.value||"";
      if(!email||password.length<8){myshiftCloudStatus("Adj meg érvényes e-mail-címet és legalább 8 karakteres jelszót.",true);return;}
      const authRevision=window.MYSHIFT_RUNTIME.revision;
      try{myshiftCloudStatus("Fiók létrehozása…");const {data,error}=await window.MYSHIFT_RUNTIME.signUp(email,password,{emailRedirectTo:location.origin+location.pathname});if(error)throw error;if(data.session){await window.MYSHIFT_RUNTIME.initialize();}else if(window.MYSHIFT_RUNTIME.isCurrentRevision(authRevision,authRevision))myshiftCloudStatus("Fiók létrejött. Erősítsd meg az e-mail-címedet, majd jelentkezz be.");}
      catch(error){if(!window.MYSHIFT_RUNTIME.isCurrentRevision(authRevision,authRevision))return;myshiftCloudStatus(error?.message||"A fiók létrehozása nem sikerült.",true);}
    }
    async function myshiftCompanySignOut(){
      const userId=myshiftCloudUser?.id||"",authRevision=window.MYSHIFT_RUNTIME.revision;
      try{
        await window.MYSHIFT_RUNTIME.signOut();
        // Csak a ténylegesen kijelentkeztetett sessiont takarítjuk.
        // Egy közben belépett másik fiók felületét a régi válasz nem zárhatja le.
        if(!window.MYSHIFT_RUNTIME.user&&window.MYSHIFT_RUNTIME.revision>authRevision){
          document.getElementById("companyAppShell").hidden=true;document.getElementById("companyOrganizationSetup").hidden=true;document.getElementById("companyAuthPanel").classList.remove("hidden");document.getElementById("companySignOutButton").hidden=true;document.getElementById("companySignedInEmail").textContent="Nincs bejelentkezve";if(typeof myshiftCompanyResetSessionState==="function")myshiftCompanyResetSessionState();myshiftCloudStatus("Kiléptél. A helyi személyes adatokhoz nem nyúltunk.");
        }
      }catch(error){if(window.MYSHIFT_RUNTIME.revision===authRevision&&window.MYSHIFT_RUNTIME.user?.id===userId)myshiftCloudStatus(error?.message||"A kijelentkezés nem sikerült.",true);}
    }
    function myshiftCompanyApplySession(state){
      const revision=Number(state?.revision);
      if(!window.MYSHIFT_RUNTIME?.isCurrentRevision(revision,myshiftCompanyLastAuthRevision))return;
      myshiftCompanyLastAuthRevision=revision;
      const previousUserId=myshiftCloudUser?.id||"";
      const nextUserId=state.user?.id||"";
      if(previousUserId!==nextUserId&&typeof myshiftCompanyResetSessionState==="function")myshiftCompanyResetSessionState();
      myshiftSupabase=state.client;myshiftCloudUser=state.user;
      const auth=document.getElementById("companyAuthPanel"),app=document.getElementById("companyAppShell"),setup=document.getElementById("companyOrganizationSetup"),out=document.getElementById("companySignOutButton"),email=document.getElementById("companySignedInEmail");
      if(!state.user){document.getElementById("companyShellBootstrapLoading")?.remove();auth?.classList.remove("hidden");if(app)app.hidden=true;if(setup)setup.hidden=true;if(out)out.hidden=true;if(email)email.textContent="Nincs bejelentkezve";return;}
      if(auth)auth.classList.add("hidden");if(setup)setup.hidden=true;if(out)out.hidden=false;if(email)email.textContent=state.user.email||"Bejelentkezve";
      if(app)app.hidden=false;
      if(typeof myshiftCompanyBootstrap==="function")void myshiftCompanyBootstrap();
    }
    async function myshiftCompanyStart(){
      const root=document.documentElement;
      const appKinds=["myshift-app-sajat","myshift-app-ceges","myshift-app-kozponti"].filter(kind=>root.classList.contains(kind));
      if(appKinds.length!==1||appKinds[0]!=="myshift-app-ceges"||!window.MYSHIFT_RUNTIME){
        myshiftCloudStatus("A CÉGES alkalmazásazonosítás nem megfelelő; az alkalmazásindítás biztonsági okból leállt.",true);
        return;
      }
      try{
        const mount=document.getElementById("companyWorkspaceMount"),response=await fetch("./company-workspace.html?v=55",{cache:"no-store"});
        if(!response.ok)throw new Error("A céges felület nem tölthető be ("+response.status+").");
        let fragment=await response.text();
        fragment=fragment.replace(/<select id="companyOrganizationSelect"[^>]*><\/select>/,'');
        mount.innerHTML=fragment;
        mount.insertAdjacentHTML("afterbegin",'<div id="companyShellBootstrapLoading" class="company-shell-loading company-shell-bootstrap-loading" role="status"><img src="./myshift-loading.svg" alt="" width="58" height="58"><span>A céges munkaterület előkészítése…</span></div>');
        const script=document.createElement("script");script.src="./company.js";script.async=false;
        script.onload=async()=>{
          const dashboardScript=document.createElement("script");dashboardScript.src="./company-dashboard.js?v=56";dashboardScript.async=false;
          dashboardScript.onload=async()=>{window.MYSHIFT_RUNTIME.subscribe(myshiftCompanyApplySession);await window.MYSHIFT_RUNTIME.initialize();};
          dashboardScript.onerror=()=>myshiftCloudStatus("A céges vezérlőpult modulja nem tölthető be.",true);
          document.body.appendChild(dashboardScript);
        };
        script.onerror=()=>myshiftCloudStatus("A céges funkciómodul betöltése nem sikerült.",true);
        document.body.appendChild(script);
      }catch(error){myshiftCloudStatus(error?.message||"A céges alkalmazás indítása nem sikerült.",true);}
    }
    setupMobileGroupNavigation();
    window.addEventListener("DOMContentLoaded",myshiftCompanyStart);
