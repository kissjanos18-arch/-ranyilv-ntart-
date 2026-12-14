    (() => {
      "use strict";
      const root=document.documentElement;
      const appKinds=["myshift-app-sajat","myshift-app-ceges","myshift-app-kozponti"].filter(kind=>root.classList.contains(kind));
      if(appKinds.length!==1||appKinds[0]!=="myshift-app-kozponti"||!window.MYSHIFT_RUNTIME){
        console.error("A KÖZPONTI alkalmazásazonosítás nem megfelelő; az alkalmazásindítás biztonsági okból leállt.");
        return;
      }
      window.MYSHIFT_APP_KIND = "central";
      const $ = id => window.MYSHIFT_DOM.getElementById(id);
      const queryAll = selector => window.MYSHIFT_DOM.querySelectorAll(selector);
      let activeUserId = "";
      let lastSessionRevision = -1;
      let checkGeneration = 0;
      let adminDataGeneration = 0;
      let dashboardRequestGeneration = 0;
      let companyRequestGeneration = 0;
      const numberFormat = new Intl.NumberFormat("hu-HU");
      const escapeHtml = window.MYSHIFT_DOM.escapeHtml;
      function setPane(name) {
        queryAll("[data-central-tab]").forEach(button => button.classList.toggle("is-active", button.dataset.centralTab === name));
        queryAll("[data-central-pane]").forEach(panel => panel.hidden = panel.dataset.centralPane !== name);
        if (name === "companies") loadCompanies();
        if (name === "users") loadUsers();
        if (name === "invitations") loadInvitations();
      }
      function isCurrentAdminContext(generation, userId, revision) {
        return generation === adminDataGeneration &&
          !!userId && userId === activeUserId &&
          isCurrentAuthRevision(revision, userId);
      }
      async function loadDashboard() {
        const generation = adminDataGeneration, requestGeneration = ++dashboardRequestGeneration, userId = activeUserId, authRevision = window.MYSHIFT_RUNTIME.revision;
        const isCurrent = () => requestGeneration === dashboardRequestGeneration && isCurrentAdminContext(generation, userId, authRevision);
        const node = $("central-dashboard-status");
        $("central-refresh").disabled = true;
        if (node) node.textContent = "Statisztikák lekérése…";
        try {
          const {data,error} = await window.MYSHIFT_RUNTIME.getClient().rpc("myshift_platform_dashboard_stats");
          if (!isCurrent()) return;
          if (error) throw error;
          const stats = window.MYSHIFT_CENTRAL_ACCESS.normalizeDashboardStats(data);
          const fields = window.MYSHIFT_CENTRAL_ACCESS.getDashboardStatDefinitions();
          fields.forEach(({id,key}) => { $(id).textContent = numberFormat.format(stats[key]); });
          if (node) node.textContent = "A statisztikák sikeresen frissültek.";
        } catch (error) {
          if (isCurrent() && node) node.textContent = "A statisztikák nem tölthetők be: " + (error?.message || "Ismeretlen hiba");
        } finally { if (isCurrent()) $("central-refresh").disabled = false; }
      }
      async function loadCompanies() {
        const generation = adminDataGeneration, requestGeneration = ++companyRequestGeneration, userId = activeUserId, authRevision = window.MYSHIFT_RUNTIME.revision;
        const isCurrent = () => requestGeneration === companyRequestGeneration && isCurrentAdminContext(generation, userId, authRevision);
        const list = $("central-company-list"), statusNode = $("central-company-status");
        if (statusNode) statusNode.textContent = "Vállalkozások lekérése…";
        try {
          const {data,error} = await window.MYSHIFT_RUNTIME.getClient().rpc("myshift_platform_organizations_overview");
          if (!isCurrent()) return;
          if (error) throw error;
          if (!Array.isArray(data?.organizations)) throw new Error("Érvénytelen céges adatválasz.");
          const organizations = window.MYSHIFT_CENTRAL_ACCESS.normalizeOrganizationOverview(data.organizations);
          $("central-company-count").textContent = numberFormat.format(organizations.length) + " vállalkozás";
          list.innerHTML = organizations.length ? organizations.map(org => { const overview = window.MYSHIFT_CENTRAL_ACCESS.getOrganizationOverviewMeta(org); return `
            <article class="central-company" data-active-memberships="${overview.activeMemberships}" data-pending-invitations="${overview.pendingInvitations}">
              <div class="central-company-head"><div><h3>${escapeHtml(org.name || "Névtelen vállalkozás")}</h3><span>Szervezeti azonosító: ${escapeHtml(org.id || "–")}</span></div><span class="central-company-state ${overview.hasActiveMemberships?"is-active":"is-inactive"}">${overview.hasActiveMemberships?"Aktív tagság":"Nincs aktív tagság"}</span></div>
              <div class="central-company-metrics">
                <span>Összes tagság <strong>${numberFormat.format(overview.totalMemberships)}</strong></span>
                <span>Aktív <strong>${numberFormat.format(overview.activeMemberships)}</strong></span>
                <span>Meghívás <strong>${numberFormat.format(overview.pendingInvitations)}</strong></span>
              </div>
              <details class="central-company-details">
                <summary>Összesítő részletei</summary>
                <div class="central-company-detail-grid">
                  <span>Összes tagsági rekord<strong>${numberFormat.format(overview.totalMemberships)}</strong></span>
                  <span>Aktív tagság<strong>${numberFormat.format(overview.activeMemberships)}</strong></span>
                  <span>Függő meghívás<strong>${numberFormat.format(overview.pendingInvitations)}</strong></span>
                </div>
                <p class="central-muted">Ez az adatlap a központi összesítő RPC által visszaadott adatokat mutatja. Egyéni tagsági adatok és szerepkörök a felhasználói listában tekinthetők át.</p>
              </details>
            </article>`; }).join("") : '<p class="central-muted">Még nincs regisztrált vállalkozás.</p>';
          filterCentralCards("central-company-search","central-company-list",".central-company");
          if (statusNode) statusNode.textContent = "A vállalkozási lista frissült.";
        } catch (error) {
          if (isCurrent() && statusNode) statusNode.textContent = "A vállalkozások nem tölthetők be: " + (error?.message || "Ismeretlen hiba");
        }
      }
      let userListGeneration = 0;
      const dateLabel = value => { if (!value) return "–"; const d = new Date(value); return Number.isNaN(d.getTime()) ? "–" : d.toLocaleDateString("hu-HU"); };
      const accountMeta = (key,fallback) => window.MYSHIFT_CENTRAL_ACCESS.getAccountStatusMeta(key,fallback);
      const invitationMeta = value => window.MYSHIFT_CENTRAL_ACCESS.getInvitationStatusMeta(value);
      async function loadUsers() {
        const generation = ++userListGeneration;
        const sessionGeneration = adminDataGeneration, userId = activeUserId, authRevision = window.MYSHIFT_RUNTIME.revision;
        const list = $("central-user-list"), statusNode = $("central-user-status");
        $("central-user-refresh").disabled = true;
        if (statusNode) statusNode.textContent = "Felhasználói adatok lekérése…";
        try {
          const {data,error} = await window.MYSHIFT_RUNTIME.getClient().rpc("myshift_platform_users_overview");
          if (generation !== userListGeneration || !isCurrentAdminContext(sessionGeneration, userId, authRevision)) return;
          if (error) throw error;
          const users = window.MYSHIFT_CENTRAL_ACCESS.normalizePlatformUserOverview(data);
          if (!Array.isArray(data?.users)) throw new Error("Érvénytelen felhasználói adatválasz.");
          $("central-user-count").textContent = numberFormat.format(users.length) + " felhasználó";
          list.innerHTML = users.length ? users.map(user => {
            const account = accountMeta(user.account_status_key,user.account_status);
            const memberships = Array.isArray(user.memberships) ? user.memberships : [];
            const roleValues = window.MYSHIFT_CENTRAL_ACCESS.getPlatformUserMembershipRoles(memberships);
            const invitations = Array.isArray(user.invitations) ? user.invitations : [];
            const membershipHtml = memberships.length ? memberships.map(m => {
              const isActive = String(m.status||"").toLowerCase() === "aktív";
              return '<div class="central-user-subrow"><span>'+escapeHtml(m.organization||"Ismeretlen cég")+'</span><span class="central-user-tag">'+escapeHtml(m.role||"Ismeretlen szerepkör")+'</span><span class="central-user-tag '+(isActive?"is-active":"")+'">'+escapeHtml(m.status||"Ismeretlen státusz")+'</span></div>';
            }).join("") : '<p class="central-muted">Nincs céges tagság</p>';
            const invitationHtml = invitations.length ? '<div class="central-user-invites"><span class="central-user-section-label">Meghívások</span>'+invitations.map(inv => {
              const meta = invitationMeta(inv.status);
              return '<div class="central-user-subrow"><span>'+escapeHtml(inv.organization||"Ismeretlen cég")+'</span><span>'+escapeHtml(inv.email||"E-mail nincs megadva")+'</span><span class="central-user-tag is-'+meta.kind+'">'+meta.label+'</span><span class="central-muted">Lejár: '+escapeHtml(dateLabel(inv.expires_at))+'</span></div>';
            }).join("")+'</div>' : "";
            const accountAction = window.MYSHIFT_CENTRAL_ACCESS.getPlatformUserAccountAction(user);
            const action = accountAction
              ? '<div class="central-user-actions"><button type="button" class="central-secondary central-account-action" data-public-id="'+escapeHtml(user.public_id||"")+'" data-action="'+accountAction+'">'+(accountAction==="restore"?"Fiók visszaállítása":"Fiók felfüggesztése")+'</button><span class="central-muted" role="status"></span></div>'
              : (user.is_platform_admin ? '<span class="central-user-protected">Platform-főadmin fiók – védett</span>' : "");
            return '<article class="central-user-card" data-account-status="'+escapeHtml(user.account_status_key||"unknown")+'" data-membership-roles="'+escapeHtml(JSON.stringify(roleValues))+'"><div class="central-user-head"><div><span class="central-user-id">'+escapeHtml(user.public_id||"MY-???")+'</span><h3>'+escapeHtml(user.name||"Név nincs megadva")+'</h3><p>'+escapeHtml(user.email||"E-mail nincs megadva")+'</p></div><span class="central-user-status is-'+account.kind+'" title="'+escapeHtml(account.detail)+'">'+escapeHtml(account.label)+'</span></div><p class="central-muted">Regisztráció: '+escapeHtml(dateLabel(user.registered_at))+'</p><div class="central-user-memberships">'+membershipHtml+'</div>'+invitationHtml+action+'</article>';
          }).join("") : '<p class="central-muted">Még nincs regisztrált felhasználó.</p>';
          updateRoleFilter(users);
          filterCentralCards("central-user-search","central-user-list",".central-user-card");
          if (statusNode) statusNode.textContent = "A felhasználói fiók- és tagsági állapotok frissültek.";
        } catch (error) {
          if (generation === userListGeneration && isCurrentAdminContext(sessionGeneration, userId, authRevision) && statusNode) statusNode.textContent = "Nem sikerült betölteni: " + (error?.message||"Ismeretlen hiba");
        } finally {
          if (generation === userListGeneration && isCurrentAdminContext(sessionGeneration, userId, authRevision)) $("central-user-refresh").disabled = false;
        }
      }
      let invitationListGeneration = 0;
      function filterInvitationCards() {
        const query = $("central-invitation-search").value.trim().toLocaleLowerCase("hu-HU");
        const filter = $("central-invitation-filter").value;
        const list = $("central-invitation-list");
        const cards = [...list.querySelectorAll(".central-invitation-card")];
        let visible = 0;
        cards.forEach(card => {
          const matchesText = !query || card.textContent.toLocaleLowerCase("hu-HU").includes(query);
          const matchesStatus = !filter || card.dataset.invitationStatus === filter;
          card.hidden = !(matchesText && matchesStatus);
          if (!card.hidden) visible++;
        });
        $("central-invitation-count").textContent = visible === cards.length
          ? numberFormat.format(cards.length) + " meghívás"
          : numberFormat.format(visible) + " / " + numberFormat.format(cards.length) + " meghívás";
        let empty = list.querySelector(".central-filter-empty");
        if (cards.length && !visible) {
          if (!empty) {
            empty = document.createElement("p");
            empty.className = "central-muted central-filter-empty";
            empty.textContent = "Nincs a keresési feltételeknek megfelelő meghívás.";
            list.appendChild(empty);
          }
        } else if (empty) empty.remove();
      }
      async function loadInvitations() {
        const generation = ++invitationListGeneration;
        const sessionGeneration = adminDataGeneration, userId = activeUserId, authRevision = window.MYSHIFT_RUNTIME.revision;
        const list = $("central-invitation-list"), statusNode = $("central-invitation-status");
        $("central-invitation-refresh").disabled = true;
        if (statusNode) statusNode.textContent = "Meghívások lekérése…";
        try {
          const {data,error} = await window.MYSHIFT_RUNTIME.getClient().rpc("myshift_platform_users_overview");
          if (generation !== invitationListGeneration || !isCurrentAdminContext(sessionGeneration, userId, authRevision)) return;
          if (error) throw error;
          if (!Array.isArray(data?.users)) throw new Error("Érvénytelen felhasználói adatválasz.");
          const users = window.MYSHIFT_CENTRAL_ACCESS.normalizePlatformUserOverview(data);
          const invitations = window.MYSHIFT_CENTRAL_ACCESS.normalizePlatformInvitationOverview(users);
          list.innerHTML = invitations.length ? invitations.map(inv => {
            const rawStatus = String(inv.status || "").toLowerCase();
            const meta = invitationMeta(rawStatus);
            const stateKey = window.MYSHIFT_CENTRAL_ACCESS.getInvitationStatusKey(rawStatus);
            return '<article class="central-invitation-card" data-invitation-status="'+stateKey+'"><div class="central-invitation-head"><div><h3>'+escapeHtml(inv.organization || "Ismeretlen vállalkozás")+'</h3><p>'+escapeHtml(inv.email || "E-mail nincs megadva")+'</p></div><span class="central-user-tag is-'+meta.kind+'">'+escapeHtml(meta.label)+'</span></div><div class="central-invitation-meta"><span>Kapcsolódó fiók <strong>'+escapeHtml(inv.invitedUser)+'</strong></span><span>Lejárat <strong>'+escapeHtml(dateLabel(inv.expires_at))+'</strong></span></div></article>';
          }).join("") : '<p class="central-muted">Jelenleg nincs megjeleníthető meghívás.</p>';
          filterInvitationCards();
          if (statusNode) statusNode.textContent = invitations.length + " meghívás betöltve.";
        } catch (error) {
          if (generation === invitationListGeneration && isCurrentAdminContext(sessionGeneration, userId, authRevision) && statusNode) statusNode.textContent = "A meghívások nem tölthetők be: " + (error?.message || "Ismeretlen hiba");
        } finally {
          if (generation === invitationListGeneration && isCurrentAdminContext(sessionGeneration, userId, authRevision)) $("central-invitation-refresh").disabled = false;
        }
      }
      async function changeUserAccount(button) {
        const publicId = button.dataset.publicId || "", action = button.dataset.action || "";
        const userId = activeUserId, authRevision = window.MYSHIFT_RUNTIME.revision, generation = adminDataGeneration;
        const card = button.closest(".central-user-card"), statusNode = card?.querySelector('[role="status"]');
        if (!publicId || !["suspend","restore"].includes(action)) return;
        const suspend = action === "suspend";
        const prompt = suspend
          ? "Biztosan felfüggeszted ezt a MYSHIFT-fiókot? A hozzáférés minden eszközön letiltásra kerül."
          : "Visszaállítod ezt a MYSHIFT-fiókot? A felhasználó újra bejelentkezhet.";
        if (!window.confirm(prompt)) return;
        button.disabled = true;
        if (statusNode) statusNode.textContent = suspend ? "Felfüggesztés…" : "Visszaállítás…";
        try {
          const {data,error} = await window.MYSHIFT_RUNTIME.getClient().functions.invoke("manage-platform-user-account",{body:{public_id:publicId,action}});
          if (!isCurrentAdminContext(generation, userId, authRevision)) return;
          if (error) throw error;
          if (!data?.success) throw new Error(data?.error||"A szerver nem erősítette meg a műveletet.");
          if (!isCurrentAdminContext(generation, userId, authRevision)) return;
          if (statusNode) statusNode.textContent = suspend ? "A fiók felfüggesztve." : "A fiók visszaállítva."
          await loadUsers();
        } catch (error) {
          if (!isCurrentAdminContext(generation, userId, authRevision)) return;
          if (statusNode) statusNode.textContent = "Nem sikerült: " + (error?.message||"Ismeretlen hiba");
          button.disabled = false;
        }
      }
      function updateRoleFilter(users) {
        const select = $("central-user-role-filter");
        if (!select) return;
        const previous = select.value;
        const roles = window.MYSHIFT_CENTRAL_ACCESS.getPlatformUserRoleOptions(users);
        select.innerHTML = '<option value="">Minden céges szerepkör</option>' +
          roles.map(role => '<option value="'+escapeHtml(role)+'">'+escapeHtml(role)+'</option>').join("");
        select.value = roles.includes(previous) ? previous : "";
      }
      function filterCentralCards(inputId, listId, cardSelector) {
        const input = $(inputId), list = $(listId);
        if (!input || !list) return;
        const query = input.value.trim().toLocaleLowerCase("hu-HU");
        const statusFilter = inputId === "central-user-search" ? $("central-user-status-filter")?.value || "" : "";
        const roleFilter = inputId === "central-user-search" ? $("central-user-role-filter")?.value || "" : "";
        const companyFilter = inputId === "central-company-search" ? $("central-company-filter")?.value || "" : "";
        const cards = [...list.querySelectorAll(cardSelector)];
        let visibleCount = 0;
        cards.forEach(card => {
          const matchesText = query === "" || card.textContent.toLocaleLowerCase("hu-HU").includes(query);
          const matchesStatus = !statusFilter || card.dataset.accountStatus === statusFilter;
          let cardRoles = [];
          try { cardRoles = JSON.parse(card.dataset.membershipRoles || "[]"); } catch (_) {}
          const matchesRole = !roleFilter || cardRoles.includes(roleFilter);
          const activeMembers = Number(card.dataset.activeMemberships || 0);
          const pendingInvites = Number(card.dataset.pendingInvitations || 0);
          const matchesCompany = !companyFilter ||
            (companyFilter === "active" && activeMembers > 0) ||
            (companyFilter === "inactive" && activeMembers === 0) ||
            (companyFilter === "invites" && pendingInvites > 0);
          card.hidden = !(matchesText && matchesStatus && matchesRole && matchesCompany);
          if (!card.hidden) visibleCount++;
        });
        const countNode = $(inputId === "central-user-search" ? "central-user-count" : "central-company-count");
        if (countNode) {
          const total = cards.length;
          const noun = inputId === "central-user-search" ? "felhasználó" : "vállalkozás";
          countNode.textContent = visibleCount === total
            ? numberFormat.format(total) + " " + noun
            : numberFormat.format(visibleCount) + " / " + numberFormat.format(total) + " " + noun;
        }
        let empty = list.querySelector(".central-filter-empty");
        if (visibleCount === 0 && cards.length > 0) {
          if (!empty) {
            empty = document.createElement("p");
            empty.className = "central-muted central-filter-empty";
            empty.textContent = "Nincs a keresési feltételeknek megfelelő találat.";
            list.appendChild(empty);
          }
        } else if (empty) empty.remove();
      }
      function status(message, error = false) {
        const node = $("central-status");
        node.textContent = message;
        node.style.color = error ? "#ff8b99" : "";
      }
      let loginInFlight = false;
      function syncLoginButton() {
        const button = $("central-login-button");
        const form = $("central-login-form");
        if (!button || !form) return;
        // A háttérben futó session/jogosultság-ellenőrzés nem tilthatja le
        // a kézi belépést. Csak hiányos űrlap vagy folyamatban lévő belépés tilt.
        button.disabled = loginInFlight || !form.checkValidity();
      }
      function showSignedOut(message, error = false) {
        checkGeneration++;
        adminDataGeneration++;
        userListGeneration++;
        invitationListGeneration++;
        $("central-invitation-list").innerHTML = '<p class="central-muted">A meghívások betöltésre várnak.</p>';
        $("central-invitation-count").textContent = "–";
        $("central-company-list").innerHTML = '<p class="central-muted">A lista betöltésre vár.</p>';
        $("central-user-list").innerHTML = '<p class="central-muted">A felhasználói lista betöltésre vár.</p>';
        $("central-company-count").textContent = "–";
        $("central-user-count").textContent = "–";
        ["central-stat-users","central-stat-orgs","central-stat-members","central-stat-invites","central-stat-admins","central-stat-audit"].forEach(id => $(id).textContent = "–");
        activeUserId = "";
        $("central-admin-panel").hidden = true;
        $("central-auth-panel").hidden = false;
        syncLoginButton();
        // Elavult kérések finally ágai már nem állíthatják vissza ezeket a
        // vezérlőket az új Auth-revízióban, ezért a lezárás állítsa alaphelyzetbe.
        ["central-refresh","central-user-refresh","central-invitation-refresh","central-signout-button"].forEach(id => {
          const button = $(id);
          if (button) button.disabled = false;
        });
        if (message) status(message, error);
      }
      function isCurrentAuthRevision(revision, userId) {
        return !!userId && window.MYSHIFT_RUNTIME.isCurrentRevision(revision,lastSessionRevision) &&
          window.MYSHIFT_RUNTIME.user?.id === userId;
      }
      async function applySession(state) {
        const revision = Number(state?.revision);
        if (!window.MYSHIFT_RUNTIME.isCurrentRevision(revision,lastSessionRevision)) return;
        lastSessionRevision = revision;
        const user = state.user;
        if (!user) {
          // A közös session hiánya esetén csak a központi felület állapotát
          // takarítjuk; a runtime sessionjéhez nem nyúlunk.
          showSignedOut("Nincs bejelentkezve.");
          return;
        }
        const refreshEvents = new Set(["SIGNED_IN","TOKEN_REFRESHED","USER_UPDATED"]);
        if (activeUserId === user.id && !refreshEvents.has(state.event)) return;
        // Meglévő, már jóváhagyott admin munkamenetnél a tokenfrissítés
        // háttér-ellenőrzés: egy átmeneti hálózati hiba ne mutasson hamis kijelentkezést.
        const preserveAdminPanel = activeUserId === user.id &&
          (state.event === "TOKEN_REFRESHED" || state.event === "USER_UPDATED") &&
          !$("central-admin-panel").hidden;
        const activeTab = [...queryAll("[data-central-tab]")].find(button => button.classList.contains("is-active"))?.dataset.centralTab || "overview";
        adminDataGeneration++;
        userListGeneration++;
        activeUserId = user.id;
        const generation = ++checkGeneration;
        if (!preserveAdminPanel) {
          $("central-admin-panel").hidden = true;
          $("central-auth-panel").hidden = false;
          status("Platform-főadmin jogosultság ellenőrzése…");
        } else {
          const notice = $("central-global-status");
          if (notice) notice.textContent = "A központi munkamenet ellenőrzése…";
        }
        try {
          let checkTimeout;
          let result;
          try {
            result = await Promise.race([
              state.client.rpc("myshift_is_platform_admin"),
              new Promise((_, reject) => {
                checkTimeout = setTimeout(() => reject(new Error("A platform-főadmin ellenőrzése 12 másodperc után időtúllépéssel leállt.")), 12000);
              })
            ]);
          } finally {
            clearTimeout(checkTimeout);
          }
          const { data, error } = result;
          if (generation !== checkGeneration || activeUserId !== user.id || !isCurrentAuthRevision(revision, user.id)) return;
          if (error) throw error;
          if (!window.MYSHIFT_CENTRAL_ACCESS.isAcceptedPlatformAdminResult(data)) {
            // A közös Auth-sessiont a SAJÁT és CÉGES PWA is használja.
            // A központi jogosultság hiánya csak ezt az alkalmazást zárja le;
            // nem jelenthet globális kijelentkeztetést a többi MYSHIFT-ből.
            showSignedOut("Ehhez a fiókhoz nincs központi platform-főadmin jogosultság. A központi felület zárolva maradt; a közös MYSHIFT-munkamenet nem szakadt meg.");
            return;
          }
          $("central-user-email").textContent = user.email || "Bejelentkezett főadmin";
          $("central-auth-panel").hidden = true;
          $("central-admin-panel").hidden = false;
          if (preserveAdminPanel) {
            const notice = $("central-global-status");
            if (notice) notice.textContent = "A munkamenet és a platform-főadmin jogosultság rendben.";
            setPane(activeTab);
          } else {
            setPane("overview");
            loadDashboard();
          }
        } catch (error) {
          if (generation !== checkGeneration || activeUserId !== user.id || !isCurrentAuthRevision(revision, user.id)) return;
          const timedOut = /időtúllépés|timeout/i.test(String(error?.message || ""));
          if (preserveAdminPanel && window.MYSHIFT_RUNTIME.user?.id === user.id) {
            // A korábban igazolt admin felület maradjon nyitva, ha csak az
            // időszakos újraellenőrzés hálózati hibája történt. Minden RPC
            // továbbra is szerveroldali jogosultság-ellenőrzést végez.
            $("central-auth-panel").hidden = true;
            $("central-admin-panel").hidden = false;
            const notice = $("central-global-status");
            if (notice) notice.textContent = timedOut
              ? "A munkamenet megmaradt. A jogosultság háttérellenőrzése időtúllépés miatt most nem sikerült; a központi felület újrapróbálja a következő ellenőrzéskor."
              : "A munkamenet megmaradt. A jogosultság háttérellenőrzése átmenetileg nem sikerült; a központi felület újrapróbálja a következő ellenőrzéskor.";
          } else {
            showSignedOut(
              timedOut
                ? "A főadmin-jogosultság ellenőrzése túl sokáig tartott. A központi felület biztonságosan zárolva maradt. Próbáld újra a Belépés gombbal."
                : "A jogosultság nem ellenőrizhető. A központi felület zárolva maradt. Próbáld újra a Belépés gombbal.",
              true
            );
          }
          console.error("MYSHIFT központi jogosultságellenőrzés:", error);
        }
      }
      queryAll("[data-central-tab]").forEach(button => button.addEventListener("click", () => setPane(button.dataset.centralTab)));
      $("central-refresh").addEventListener("click", loadDashboard);
      $("central-user-refresh").addEventListener("click", loadUsers);
      $("central-invitation-refresh").addEventListener("click", loadInvitations);
      $("central-invitation-search").addEventListener("input", filterInvitationCards);
      $("central-invitation-filter").addEventListener("change", filterInvitationCards);
      $("central-company-search").addEventListener("input", () => filterCentralCards("central-company-search","central-company-list",".central-company"));
      $("central-company-filter").addEventListener("change", () => filterCentralCards("central-company-search","central-company-list",".central-company"));
      $("central-user-search").addEventListener("input", () => filterCentralCards("central-user-search","central-user-list",".central-user-card"));
      $("central-user-status-filter").addEventListener("change", () => filterCentralCards("central-user-search","central-user-list",".central-user-card"));
      $("central-user-role-filter").addEventListener("change", () => filterCentralCards("central-user-search","central-user-list",".central-user-card"));
      $("central-user-list").addEventListener("click", event => {
        const button = event.target.closest(".central-account-action");
        if (button) changeUserAccount(button);
      });
      $("central-email").addEventListener("input", syncLoginButton);
      $("central-password").addEventListener("input", syncLoginButton);
      $("central-login-form").addEventListener("input", syncLoginButton);
      $("central-login-form").addEventListener("submit", async event => {
        event.preventDefault();
        const email = $("central-email").value.trim();
        const password = $("central-password").value;
        if (!email || !password || loginInFlight) return;
        const authRevision = window.MYSHIFT_RUNTIME.revision;
        loginInFlight = true;
        syncLoginButton();
        status("Bejelentkezés…");
        try {
          await window.MYSHIFT_RUNTIME.signIn(email, password);
        } catch (error) {
          if (window.MYSHIFT_RUNTIME.revision === authRevision) {
            status(error?.message || "A bejelentkezés nem sikerült.", true);
          }
        } finally {
          loginInFlight = false;
          syncLoginButton();
        }
      });
      $("central-signout-button").addEventListener("click", async () => {
        const userId = activeUserId, authRevision = window.MYSHIFT_RUNTIME.revision;
        $("central-signout-button").disabled = true;
        try {
          await window.MYSHIFT_RUNTIME.signOut();
          // A közös runtime elutasíthat egy elavult kijelentkezési választ,
          // ha közben másik fiók jelentkezett be. Ilyenkor a központi UI-t
          // sem szabad az új munkamenettől függetlenül lezárni.
          if (!window.MYSHIFT_RUNTIME.user && window.MYSHIFT_RUNTIME.revision > authRevision) {
            showSignedOut("Sikeres kijelentkezés.");
          }
        } catch (error) {
          if (window.MYSHIFT_RUNTIME.revision === authRevision &&
              window.MYSHIFT_RUNTIME.user?.id === userId) {
            status(error?.message || "A kijelentkezés nem sikerült.", true);
          }
        } finally {
          if (window.MYSHIFT_RUNTIME.revision === authRevision &&
              window.MYSHIFT_RUNTIME.user?.id === userId) {
            $("central-signout-button").disabled = false;
          }
        }
      });
      let initializationRetryInFlight = false;
      async function retryCentralInitialization() {
        if (initializationRetryInFlight || window.MYSHIFT_RUNTIME.ready) return;
        initializationRetryInFlight = true;
        try {
          await window.MYSHIFT_RUNTIME.initialize();
        } catch (error) {
          // A getSession átmeneti hálózati hibája nem bizonyít kijelentkezést.
          // A sessiont nem töröljük, és a következő online/újranyitási eseménynél
          // újra megpróbáljuk a biztonságos session-ellenőrzést.
          if (!window.MYSHIFT_RUNTIME.ready) {
            status("A munkamenet ellenőrzése átmenetileg nem sikerült. Ellenőrizd a kapcsolatot; a központi felület zárolva marad, és újrapróbálkozik.", true);
          }
          console.error("MYSHIFT központi munkamenet-ellenőrzés:", error);
        } finally {
          initializationRetryInFlight = false;
        }
      }
      syncLoginButton();
      window.MYSHIFT_RUNTIME.subscribe(applySession);
      window.addEventListener("online", retryCentralInitialization);
      window.addEventListener("pageshow", retryCentralInitialization);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") retryCentralInitialization();
      });
      window.MYSHIFT_RUNTIME.initialize().catch(error => {
        // Ne mutassunk hamis kijelentkezést egy átmeneti getSession hibára.
        // Ha az Auth esemény közben már helyreállította a sessiont, a listener
        // intézi a jogosultságellenőrzést; egyébként az online/pageshow
        // események újrapróbálják az inicializálást.
        if (!window.MYSHIFT_RUNTIME.ready) {
          status("A biztonságos kapcsolat átmenetileg nem érhető el. A központi felület zárolva marad; kapcsolat-helyreálláskor újrapróbálkozik.", true);
        }
        console.error("MYSHIFT központi indítás:", error);
      });
    })();
