    window.MYSHIFT_APP_KIND="company";
    let myshiftSupabase=null,myshiftCloudUser=null,myshiftIsPlatformAdmin=false;
    let myshiftCompanyLastAuthRevision=-1;
    const myshiftCurrentWorkspace=()=> "company";
    function myshiftCloudStatus(message,isError=false){const el=document.getElementById("companyCloudStatus");if(el){el.textContent=message;el.style.color=isError?"#ff8b99":"";}}
    function syncMobileActiveGroup(page){document.querySelectorAll(".company-shell-nav button[data-page]").forEach(button=>{const active=button.dataset.page===page;button.classList.toggle("active",active);button.setAttribute("aria-current",active?"page":"false");});}
    function showPage(page){if(typeof myshiftCompanyShowPage==="function")myshiftCompanyShowPage(page);}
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
      if(!state.user){auth?.classList.remove("hidden");if(app)app.hidden=true;if(setup)setup.hidden=true;if(out)out.hidden=true;if(email)email.textContent="Nincs bejelentkezve";return;}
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
        const mount=document.getElementById("companyWorkspaceMount"),response=await fetch("./company-workspace.html",{cache:"no-cache"});
        if(!response.ok)throw new Error("A céges felület nem tölthető be ("+response.status+").");
        let fragment=await response.text();
        fragment=fragment.replace(/<select id="companyOrganizationSelect"[^>]*><\/select>/,'');
        mount.innerHTML=fragment;
        const script=document.createElement("script");script.src="./company.js";script.async=false;
        script.onload=async()=>{
          window.MYSHIFT_RUNTIME.subscribe(myshiftCompanyApplySession);
          await window.MYSHIFT_RUNTIME.initialize();
        };
        script.onerror=()=>myshiftCloudStatus("A céges funkciómodul betöltése nem sikerült.",true);
        document.body.appendChild(script);
      }catch(error){myshiftCloudStatus(error?.message||"A céges alkalmazás indítása nem sikerült.",true);}
    }
    window.addEventListener("DOMContentLoaded",myshiftCompanyStart);
