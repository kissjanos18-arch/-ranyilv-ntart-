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
      let garageRequestGeneration = 0;
      let garageSnapshot = {vehicles:[],requests:[],access:[],audit:[]};
      const numberFormat = new Intl.NumberFormat("hu-HU");
      const escapeHtml = window.MYSHIFT_DOM.escapeHtml;
      function setPane(name) {
        queryAll("[data-central-tab]").forEach(button => button.classList.toggle("is-active", button.dataset.centralTab === name));
        queryAll("[data-central-pane]").forEach(panel => panel.hidden = panel.dataset.centralPane !== name);
        if (name === "companies") loadCompanies();
        if (name === "users") loadUsers();
        if (name === "invitations") loadInvitations();
        if (name === "garage") loadSharedVehicleGarage();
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
      async function createSajatQrCompany() {
        const input = $("central-company-new-name"), button = $("central-company-create");
        const statusNode = $("central-company-create-status");
        const name = String(input?.value || "").trim();
        const generation = adminDataGeneration, userId = activeUserId, authRevision = window.MYSHIFT_RUNTIME.revision;
        if (!name || name.length < 2 || name.length > 120 || !isCurrentAdminContext(generation, userId, authRevision)) {
          if (statusNode) statusNode.textContent = "Adj meg legalább 2, legfeljebb 120 karakteres cégnevet.";
          return;
        }
        button.disabled = true;
        if (statusNode) statusNode.textContent = "Cég létrehozása…";
        try {
          const {data,error} = await window.MYSHIFT_RUNTIME.getClient().rpc("myshift_platform_create_sajat_qr_company", {p_name:name});
          if (!isCurrentAdminContext(generation, userId, authRevision)) return;
          if (error) throw error;
          if (typeof data !== "string" || !data) throw new Error("A szerver nem adott vissza érvényes cégazonosítót.");
          input.value = "";
          await loadCompanies();
          await loadUsers();
          if (statusNode) statusNode.textContent = "A cég létrejött. SAJÁT QR-cégbesoroláshoz már hozzárendelhető; CÉGES-fiókhozzáférést nem adtunk.";
        } catch (error) {
          if (isCurrentAdminContext(generation, userId, authRevision) && statusNode) statusNode.textContent = "A cég létrehozása nem sikerült: " + (error?.message || "Ismeretlen hiba");
        } finally {
          if (isCurrentAdminContext(generation, userId, authRevision)) button.disabled = false;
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
          const {data: companyOverview,error: companyOverviewError} = await window.MYSHIFT_RUNTIME.getClient().rpc("myshift_platform_sajat_company_overview");
          const companyAssignments = new Map((companyOverviewError ? [] : (companyOverview?.assignments || [])).map(item => [item.public_id, item]));
          const companyOptions = Array.isArray(companyOverview?.companies) ? companyOverview.companies : [];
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
            const assignment = companyAssignments.get(user.public_id);
            const assignmentOptions = '<option value="">Nincs cég hozzárendelve</option>' + companyOptions.map(company =>
              '<option value="'+escapeHtml(company.id)+'"'+(assignment?.organization_id===company.id?' selected':'')+'>'+escapeHtml(company.name)+'</option>'
            ).join("");
            const assignmentHtml = '<div class="central-user-sajat-company" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:12px 0;padding:10px;border:1px solid rgba(255,255,255,.1);border-radius:10px"><span class="central-user-section-label">SAJÁT QR-cégbesorolás</span><select aria-label="SAJÁT felhasználó cégének hozzárendelése" data-sajat-company-select="'+escapeHtml(user.public_id||"")+'" style="min-width:190px;max-width:100%;padding:8px;border-radius:8px" '+(companyOverviewError?'disabled':'')+'>'+assignmentOptions+'</select><button type="button" class="central-secondary central-sajat-company-save" data-public-id="'+escapeHtml(user.public_id||"")+'" data-user-id="'+escapeHtml(assignment?.user_id||"")+'" '+(!assignment?.user_id||companyOverviewError?'disabled':'')+'>Hozzárendelés mentése</button><span class="central-muted">'+(companyOverviewError?'A cégbesorolási adatbázis-frissítés még nincs telepítve.':assignment?.organization_name?'Jelenlegi besorolás: '+escapeHtml(assignment.organization_name):assignment?.user_id?'Nincs külön SAJÁT-cégbesorolás':'Nem SAJÁT-hozzáférésű fiók')+'</span></div>';
            const accountAction = window.MYSHIFT_CENTRAL_ACCESS.getPlatformUserAccountAction(user);
            const action = accountAction
              ? '<div class="central-user-actions"><button type="button" class="central-secondary central-account-action" data-public-id="'+escapeHtml(user.public_id||"")+'" data-action="'+accountAction+'">'+(accountAction==="restore"?"Fiók visszaállítása":"Fiók felfüggesztése")+'</button><span class="central-muted" role="status"></span></div>'
              : (user.is_platform_admin ? '<span class="central-user-protected">Platform-főadmin fiók – védett</span>' : "");
            return '<article class="central-user-card" data-account-status="'+escapeHtml(user.account_status_key||"unknown")+'" data-membership-roles="'+escapeHtml(JSON.stringify(roleValues))+'"><div class="central-user-head"><div><span class="central-user-id">'+escapeHtml(user.public_id||"MY-???")+'</span><h3>'+escapeHtml(user.name||"Név nincs megadva")+'</h3><p>'+escapeHtml(user.email||"E-mail nincs megadva")+'</p></div><span class="central-user-status is-'+account.kind+'" title="'+escapeHtml(account.detail)+'">'+escapeHtml(account.label)+'</span></div><p class="central-muted">Regisztráció: '+escapeHtml(dateLabel(user.registered_at))+'</p><div class="central-user-memberships">'+membershipHtml+'</div>'+invitationHtml+assignmentHtml+action+'</article>';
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
      const garageText = value => escapeHtml(value == null || value === "" ? "–" : String(value));
      const garageDate = value => { const date = value ? new Date(value) : null; return date && !Number.isNaN(date.getTime()) ? date.toLocaleString("hu-HU") : "–"; };
      function renderGarageVehicles() {
        const query = $("central-garage-search").value.trim().toLocaleLowerCase("hu-HU");
        const rows = garageSnapshot.vehicles.filter(v => [v.plate,v.make,v.model,v.display_name,v.note,v.owner_user_id,v.owner_organization_id].some(x => String(x||"").toLocaleLowerCase("hu-HU").includes(query)));
        $("central-garage-vehicle-list").innerHTML = rows.length ? rows.map(v => '<article class="central-garage-card"><div class="central-garage-card-head"><div><h4>'+garageText(v.plate)+' · '+garageText([v.make,v.model].filter(Boolean).join(" "))+'</h4><p>'+garageText(v.display_name||v.note||"Nincs megadott megjegyzés")+'</p></div><span class="central-user-tag '+(v.status==="active"?"is-active":"is-pending")+'">'+garageText(v.status)+'</span></div><div class="central-garage-meta"><span>Aktuális közös km<strong>'+numberFormat.format(Number(v.current_odometer_km||0))+' km</strong></span><span>Tulajdonos<strong>'+(v.owner_organization_id?"Cég: "+garageText(v.owner_organization_id):"Felhasználó: "+garageText(v.owner_user_id))+'</strong></span><span>Azonosító<strong>'+garageText(v.id)+'</strong></span></div></article>').join("") : '<p class="central-muted">Nincs a keresésnek megfelelő közös jármű.</p>';
      }
      async function loadSharedVehicleGarage() {
        const generation = ++garageRequestGeneration, sessionGeneration = adminDataGeneration, userId = activeUserId, authRevision = window.MYSHIFT_RUNTIME.revision;
        const current = () => generation === garageRequestGeneration && isCurrentAdminContext(sessionGeneration,userId,authRevision);
        const statusNode = $("central-garage-status");
        $("central-garage-refresh").disabled = true;
        statusNode.textContent = "Közös járművek, kérelmek, hozzáférések és napló lekérése…";
        try {
          const client = window.MYSHIFT_RUNTIME.getClient();
          const [vehicles,requests,access,audit] = await Promise.all([
            client.from("shared_vehicles").select("id,plate,make,model,display_name,note,owner_user_id,owner_organization_id,current_odometer_km,status,created_at,updated_at").order("updated_at",{ascending:false}).limit(500),
            client.from("shared_vehicle_requests").select("id,vehicle_id,requester_user_id,requester_organization_id,owner_user_id,owner_organization_id,requested_scope,requested_role,status,created_at,decision_note").order("created_at",{ascending:false}).limit(500),
            client.from("shared_vehicle_access").select("id,vehicle_id,user_id,organization_id,access_role,status,granted_by,granted_at,revoked_at").order("granted_at",{ascending:false}).limit(500),
            client.from("shared_vehicle_audit_log").select("id,vehicle_id,request_id,actor_user_id,operation,details,created_at").order("created_at",{ascending:false}).limit(100)
          ]);
          if (!current()) return;
          const failed = [vehicles,requests,access,audit].find(result=>result.error);
          if (failed) throw failed.error;
          garageSnapshot = {
            vehicles:Array.isArray(vehicles.data)?vehicles.data:[],
            requests:Array.isArray(requests.data)?requests.data:[],
            access:Array.isArray(access.data)?access.data:[],
            audit:Array.isArray(audit.data)?audit.data:[]
          };
          $("central-garage-vehicles").textContent=numberFormat.format(garageSnapshot.vehicles.length);
          $("central-garage-pending").textContent=numberFormat.format(garageSnapshot.requests.filter(x=>x.status==="pending").length);
          $("central-garage-access").textContent=numberFormat.format(garageSnapshot.access.filter(x=>x.status==="active").length);
          renderGarageVehicles();
          $("central-garage-request-list").innerHTML = garageSnapshot.requests.length ? garageSnapshot.requests.map(r=>{
            const v=garageSnapshot.vehicles.find(x=>x.id===r.vehicle_id);
            const canReview=r.status==="pending";
            return '<article class="central-garage-card"><div class="central-garage-card-head"><div><h4>'+garageText(v?.plate||r.vehicle_id)+' · '+(r.requested_scope==="organization"?"Céges megosztás":"Személyes hozzáférés")+'</h4><p>Kérelmező: '+(r.requester_organization_id?"Cég "+garageText(r.requester_organization_id):"Felhasználó "+garageText(r.requester_user_id))+' · Kért szerep: '+garageText(r.requested_role)+'</p><p>'+garageText(r.id)+' · '+garageDate(r.created_at)+'</p></div><span class="central-user-tag '+(r.status==="pending"?"is-pending":r.status==="approved"?"is-active":"is-danger")+'">'+garageText(r.status)+'</span></div>'+(canReview?'<div class="central-garage-actions"><button type="button" class="central-secondary" data-garage-action="approve" data-request-id="'+garageText(r.id)+'">Jóváhagyás</button><button type="button" class="central-secondary" data-garage-action="reject" data-request-id="'+garageText(r.id)+'">Elutasítás</button></div>':"")+'</article>';
          }).join("") : '<p class="central-muted">Nincs engedélyezési kérelem.</p>';
          $("central-garage-access-list").innerHTML = garageSnapshot.access.length ? garageSnapshot.access.map(a=>{
            const v=garageSnapshot.vehicles.find(x=>x.id===a.vehicle_id);
            return '<article class="central-garage-card"><div class="central-garage-card-head"><div><h4>'+garageText(v?.plate||a.vehicle_id)+' · '+(a.organization_id?"Céges hozzáférés":"Felhasználói hozzáférés")+'</h4><p>'+(a.organization_id?"Cég "+garageText(a.organization_id):"Felhasználó "+garageText(a.user_id))+' · '+garageText(a.access_role)+' · '+garageDate(a.granted_at)+'</p></div><span class="central-user-tag '+(a.status==="active"?"is-active":"is-danger")+'">'+garageText(a.status)+'</span></div>'+(a.status==="active"?'<div class="central-garage-actions"><button type="button" class="central-secondary" data-garage-action="revoke" data-access-id="'+garageText(a.id)+'">Hozzáférés visszavonása</button></div>':"")+'</article>';
          }).join("") : '<p class="central-muted">Nincs rögzített hozzáférés.</p>';
          $("central-garage-audit-list").innerHTML = garageSnapshot.audit.length ? garageSnapshot.audit.map(e=>'<article class="central-garage-audit"><strong>'+garageText(e.operation)+'</strong><span>'+garageDate(e.created_at)+'</span><p>Jármű: '+garageText(e.vehicle_id)+' · Művelet végzője: '+garageText(e.actor_user_id)+'</p><pre>'+garageText(JSON.stringify(e.details||{}))+'</pre></article>').join("") : '<p class="central-muted">Még nincs naplóbejegyzés.</p>';
          statusNode.textContent="A közös járműkezelő adatai frissültek.";
        } catch(error) {
          if(current()) statusNode.textContent="A GARAGE adatai nem tölthetők be: "+(error?.message||"Ismeretlen hiba")+". Ellenőrizd, hogy a közös jármű migráció telepítve van-e a Supabase-adatbázisba.";
        } finally { if(current()) $("central-garage-refresh").disabled=false; }
      }
      async function handleGarageAction(button) {
        const action=button.dataset.garageAction, requestId=button.dataset.requestId, accessId=button.dataset.accessId;
        if(!["approve","reject","revoke"].includes(action)) return;
        const prompt=action==="approve"?"Jóváhagyod ezt a közös jármű-hozzáférési kérelmet?":action==="reject"?"Elutasítod ezt a hozzáférési kérelmet?":"Visszavonod ezt a közös jármű-hozzáférést?";
        if(!window.confirm(prompt)) return;
        const generation=adminDataGeneration,userId=activeUserId,revision=window.MYSHIFT_RUNTIME.revision;
        button.disabled=true;
        try {
          const client=window.MYSHIFT_RUNTIME.getClient();
          const result=action==="revoke"
            ? await client.rpc("myshift_revoke_shared_vehicle_access",{p_access_id:accessId,p_reason:"Központi platform-főadmin általi visszavonás"})
            : await client.rpc("myshift_review_shared_vehicle_request",{p_request_id:requestId,p_decision:action==="approve"?"approved":"rejected",p_decision_note:"Központi platform-főadmin döntése"});
          if(!isCurrentAdminContext(generation,userId,revision)) return;
          if(result.error) throw result.error;
          if(result.data!==true) throw new Error("A szerver nem erősítette meg a műveletet; lehet, hogy a kérelem már nem függő.");
          $("central-garage-status").textContent="A művelet sikeres. A lista frissítése…";
          await loadSharedVehicleGarage();
        } catch(error) {
          if(isCurrentAdminContext(generation,userId,revision)) {
            $("central-garage-status").textContent="A művelet nem sikerült: "+(error?.message||"Ismeretlen hiba");
            button.disabled=false;
          }
        }
      }
      function showSignedOut(message, error = false) {
        checkGeneration++;
        adminDataGeneration++;
        userListGeneration++;
        invitationListGeneration++;
        garageRequestGeneration++;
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
      $("central-garage-refresh").addEventListener("click", loadSharedVehicleGarage);
      $("central-garage-search").addEventListener("input", renderGarageVehicles);
      $("central-garage-request-list").addEventListener("click",event=>{const button=event.target.closest("[data-garage-action]");if(button)handleGarageAction(button);});
      $("central-garage-access-list").addEventListener("click",event=>{const button=event.target.closest("[data-garage-action]");if(button)handleGarageAction(button);});
      $("central-user-refresh").addEventListener("click", loadUsers);
      $("central-invitation-refresh").addEventListener("click", loadInvitations);
      $("central-invitation-search").addEventListener("input", filterInvitationCards);
      $("central-invitation-filter").addEventListener("change", filterInvitationCards);
      $("central-company-search").addEventListener("input", () => filterCentralCards("central-company-search","central-company-list",".central-company"));
      $("central-company-create-form").addEventListener("submit", event => { event.preventDefault(); createSajatQrCompany(); });
      $("central-company-filter").addEventListener("change", () => filterCentralCards("central-company-search","central-company-list",".central-company"));
      $("central-user-search").addEventListener("input", () => filterCentralCards("central-user-search","central-user-list",".central-user-card"));
      $("central-user-status-filter").addEventListener("change", () => filterCentralCards("central-user-search","central-user-list",".central-user-card"));
      $("central-user-role-filter").addEventListener("change", () => filterCentralCards("central-user-search","central-user-list",".central-user-card"));
      $("central-user-list").addEventListener("click", async event => {
        const companyButton = event.target.closest(".central-sajat-company-save");
        if (companyButton) {
          const publicId = companyButton.dataset.publicId;
          const select = $("central-user-list").querySelector('[data-sajat-company-select="'+CSS.escape(publicId)+'"]');
          if (!companyButton.dataset.userId || !select) return;
          companyButton.disabled = true;
          const statusNode = $("central-user-status");
          try {
            const {error} = await window.MYSHIFT_RUNTIME.getClient().rpc("myshift_platform_set_sajat_user_company", {
              p_user_id: companyButton.dataset.userId,
              p_organization_id: select.value || null
            });
            if (error) throw error;
            if (statusNode) statusNode.textContent = "A SAJÁT-cégbesorolás mentve.";
            await loadUsers();
          } catch (error) {
            if (statusNode) statusNode.textContent = "A SAJÁT-cégbesorolás mentése nem sikerült: " + (error?.message || "Ismeretlen hiba");
            companyButton.disabled = false;
          }
          return;
        }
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
