"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");
const { chromium, webkit } = require("playwright");

const repositoryRoot = path.resolve(__dirname, "..");
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8"
};

let server;
let browser;
let baseUrl;

const supabaseBrowserStub = `
const smokeScenario = window.__MYSHIFT_SUPABASE_SMOKE__ || {};
window.__MYSHIFT_RPC_CALLS__ = [];
window.__MYSHIFT_FUNCTION_CALLS__ = [];
window.__MYSHIFT_AUTH_LISTENERS__ = [];
window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__ = [];
window.__MYSHIFT_RESOLVE_DASHBOARD__ = [];
window.__MYSHIFT_RESOLVE_INVITATION_OVERVIEWS__ = [];
window.__MYSHIFT_RESOLVE_ACCOUNT_ACTIONS__ = [];
window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__ = [];
window.supabase = {
  createClient() {
    const listeners = new Set();
    return {
      auth: {
        onAuthStateChange(callback) {
          listeners.add(callback);
          window.__MYSHIFT_AUTH_LISTENERS__.push(callback);
          return { data: { subscription: { unsubscribe() { listeners.delete(callback); } } } };
        },
        async getSession() { return { data: { session: smokeScenario.session || null }, error: null }; },
        async signInWithPassword() { return { data: { session: null }, error: { message: "Smoke-test only" } }; },
        async signUp() { return { data: { session: null }, error: { message: "Smoke-test only" } }; },
        async resetPasswordForEmail() { return { data: {}, error: null }; },
        async updateUser() { return { data: {}, error: null }; },
        async signOut() { return { error: null }; }
      },
      functions: {
        async invoke(name, options) {
          window.__MYSHIFT_FUNCTION_CALLS__.push({ name, options });
          if (smokeScenario.deferAccountAction) {
            return new Promise(resolve => window.__MYSHIFT_RESOLVE_ACCOUNT_ACTIONS__.push(resolve));
          }
          const defaultResponse = name === "reset-company-workspace" ? { status: "complete" } : { success: true };
          return { data: smokeScenario.functionResponse || defaultResponse, error: smokeScenario.functionError || null };
        }
      },
      from(table) {
        const query = {
          __table: table,
          select() { return query; },
          update(values) { query.__update = values; return query; },
          insert(values) { query.__insert = values; return query; },
          delete() { query.__delete = true; return query; },
          eq(column, value) {
            (query.__filters ||= []).push([column, value]);
            return query;
          },
          neq(column, value) {
            (query.__filters ||= []).push([column, value, "neq"]);
            return query;
          },
          gte(column, value) {
            (query.__filters ||= []).push([column, value, "gte"]);
            return query;
          },
          lte(column, value) {
            (query.__filters ||= []).push([column, value, "lte"]);
            return query;
          },
          is(column, value) {
            (query.__filters ||= []).push([column, value, "is"]);
            return query;
          },
          not(column, operator, value) {
            (query.__filters ||= []).push([column, value, "not", operator]);
            return query;
          },
          in() { return query; },
          order() { return query; },
          limit() { return query; },
          range(from, to) { query.__range = [from, to]; return query; },
          maybeSingle() {
            if (table === "organization_members" && smokeScenario.deferMembershipChecksEnabled) {
              return new Promise(resolve => window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__.push(resolve));
            }
            const rows = table === "organization_members" ? (smokeScenario.companyMemberships || []) : [];
            return Promise.resolve({ data: rows[0] || null, error: null });
          },
          single() {
            if (query.__insert) return Promise.resolve({ data: { ...query.__insert, id: "smoke-insert-" + table }, error: null });
            return query.maybeSingle();
          },
          then(resolve) {
            if (query.__insert) {
              (window.__MYSHIFT_TABLE_INSERTS__ ||= []).push({ table, values: query.__insert });
              return Promise.resolve({ data: [{ ...query.__insert, id: "smoke-insert-" + table }], error: null }).then(resolve);
            }
            if (query.__delete) {
              (window.__MYSHIFT_TABLE_DELETES__ ||= []).push({ table, filters: query.__filters || [] });
              return Promise.resolve({ data: [], error: null }).then(resolve);
            }
            if (query.__update) {
              const call = { table, values: query.__update, filters: query.__filters || [] };
              (window.__MYSHIFT_TABLE_UPDATES__ ||= []).push(call);
              return Promise.resolve({ data: null, error: smokeScenario.projectUpdateError || null }).then(resolve);
            }
            const rows = table === "organization_members"
              ? (smokeScenario.companyMemberships || [])
              : table === "organizations"
                ? (smokeScenario.companyOrganizations || [])
                : table === "organization_projects"
                  ? (smokeScenario.companyProjects || [])
                  : table === "organization_project_members"
                    ? (smokeScenario.companyProjectAssignments || [])
                    : [];
            const rangedRows = query.__range ? rows.slice(query.__range[0], query.__range[1] + 1) : rows;
            return Promise.resolve({ data: rangedRows, error: null }).then(resolve);
          }
        };
        return query;
      },
      async rpc(name) {
        window.__MYSHIFT_RPC_CALLS__.push(name);
        if (name === "myshift_company_work_scope_members") {
          return { data: { members: [] }, error: null };
        }
        if (name === "myshift_is_platform_admin") {
          if (smokeScenario.deferAdminChecks) {
            return new Promise(resolve => window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__.push(resolve));
          }
          const byUser = smokeScenario.platformAdminByUser || {};
          const userId = smokeScenario.currentAuthUserId || "";
          return { data: Object.prototype.hasOwnProperty.call(byUser, userId) ? byUser[userId] === true : smokeScenario.platformAdmin === true, error: null };
        }
        if (name === "myshift_platform_dashboard_stats" && smokeScenario.deferDashboardStats) {
          return new Promise(resolve => window.__MYSHIFT_RESOLVE_DASHBOARD__.push(resolve));
        }
        if (smokeScenario.adminWorkflow && name === "myshift_platform_dashboard_stats") {
          return { data: { registered_users: 12, registered_organizations: 3, active_memberships: 8, pending_invitations: 2, platform_admins: 1, platform_audit_entries: 24 }, error: null };
        }
        if (smokeScenario.adminWorkflow && name === "myshift_platform_organizations_overview") {
          return { data: { organizations: [{ id: "org-smoke-1", name: "Teszt Vállalkozás", total_memberships: 4, active_memberships: 3, pending_invitations: 1 }] }, error: null };
        }
        if (name === "myshift_platform_users_overview" && smokeScenario.deferInvitationOverview) {
          return new Promise(resolve => window.__MYSHIFT_RESOLVE_INVITATION_OVERVIEWS__.push(resolve));
        }
        if (smokeScenario.adminWorkflow && name === "myshift_platform_users_overview") {
          if (smokeScenario.platformUsersOverview) return { data: smokeScenario.platformUsersOverview, error: null };
          return { data: { users: [{
            public_id: "MY-SMOKE-01", name: "Teszt Dolgozó", email: "worker@example.invalid",
            account_status_key: "active", account_status: "Aktív", registered_at: "2026-12-01T10:00:00Z",
            is_platform_admin: false,
            memberships: [{ organization: "Teszt Vállalkozás", role: "worker", status: "aktív" }],
            invitations: [{ organization: "Teszt Vállalkozás", email: "worker@example.invalid", status: "pending", expires_at: "2027-01-01T00:00:00Z" }]
          }] }, error: null };
        }
        return { data: null, error: { message: "Smoke-test only: " + name } };
      }
    };
  }
};
`;

async function openIsolatedApp(pathname, appKind, title, readySelector, scenario = null, viewport = null, offlineCheck = false) {
  const context = await browser.newContext({
    serviceWorkers: "allow",
    ...(viewport ? { viewport } : {})
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  if (scenario) {
    await page.addInitScript(value => { window.__MYSHIFT_SUPABASE_SMOKE__ = value; }, scenario);
  }
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  // Keep the standalone CÉGES smoke test independent from the external Leaflet CDN.
  // Map-specific tests install their own Leaflet double and verify map behavior separately.
  await page.route("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", route =>
    route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: `window.L = window.L || (() => {
        const layer = () => ({
          addTo() { return this; },
          setLatLng() { return this; },
          setLatLngs() { return this; },
          getBounds() { return {}; },
          bindTooltip() { return this; },
          on() { return this; },
          off() { return this; }
        });
        const map = () => ({
          setView() { return this; },
          invalidateSize() { return this; },
          fitBounds() { return this; },
          getBounds() { return {}; },
          on() { return this; },
          off() { return this; },
          remove() { return this; }
        });
        return {
          map,
          tileLayer: layer,
          marker: layer,
          circleMarker: layer,
          polyline: layer,
          divIcon: options => options,
          latLngBounds: () => ({})
        };
      })();`
    })
  );
  await page.goto(baseUrl + pathname, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(selector => !!document.querySelector(selector), readySelector, { timeout: 15000 });
  await page.waitForFunction(expected => window.MYSHIFT_APP_KIND === expected, appKind, { timeout: 15000 });
  await page.waitForLoadState("load");
  if (scenario?.adminWorkflow) {
    await page.addInitScript(() => { window.confirm = () => true; });
  }
  const expectedScope = new URL(pathname, baseUrl).href;
  await page.waitForFunction(async scope => {
    const registration = await navigator.serviceWorker.getRegistration(scope);
    return !!registration?.active;
  }, expectedScope, { timeout: 15000 });
  const diagnostics = await page.evaluate(async () => {
    const manifestLink = document.querySelector('link[rel="manifest"]');
    const manifestUrl = manifestLink?.href || null;
    const manifestResponse = manifestUrl ? await fetch(manifestUrl) : null;
    const manifest = manifestResponse?.ok ? await manifestResponse.json() : null;
    return {
      readyState: document.readyState,
      supported: "serviceWorker" in navigator,
      manifestUrl,
      manifest,
      resolvedStartUrl: manifest ? new URL(manifest.start_url, manifestUrl).href : null,
      resolvedScope: manifest ? new URL(manifest.scope, manifestUrl).href : null,
      registrations: (await navigator.serviceWorker.getRegistrations()).map(registration => ({
        scope: registration.scope,
        active: !!registration.active,
        installing: !!registration.installing,
        waiting: !!registration.waiting
      }))
    };
  });
  assert.ok(diagnostics.manifest, appKind + " must load a valid PWA manifest: " + JSON.stringify(diagnostics));
  assert.equal(diagnostics.resolvedStartUrl, expectedScope + "index.html",
    appKind + " manifest start_url must stay inside its own PWA path");
  assert.equal(diagnostics.resolvedScope, expectedScope,
    appKind + " manifest scope must stay inside its own PWA path");
  assert.equal(diagnostics.manifest.display, "standalone", appKind + " must be installable in standalone mode");
  assert.ok(diagnostics.manifest.icons?.some(icon => new URL(icon.src, diagnostics.manifestUrl).pathname.startsWith(new URL(expectedScope).pathname)),
    appKind + " manifest icon must resolve inside its own app directory");
  assert.deepEqual(diagnostics.registrations.map(registration => registration.scope), [expectedScope],
    appKind + " Service Worker scope mismatch: " + JSON.stringify(diagnostics) + "; page errors: " + pageErrors.join(" | "));
  assert.equal(await page.title(), title);
  if (viewport) {
    const layout = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth
    }));
    assert.ok(layout.documentWidth <= layout.viewportWidth + 1,
      appKind + " mobile shell must not create page-level horizontal overflow: " + JSON.stringify(layout));
  }
  if (appKind === "company" && scenario?.session) {
    await page.waitForFunction(() =>
      document.querySelector("#companyCloudStatus")?.textContent.includes("Aktív céges tagság még nincs.")
    );
    const companyAccessState = await page.evaluate(() => ({
      workspaceHidden: document.querySelector("#company-workspace")?.classList.contains("hidden"),
      setupVisible: document.querySelector("#companyOrganizationSetup")?.hidden === false,
      appVisible: document.querySelector("#companyAppShell")?.hidden === false
    }));
    assert.deepEqual(companyAccessState, {
      workspaceHidden: true,
      setupVisible: true,
      appVisible: true
    }, "CÉGES must not mount an organization workspace without an active membership");
    if (scenario.capabilityChecks) {
      const actualCapabilities = await page.evaluate(checks => checks.map(check => ({
        role: check.role,
        status: check.status,
        capabilities: window.myshiftCompanyResolveCapabilities(
          { role: check.role, status: check.status },
          check.context || {}
        )
      })), scenario.capabilityChecks);
      assert.deepEqual(actualCapabilities, scenario.expectedCapabilities,
        "CÉGES browser capability policy must enforce active role boundaries");
    }
  }
  if (appKind === "central") {
    if (scenario?.session && scenario.platformAdmin === true) {
      await page.waitForFunction(() =>
        document.querySelector("#central-admin-panel")?.hidden === false &&
        document.querySelector("#central-auth-panel")?.hidden === true
      );
    } else {
      await page.waitForFunction(hasSession =>
        hasSession
          ? document.querySelector("#central-status")?.textContent.includes("nincs központi")
          : document.querySelector("#central-status")?.textContent.includes("Nincs bejelentkezve."),
        !!scenario?.session
      );
    }
    const accessState = await page.evaluate(() => ({
      adminHidden: document.querySelector("#central-admin-panel")?.hidden,
      loginVisible: !document.querySelector("#central-auth-panel")?.hidden
    }));
    const expectedAccessState = scenario?.session && scenario.platformAdmin === true
      ? { adminHidden: false, loginVisible: false }
      : { adminHidden: true, loginVisible: true };
    assert.deepEqual(accessState, expectedAccessState,
      "KÖZPONTI access must match the authenticated platform-admin decision");
  }
  if (offlineCheck) {
    // The offline assertion targets the local PWA shell; keep external SDK/CDN dependencies deterministic.
    await page.addInitScript(supabaseBrowserStub);
    await page.addInitScript(() => {
      const layer = () => ({
        addTo() { return this; },
        setLatLng() { return this; },
        setLatLngs() { return this; },
        getBounds() { return {}; },
        bindTooltip() { return this; },
        bindPopup() { return this; },
        on() { return this; },
        off() { return this; }
      });
      const map = () => ({
        setView() { return this; },
        invalidateSize() { return this; },
        fitBounds() { return this; },
        getBounds() { return {}; },
        on() { return this; },
        off() { return this; },
        remove() { return this; }
      });
      window.L = window.L || {
        map,
        tileLayer: layer,
        marker: layer,
        circleMarker: layer,
        polyline: layer,
        divIcon: options => options,
        latLngBounds: () => ({})
      };
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 10000 });
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded", timeout: 12000 });
    await page.waitForFunction(expected => window.MYSHIFT_APP_KIND === expected, appKind, { timeout: 10000 });
    assert.equal(await page.title(), title, appKind + " offline reload must restore its own app shell");
    assert.ok(await page.locator(readySelector).count() > 0,
      appKind + " offline reload must restore the expected app entry element");
    await context.setOffline(false);
  }
  assert.deepEqual(pageErrors, [], appKind + " must not produce uncaught browser errors");
  await context.close();
}

test.before(async () => {
  server = http.createServer((request, response) => {
    const requestUrl = new URL(request.url, "http://127.0.0.1");
    let filePath;
    try {
      filePath = path.resolve(repositoryRoot, "." + decodeURIComponent(requestUrl.pathname));
    } catch {
      response.writeHead(400).end("Bad request");
      return;
    }
    if (filePath !== repositoryRoot && !filePath.startsWith(repositoryRoot + path.sep)) {
      response.writeHead(403).end("Forbidden");
      return;
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, "index.html");
    fs.readFile(filePath, (error, data) => {
      if (error) {
        response.writeHead(404).end("Not found");
        return;
      }
      response.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
        "Cache-Control": "no-store"
      });
      response.end(data);
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseUrl = "http://127.0.0.1:" + server.address().port;
  const browserType = process.env.MYSHIFT_BROWSER === "webkit" ? webkit : chromium;
  browser = await browserType.launch({ headless: true });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

test("each PWA restores its own cached app shell after an offline reload", async () => {
  await openIsolatedApp("/apps/sajat/", "sajat", "MYSHIFT SAJÁT", "#cloudSyncPanel", null, null, true);
  await openIsolatedApp("/apps/ceges/", "company", "MYSHIFT CÉGES", "#companyAuthPanel", null, null, true);
  await openIsolatedApp("/apps/kozponti/", "central", "MYSHIFT KÖZPONTI", "#central-auth-panel", null, null, true);
});

test("all three PWA entry shells fit a 390px mobile viewport without page-level horizontal overflow", async () => {
  const viewport = { width: 390, height: 844 };
  await openIsolatedApp("/apps/sajat/", "sajat", "MYSHIFT SAJÁT", "#cloudSyncPanel", null, viewport);
  await openIsolatedApp("/apps/ceges/", "company", "MYSHIFT CÉGES", "#companyAuthPanel", null, viewport);
  await openIsolatedApp("/apps/kozponti/", "central", "MYSHIFT KÖZPONTI", "#central-auth-panel", null, viewport);
});

test("SAJÁT PWA starts with its own identity and Service Worker scope", async () => {
  await openIsolatedApp("/apps/sajat/", "sajat", "MYSHIFT SAJÁT", "#cloudSyncPanel");
});

test("CÉGES PWA mounts its standalone workspace and keeps its own Service Worker scope", async () => {
  await openIsolatedApp("/apps/ceges/", "company", "MYSHIFT CÉGES", "#company-workspace");
});

test("CÉGES hides login after authentication and displays only the selected workspace page", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => { window.__MYSHIFT_SUPABASE_SMOKE__ = value; }, {
    session: {
      access_token: "smoke-test-company-page-switch-access-token",
      refresh_token: "smoke-test-company-page-switch-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-company-page-switch-user", email: "pages@example.invalid" }
    },
    platformAdmin: false,
    functionResponse: { status: "complete" },
    companyMemberships: [
      { organization_id: "org-pages", user_id: "smoke-company-page-switch-user", role: "worker", status: "active", permissions: {}, work_group_id: null }
    ],
    companyOrganizations: [
      { id: "org-pages", name: "Oldalváltás tesztvállalat", work_approval_required: true }
    ]
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.route("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: "window.L={};" })
  );
  await page.goto(baseUrl + "/apps/ceges/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#companyWorkspaceName")?.textContent === "Oldalváltás tesztvállalat");
  const homeState = await page.evaluate(() => ({
    authDisplay: getComputedStyle(document.querySelector("#companyAuthPanel")).display,
    appHidden: document.querySelector("#companyAppShell")?.hidden,
    workspaceHidden: document.querySelector("#company-workspace")?.classList.contains("hidden"),
    homeDisplay: getComputedStyle(document.querySelector("#companyHomePanel")).display,
    scheduleDisplay: getComputedStyle(document.querySelector("#companySchedulePanel")).display
  }));
  assert.deepEqual(homeState, {
    authDisplay: "none", appHidden: false, workspaceHidden: false,
    homeDisplay: "block", scheduleDisplay: "none"
  }, "authenticated CÉGES session must hide login and show only the home page");
  await page.evaluate(() => window.showPage("calendar"));
  const calendarState = await page.evaluate(() => ({
    homeDisplay: getComputedStyle(document.querySelector("#companyHomePanel")).display,
    calendarDisplay: getComputedStyle(document.querySelector("#companyCalendarPanel")).display,
    scheduleDisplay: getComputedStyle(document.querySelector("#companySchedulePanel")).display
  }));
  assert.deepEqual(calendarState, {
    homeDisplay: "none", calendarDisplay: "block", scheduleDisplay: "none"
  }, "selecting a CÉGES route must hide other panels and display only the selected page");
  assert.deepEqual(pageErrors, [], "CÉGES page switching must not produce browser errors");
  await context.close();
});

test("CÉGES keeps the newest selected organization when an older membership response arrives late", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-company-organization-switch-access-token",
      refresh_token: "smoke-test-company-organization-switch-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-company-organization-switch-user", email: "switch@example.invalid" }
    },
    platformAdmin: false,
    functionResponse: { status: "complete" },
    companyMemberships: [
      { organization_id: "org-switch-a", user_id: "smoke-company-organization-switch-user", role: "worker", status: "active", permissions: {}, work_group_id: null },
      { organization_id: "org-switch-b", user_id: "smoke-company-organization-switch-user", role: "worker", status: "active", permissions: {}, work_group_id: null }
    ],
    companyOrganizations: [
      { id: "org-switch-a", name: "Első tesztvállalat", work_approval_required: true },
      { id: "org-switch-b", name: "Második tesztvállalat", work_approval_required: true }
    ]
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/ceges/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#companyWorkspaceName")?.textContent === "Első tesztvállalat");
  const result = await page.evaluate(async () => {
    const scenario = window.__MYSHIFT_SUPABASE_SMOKE__;
    scenario.deferMembershipChecksEnabled = true;
    const selectOrganization = organizationId => {
      const selector = document.querySelector("#companyOrganizationSelect");
      selector.value = organizationId;
      return selector.onchange();
    };
    const olderOrganizationLoad = selectOrganization("org-switch-a");
    const newerOrganizationLoad = selectOrganization("org-switch-b");
    await new Promise((resolve, reject) => {
      const started = Date.now();
      const poll = () => {
        if (window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__.length === 2) return resolve();
        if (Date.now() - started > 3000) return reject(new Error("Both organization membership checks did not start"));
        setTimeout(poll, 10);
      };
      poll();
    });
    const resolvers = window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__;
    resolvers[1]({ data: { status: "active" }, error: null });
    await newerOrganizationLoad;
    const newestWorkspaceName = document.querySelector("#companyWorkspaceName")?.textContent || "";
    resolvers[0]({ data: { status: "active" }, error: null });
    await olderOrganizationLoad;
    await new Promise(resolve => setTimeout(resolve, 50));

    // Ellenkező válaszsorrend: a régi szervezet ellenőrzése zárul le előbb.
    const olderFirstLoad = selectOrganization("org-switch-a");
    const newerSecondLoad = selectOrganization("org-switch-b");
    await new Promise((resolve, reject) => {
      const started = Date.now();
      const poll = () => {
        if (window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__.length === 4) return resolve();
        if (Date.now() - started > 3000) return reject(new Error("Second organization membership pair did not start"));
        setTimeout(poll, 10);
      };
      poll();
    });
    const olderFirstResolvers = window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__;
    olderFirstResolvers[2]({ data: { status: "active" }, error: null });
    const staleOlderGranted = await olderFirstLoad;
    olderFirstResolvers[3]({ data: { status: "active" }, error: null });
    await newerSecondLoad;
    await new Promise(resolve => setTimeout(resolve, 50));
    return {
      newestWorkspaceName,
      finalWorkspaceName: document.querySelector("#companyWorkspaceName")?.textContent || "",
      selectedOrganization: document.querySelector("#companyOrganizationSelect")?.value || "",
      staleOlderGranted
    };
  });
  assert.equal(result.newestWorkspaceName, "Második tesztvállalat");
  assert.equal(result.finalWorkspaceName, "Második tesztvállalat", "a későn visszaérkező régi szervezetválasz nem írhatja felül az új munkaterületet");
  assert.equal(result.selectedOrganization, "org-switch-b");
  assert.equal(result.staleOlderGranted, false, "an older organization selection must not win when its membership response arrives first");
  assert.deepEqual(pageErrors, [], "stale organization responses must not produce uncaught browser errors");
  await context.close();
});

test("KÖZPONTI PWA starts its admin shell and keeps its own Service Worker scope", async () => {
  await openIsolatedApp("/apps/kozponti/", "central", "MYSHIFT KÖZPONTI", "#central-login-button");
});

test("KÖZPONTI keeps an authenticated non-admin session out of the platform workspace", async () => {
  await openIsolatedApp("/apps/kozponti/", "central", "MYSHIFT KÖZPONTI", "#central-login-button", {
    session: {
      access_token: "smoke-test-access-token",
      refresh_token: "smoke-test-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-non-admin-user", email: "non-admin@example.invalid" }
    },
    platformAdmin: false
  });
});

test("KÖZPONTI admits an authenticated platform-admin session to the admin workspace", async () => {
  await openIsolatedApp("/apps/kozponti/", "central", "MYSHIFT KÖZPONTI", "#central-login-button", {
    session: {
      access_token: "smoke-test-admin-access-token",
      refresh_token: "smoke-test-admin-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-platform-admin-user", email: "platform-admin@example.invalid" }
    },
    platformAdmin: true
  });
});

test("CÉGES keeps an authenticated account with an inactive membership out of every company workspace", async () => {
  await openIsolatedApp("/apps/ceges/", "company", "MYSHIFT CÉGES", "#company-workspace", {
    session: {
      access_token: "smoke-test-inactive-member-access-token",
      refresh_token: "smoke-test-inactive-member-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-inactive-member-user", email: "inactive-member@example.invalid" }
    },
    companyMemberships: [{
      organization_id: "org-inactive-smoke",
      user_id: "smoke-inactive-member-user",
      role: "company_owner",
      status: "suspended",
      permissions: {},
      work_group_id: null
    }]
  });
});

test("CÉGES mounts real workspace UI with owner controls and hides them for active worker", async () => {
  async function checkRole(role) {
    const context = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.stack || error.message));
    await page.addInitScript(value => {
      window.__MYSHIFT_SUPABASE_SMOKE__ = value;
    }, {
      session: {
        access_token: "smoke-test-company-ui-" + role + "-access-token",
        refresh_token: "smoke-test-company-ui-" + role + "-refresh-token",
        token_type: "bearer",
        user: { id: "smoke-company-ui-" + role, email: role + "@example.invalid" }
      },
      platformAdmin: false,
      companyMemberships: [{
        organization_id: "org-ui-smoke",
        user_id: "smoke-company-ui-" + role,
        role,
        status: "active",
        permissions: {},
        work_group_id: null
      }],
      companyOrganizations: [{
        id: "org-ui-smoke",
        name: "UI Jogosultság Teszt",
        work_approval_required: true
      }]
    });
    await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
      route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
    );
    await page.goto(baseUrl + "/apps/ceges/", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("#company-workspace")?.classList.contains("hidden") === false);
    await page.waitForFunction(() => document.querySelector("#companyWorkspaceName")?.textContent === "UI Jogosultság Teszt");
    await page.locator('nav button.mobile-group-toggle[aria-label="Rendszer menü"]').click();
    await page.locator('nav button[data-page="settings"]').click();
    await page.waitForFunction(() => document.querySelector("#companySettingsOverviewPanel")?.classList.contains("hidden") === false);
    const navigationState = await page.evaluate(() => ({
      openGroups: document.querySelectorAll("nav.glass-nav .nav-group.mobile-open").length,
      expandedGroups: document.querySelectorAll('nav.glass-nav .mobile-group-toggle[aria-expanded="true"]').length,
      activePage: document.querySelector('nav.glass-nav button[data-page="settings"]')?.getAttribute("aria-current"),
      pageTitle: document.querySelector("#companyWorkspacePageTitle")?.textContent,
      pageDescription: document.querySelector("#companyWorkspacePageDescription")?.textContent,
      redundantHeadingDisplay: getComputedStyle(document.querySelector("#companySettingsOverviewPanel .timeline-page-head")).display,
      designStylesheetLoaded: [...document.styleSheets].some(sheet => sheet.href?.includes("company-design-system.css"))
    }));
    assert.deepEqual(navigationState, {
      openGroups: 0,
      expandedGroups: 0,
      activePage: "page",
      pageTitle: "Céges beállítások",
      pageDescription: "A jogosultságnak megfelelő céges beállítások és adminisztráció.",
      redundantHeadingDisplay: "none",
      designStylesheetLoaded: true
    }, "mobile route selection must close the submenu and show one consistent page heading");
    const mobileLayout = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth
    }));
    assert.ok(mobileLayout.documentWidth <= mobileLayout.viewportWidth + 1,
      "CÉGES " + role + " workspace must fit a 390px mobile viewport: " + JSON.stringify(mobileLayout));
    const state = await page.evaluate(() => ({
      workspaceVisible: !document.querySelector("#company-workspace")?.classList.contains("hidden"),
      roleLabel: document.querySelector("#companyWorkspaceRole")?.textContent || "",
      approvalPanelHidden: document.querySelector("#companyApprovalPanel")?.classList.contains("hidden"),
      approvalControlDisabled: document.querySelector("#companyWorkApprovalRequired")?.disabled,
      auditPanelHidden: document.querySelector("#companyAuditPanel")?.classList.contains("hidden"),
      membersPanelHidden: document.querySelector("#companyMembersPanel")?.classList.contains("hidden")
    }));
    assert.equal(state.workspaceVisible, true);
    if (role === "company_owner") {
      assert.match(state.roleLabel, /Cégvezető/);
      assert.equal(state.approvalPanelHidden, false);
      assert.equal(state.approvalControlDisabled, false);
      assert.equal(state.auditPanelHidden, false);
      assert.equal(state.membersPanelHidden, false);
    } else {
      assert.match(state.roleLabel, /Dolgozó|Munkatárs|worker/i);
      assert.equal(state.approvalPanelHidden, true);
      assert.equal(state.approvalControlDisabled, true);
      assert.equal(state.auditPanelHidden, true);
      assert.equal(state.membersPanelHidden, true);
    }
    assert.deepEqual(pageErrors, [], "CÉGES " + role + " workspace must not produce uncaught browser errors");
    await context.close();
  }
  await checkRole("company_owner");
  await checkRole("worker");
});

test("CÉGES mobile navigation is visible, grouped, and opens the selected workspace panel", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => { window.__MYSHIFT_SUPABASE_SMOKE__ = value; }, {
    session: {
      access_token: "smoke-test-company-mobile-navigation-access-token",
      refresh_token: "smoke-test-company-mobile-navigation-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-company-mobile-navigation-user", email: "very.long.mobile.account.address.with.many.parts.that.must.wrap.correctly@example.invalid" }
    },
    platformAdmin: false,
    companyMemberships: [{
      organization_id: "org-mobile-nav",
      user_id: "smoke-company-mobile-navigation-user",
      role: "company_owner",
      status: "active",
      permissions: {},
      work_group_id: null
    }],
    companyOrganizations: [{
      id: "org-mobile-nav",
      name: "Mobil menüteszt",
      work_approval_required: true
    }]
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/ceges/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#company-workspace")?.classList.contains("hidden") === false);

  for (const width of [320, 360, 390, 430, 600, 760]) {
    await page.setViewportSize({ width, height: 844 });
    const headerLayout = await page.evaluate(() => {
      const header = document.querySelector("body.myshift-company-active>.company-shell-header");
      const brand = header?.querySelector(".company-shell-brand");
      const account = header?.querySelector(".company-shell-account");
      const email = header?.querySelector("#companySignedInEmail");
      const rect = element => {
        const value = element?.getBoundingClientRect();
        return value ? { left: value.left, right: value.right, top: value.top, bottom: value.bottom, width: value.width, height: value.height } : null;
      };
      return {
        viewportWidth: innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        headerPaddingTop: header ? parseFloat(getComputedStyle(header).paddingTop) : null,
        header: rect(header),
        brand: rect(brand),
        account: rect(account),
        email: rect(email)
      };
    });
    for (const part of ["header", "brand", "account", "email"]) {
      assert.ok(headerLayout[part], `CÉGES mobile header ${part} must exist at ${width}px`);
      assert.ok(headerLayout[part].left >= -1, `CÉGES mobile header ${part} must not extend past the left edge at ${width}px: ${JSON.stringify(headerLayout)}`);
      assert.ok(headerLayout[part].right <= width + 1, `CÉGES mobile header ${part} must not extend past the right edge at ${width}px: ${JSON.stringify(headerLayout)}`);
      assert.ok(headerLayout[part].top >= -1, `CÉGES mobile header ${part} must not extend past the top edge at ${width}px: ${JSON.stringify(headerLayout)}`);
      assert.ok(headerLayout.headerPaddingTop >= 15, `CÉGES mobile header must retain top safe-area padding at ${width}px: ${JSON.stringify(headerLayout)}`);
      assert.ok(headerLayout[part].bottom <= 844 + 1, `CÉGES mobile header ${part} must not extend past the bottom edge at ${width}px: ${JSON.stringify(headerLayout)}`);
    }
    assert.ok(headerLayout.documentWidth <= width + 1, `CÉGES mobile page must not overflow horizontally at ${width}px: ${JSON.stringify(headerLayout)}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const initial = await page.evaluate(() => {
    const nav = document.querySelector("nav.glass-nav");
    const rect = nav?.getBoundingClientRect();
    return {
      navVisible: !!nav && getComputedStyle(nav).display !== "none" && rect.width > 0 && rect.height > 0,
      navInsideViewport: !!rect && rect.left >= -1 && rect.right <= innerWidth + 1,
      navPosition: nav ? getComputedStyle(nav).position : "",
      navBottom: rect ? Math.round(innerHeight - rect.bottom) : null,
      authDisplay: getComputedStyle(document.querySelector("#companyAuthPanel")).display,
      groupCount: nav?.querySelectorAll(":scope > .mobile-group-toggle").length || 0,
      pageButtonCount: nav?.querySelectorAll("button[data-page]").length || 0,
      documentWidth: document.documentElement.scrollWidth
    };
  });
  assert.equal(initial.navVisible, true, "CÉGES mobile navigation must be visible");
  assert.equal(initial.navInsideViewport, true, "CÉGES mobile navigation must fit the viewport");
  assert.equal(initial.navPosition, "fixed", "CÉGES mobile navigation must be fixed to the bottom of the viewport");
  assert.ok(initial.navBottom !== null && initial.navBottom <= 1, "CÉGES mobile navigation must touch the viewport bottom");
  assert.equal(initial.authDisplay, "none", "authenticated CÉGES session must hide the login card");
  assert.equal(initial.groupCount, 6, "CÉGES mobile navigation must expose all six menu groups");
  assert.ok(initial.pageButtonCount >= 17, "CÉGES mobile navigation must retain all workspace routes");
  assert.ok(initial.documentWidth <= 391, "CÉGES mobile workspace must not overflow horizontally");

  await page.locator('nav.glass-nav > button.mobile-group-toggle[aria-label="Projektek menü"]').click();
  await page.waitForFunction(() => {
    const toggle = document.querySelector('nav.glass-nav > button.mobile-group-toggle[aria-label="Projektek menü"]');
    return toggle?.getAttribute("aria-expanded") === "true" && toggle.nextElementSibling?.classList.contains("mobile-open");
  });
  await page.locator('nav.glass-nav button[data-page="job-file"]').click();
  await page.waitForFunction(() => document.querySelector("#companyJobFilePanel")?.classList.contains("hidden") === false);
  const selected = await page.evaluate(() => ({
    jobFileVisible: !document.querySelector("#companyJobFilePanel")?.classList.contains("hidden"),
    projectsHidden: document.querySelector("#companyProjectsPanel")?.classList.contains("hidden"),
    activeRoute: document.querySelector('nav.glass-nav button[data-page="job-file"]')?.getAttribute("aria-current"),
    projectsGroupActive: document.querySelector('nav.glass-nav > button.mobile-group-toggle[aria-label="Projektek menü"]')?.classList.contains("active"),
    projectsGroupExpanded: document.querySelector('nav.glass-nav > button.mobile-group-toggle[aria-label="Projektek menü"]')?.getAttribute("aria-expanded") === "true",
    expandedGroupCount: [...document.querySelectorAll("nav.glass-nav > .nav-group")].filter(group => group.classList.contains("mobile-open")).length,
    visibleRootPanels: [...document.querySelectorAll("#company-workspace > .panel, #company-workspace > .company-route-panel, #company-workspace > .company-calendar-page")].filter(panel => !panel.classList.contains("hidden")).map(panel => panel.id)
  }));
  assert.deepEqual(selected, {
    jobFileVisible: true,
    projectsHidden: true,
    activeRoute: "page",
    projectsGroupActive: true,
    projectsGroupExpanded: false,
    expandedGroupCount: 0,
    visibleRootPanels: ["companyJobFilePanel"]
  });

  await page.locator('nav.glass-nav > button.mobile-group-toggle[aria-label="Rendszer menü"]').click();
  await page.locator('nav.glass-nav button[data-page="settings"]').click();
  await page.waitForFunction(() => document.querySelector("#companySettingsOverviewPanel")?.classList.contains("hidden") === false);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const settingsNavigation = await page.evaluate(() => ({
    settingsVisible: !document.querySelector("#companySettingsOverviewPanel")?.classList.contains("hidden"),
    activeRoute: document.querySelector('nav.glass-nav button[data-page="settings"]')?.getAttribute("aria-current"),
    systemGroupExpanded: document.querySelector('nav.glass-nav > button.mobile-group-toggle[aria-label="Rendszer menü"]')?.getAttribute("aria-expanded") === "true",
    expandedGroupCount: document.querySelectorAll("nav.glass-nav > .nav-group.mobile-open").length
  }));
  assert.deepEqual(settingsNavigation, {
    settingsVisible: true,
    activeRoute: "page",
    systemGroupExpanded: false,
    expandedGroupCount: 0
  }, "selecting Beállítások on mobile must close the Rendszer submenu after navigation completes");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.showPage("job-file"));
  const desktop = await page.evaluate(() => {
    const nav = document.querySelector("nav.glass-nav");
    const navRect = nav?.getBoundingClientRect();
    const header = document.querySelector("body.myshift-company-active>.company-shell-header");
    const headerRect = header?.getBoundingClientRect();
    const mainRect = document.querySelector("body.myshift-company-active>.company-shell-main")?.getBoundingClientRect();
    return {
      navPosition: nav ? getComputedStyle(nav).position : "",
      navLeft: navRect?.left ?? null,
      navWidth: navRect?.width ?? null,
      headerPosition: header ? getComputedStyle(header).position : "",
      headerTop: headerRect?.top ?? null,
      headerLeft: headerRect?.left ?? null,
      headerRight: headerRect?.right ?? null,
      headerBottom: headerRect?.bottom ?? null,
      mainTop: mainRect?.top ?? null,
      mainLeft: mainRect?.left ?? null,
      projectsExpanded: nav?.querySelector(".nav-group.mobile-open .nav-group-label")?.textContent?.trim() === "PROJEKTEK",
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth
    };
  });
  assert.equal(desktop.navPosition, "fixed", "CÉGES desktop navigation must be a fixed sidebar");
  assert.ok(Math.abs(desktop.navLeft) <= 1, "CÉGES desktop sidebar must start at the left edge");
  assert.ok(desktop.navWidth >= 260 && desktop.navWidth <= 268, "CÉGES desktop sidebar must match the approved 264px layout");
  assert.equal(desktop.headerPosition, "fixed", "CÉGES desktop header must be fixed to the viewport, not merely styled as sticky");
  assert.ok(Math.abs(desktop.headerTop) <= 1, "CÉGES desktop header must start at the top of the viewport");
  assert.ok(Math.abs(desktop.headerLeft) <= 1, "CÉGES desktop header must remain full width above the sidebar");
  assert.ok(Math.abs(desktop.headerRight - 1440) <= 1, "CÉGES desktop header must end at the right viewport edge");
  assert.ok(desktop.headerBottom <= desktop.mainTop + 1, "CÉGES desktop header must not overlap the main content");
  assert.ok(desktop.mainLeft >= 260, "CÉGES desktop content must sit beside the approved 264px sidebar");
  assert.equal(desktop.projectsExpanded, true, "Selected desktop menu group must stay expanded");
  assert.equal(desktop.horizontalOverflow, false, "CÉGES desktop layout must not overflow horizontally");
  await page.evaluate(async () => {
    window.scrollTo(0, 650);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const scrolledHeader = await page.locator("body.myshift-company-active>.company-shell-header").evaluate(el => {
    const rect = el.getBoundingClientRect();
    return { top: rect.top, left: rect.left, right: rect.right };
  });
  assert.ok(Math.abs(scrolledHeader.top) <= 1, "CÉGES desktop header must remain at viewport top after page scrolling");
  assert.ok(Math.abs(scrolledHeader.left) <= 1, "CÉGES desktop header must remain full width after scrolling");
  assert.deepEqual(pageErrors, [], "CÉGES navigation must not produce uncaught browser errors");
  await context.close();
});

test("CÉGES closes workspace panels immediately after active membership is revoked", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-company-revocation-access-token",
      refresh_token: "smoke-test-company-revocation-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-company-revocation-user", email: "revocation@example.invalid" }
    },
    platformAdmin: false,
    companyMemberships: [{
      organization_id: "org-revocation-smoke",
      user_id: "smoke-company-revocation-user",
      role: "company_owner",
      status: "active",
      permissions: {},
      work_group_id: null
    }],
    companyOrganizations: [{
      id: "org-revocation-smoke",
      name: "Tagság-visszavonási próba",
      work_approval_required: true
    }]
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/ceges/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#company-workspace")?.classList.contains("hidden") === false);
  await page.waitForFunction(() => document.querySelector("#companyWorkspaceName")?.textContent === "Tagság-visszavonási próba");
  const result = await page.evaluate(async () => {
    window.__MYSHIFT_SUPABASE_SMOKE__.companyMemberships[0].status = "suspended";
    const accessGranted = await window.myshiftCompanyVerifyActiveAccess();
    return {
      accessGranted,
      revokedMessage: document.querySelector("#companyWorkspaceEmpty")?.textContent || "",
      hiddenPanels: [...document.querySelectorAll("#company-workspace .company-route-panel,#company-workspace .panel")]
        .every(panel => panel.classList.contains("hidden"))
    };
  });
  assert.equal(result.accessGranted, false);
  assert.match(result.revokedMessage, /tagságod nem aktív|már nem érvényes/i);
  assert.equal(result.hiddenPanels, true);
  assert.deepEqual(pageErrors, [], "membership revocation must not produce uncaught browser errors");
  await context.close();
});

test("CÉGES ignores stale membership-check results when a newer access check finishes first", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  const browserDiagnostics = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("console", message => browserDiagnostics.push("console: " + message.type() + " " + message.text()));
  page.on("requestfailed", request => browserDiagnostics.push("request failed: " + request.url() + " " + (request.failure()?.errorText || "")));
  const withTimeout = (promise, label, milliseconds = 12000) => {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label + "; diagnostics: " + browserDiagnostics.slice(-12).join(" | "))), milliseconds);
      })
    ]).finally(() => clearTimeout(timer));
  };
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-company-membership-race-access-token",
      refresh_token: "smoke-test-company-membership-race-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-company-membership-race-user", email: "race@example.invalid" }
    },
    platformAdmin: false,
    companyMemberships: [{
      organization_id: "org-membership-race",
      user_id: "smoke-company-membership-race-user",
      role: "company_owner",
      status: "active",
      permissions: {},
      work_group_id: null
    }],
    companyOrganizations: [{
      id: "org-membership-race",
      name: "Párhuzamos tagságteszt",
      work_approval_required: true
    }]
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  // Keep the standalone CÉGES smoke test independent from the external Leaflet CDN.
  // Map-specific tests install their own Leaflet double and verify map behavior separately.
  await page.route("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", route =>
    route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: `window.L = window.L || (() => {
        const layer = () => ({
          addTo() { return this; },
          setLatLng() { return this; },
          setLatLngs() { return this; },
          getBounds() { return {}; },
          bindTooltip() { return this; },
          on() { return this; },
          off() { return this; }
        });
        const map = () => ({
          setView() { return this; },
          invalidateSize() { return this; },
          fitBounds() { return this; },
          getBounds() { return {}; },
          on() { return this; },
          off() { return this; },
          remove() { return this; }
        });
        return {
          map,
          tileLayer: layer,
          marker: layer,
          circleMarker: layer,
          polyline: layer,
          divIcon: options => options,
          latLngBounds: () => ({})
        };
      })();`
    })
  );

  await withTimeout(page.goto(baseUrl + "/apps/ceges/", { waitUntil: "domcontentloaded", timeout: 12000 }), "race smoke timed out during page.goto");
  await withTimeout(page.waitForFunction(() => document.querySelector("#company-workspace")?.classList.contains("hidden") === false, undefined, { timeout: 8000 }), "race smoke timed out waiting for workspace visibility");
  await withTimeout(page.waitForFunction(() => document.querySelector("#companyWorkspaceName")?.textContent === "Párhuzamos tagságteszt", undefined, { timeout: 8000 }), "race smoke timed out waiting for organization name");
  const firstStart = await page.evaluate(() => {
    const scenario = window.__MYSHIFT_SUPABASE_SMOKE__;
    scenario.deferMembershipChecksEnabled = true;
    window.__MYSHIFT_RACE_RESULTS__ = {};
    const pending = window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__;
    const start = pending.length;
    window.__MYSHIFT_RACE_OLDER_FIRST__ = window.myshiftCompanyVerifyActiveAccess();
    window.__MYSHIFT_RACE_NEWER_FIRST__ = window.myshiftCompanyVerifyActiveAccess();
    window.__MYSHIFT_RACE_NEWER_FIRST__.then(value => { window.__MYSHIFT_RACE_RESULTS__.newerGranted = value; });
    window.__MYSHIFT_RACE_OLDER_FIRST__.then(value => { window.__MYSHIFT_RACE_RESULTS__.olderGranted = value; });
    return start;
  });
  await page.waitForFunction(start =>
    window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__.length >= start + 2,
    firstStart,
    { timeout: 5000 }
  );
  await page.evaluate(start => window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__[start + 1]({ data: { status: "active" }, error: null }), firstStart);
  await page.waitForFunction(() => Object.prototype.hasOwnProperty.call(window.__MYSHIFT_RACE_RESULTS__, "newerGranted"), undefined, { timeout: 5000 });
  await page.evaluate(start => window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__[start]({ data: { status: "suspended" }, error: null }), firstStart);
  await page.waitForFunction(() => Object.prototype.hasOwnProperty.call(window.__MYSHIFT_RACE_RESULTS__, "olderGranted"), undefined, { timeout: 5000 });
  const firstState = await page.evaluate(() => ({
    workspaceVisible: !document.querySelector("#company-workspace")?.classList.contains("hidden"),
    revokedMessage: document.querySelector("#companyWorkspaceEmpty")?.textContent || "",
    hiddenPanels: [...document.querySelectorAll("#company-workspace .company-route-panel,#company-workspace .panel")]
      .every(panel => panel.classList.contains("hidden"))
  }));

  const secondStart = await page.evaluate(() => {
    const pending = window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__;
    const start = pending.length;
    window.__MYSHIFT_RACE_OLDER_STALE_ACTIVE__ = window.myshiftCompanyVerifyActiveAccess();
    window.__MYSHIFT_RACE_NEWER_DENIED__ = window.myshiftCompanyVerifyActiveAccess();
    window.__MYSHIFT_RACE_NEWER_DENIED__.then(value => { window.__MYSHIFT_RACE_RESULTS__.newerDenied = value; });
    window.__MYSHIFT_RACE_OLDER_STALE_ACTIVE__.then(value => { window.__MYSHIFT_RACE_RESULTS__.olderStaleActive = value; });
    return start;
  });
  await page.waitForFunction(start =>
    window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__.length >= start + 2,
    secondStart,
    { timeout: 5000 }
  );
  await page.evaluate(start => window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__[start + 1]({ data: { status: "suspended" }, error: null }), secondStart);
  await page.waitForFunction(() => Object.prototype.hasOwnProperty.call(window.__MYSHIFT_RACE_RESULTS__, "newerDenied"), undefined, { timeout: 5000 }).catch(async error => {
    const debug = await page.evaluate(() => ({
      results: window.__MYSHIFT_RACE_RESULTS__,
      resolverCount: window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__?.length || 0,
      workspaceMessage: document.querySelector("#companyWorkspaceEmpty")?.textContent || "",
      workspaceVisible: !document.querySelector("#company-workspace")?.classList.contains("hidden")
    }));
    throw new Error(error.message + "; race state: " + JSON.stringify(debug) + "; page errors: " + pageErrors.join(" | "));
  });
  await page.evaluate(start => window.__MYSHIFT_RESOLVE_MEMBERSHIP_CHECKS__[start]({ data: { status: "active" }, error: null }), secondStart);
  await page.waitForFunction(() => Object.prototype.hasOwnProperty.call(window.__MYSHIFT_RACE_RESULTS__, "olderStaleActive"), undefined, { timeout: 5000 });
  const result = await page.evaluate(() => ({
    ...window.__MYSHIFT_RACE_RESULTS__,
    revokedWorkspaceMessage: document.querySelector("#companyWorkspaceEmpty")?.textContent || ""
  }));
  Object.assign(result, firstState);
  assert.equal(result.newerGranted, true);
  assert.equal(result.olderGranted, false);
  assert.equal(result.workspaceVisible, true);
  assert.doesNotMatch(result.revokedMessage, /tagságod nem aktív|már nem érvényes/i);
  assert.equal(result.hiddenPanels, false);
  assert.equal(result.newerDenied, false, "the newest inactive membership result must deny access");
  assert.equal(result.olderStaleActive, false, "an older active result must not override a newer inactive result");
  assert.match(result.revokedWorkspaceMessage, /tagságod nem aktív|már nem érvényes/i);
  assert.deepEqual(pageErrors, [], "stale membership-check results must not produce uncaught browser errors");
  await context.close();
});

test("CÉGES browser capability policy grants active owner rights but keeps worker and inactive roles restricted", async () => {
  const capabilityChecks = [
    { role: "company_owner", status: "active" },
    { role: "worker", status: "active" },
    { role: "company_owner", status: "suspended" }
  ];
  const expectedCapabilities = [
    {
      role: "company_owner",
      status: "active",
      capabilities: {
        manageWorkGroups: true,
        viewWorkGroups: true,
        manageVehicles: true,
        manageShiftSchedule: true,
        viewInspectionDashboard: true,
        viewAudit: false,
        viewWorkEntries: true,
        reviewWork: true,
        manageApproval: true,
        manageMembers: true,
        managePayroll: true,
        viewPayroll: true
      }
    },
    {
      role: "worker",
      status: "active",
      capabilities: {
        manageWorkGroups: false,
        viewWorkGroups: false,
        manageVehicles: false,
        manageShiftSchedule: false,
        viewInspectionDashboard: false,
        viewAudit: false,
        viewWorkEntries: true,
        reviewWork: false,
        manageApproval: false,
        manageMembers: false,
        managePayroll: false,
        viewPayroll: false
      }
    },
    {
      role: "company_owner",
      status: "suspended",
      capabilities: {
        manageWorkGroups: false,
        viewWorkGroups: false,
        manageVehicles: false,
        manageShiftSchedule: false,
        viewInspectionDashboard: false,
        viewAudit: false,
        viewWorkEntries: false,
        reviewWork: false,
        manageApproval: false,
        manageMembers: false,
        managePayroll: false,
        viewPayroll: false
      }
    }
  ];
  await openIsolatedApp("/apps/ceges/", "company", "MYSHIFT CÉGES", "#company-workspace", {
    session: {
      access_token: "smoke-test-company-policy-access-token",
      refresh_token: "smoke-test-company-policy-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-company-policy-user", email: "company-policy@example.invalid" }
    },
    capabilityChecks,
    expectedCapabilities
  });
});

test("KÖZPONTI ignores a stale platform-admin result after the authenticated user changes", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-central-stale-admin-access-token",
      refresh_token: "smoke-test-central-stale-admin-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-central-former-admin", email: "former-admin@example.invalid" }
    },
    deferAdminChecks: true
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/kozponti/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__?.length === 1);
  await page.evaluate(() => {
    window.__MYSHIFT_SUPABASE_SMOKE__.platformAdmin = false;
    const listener = window.__MYSHIFT_AUTH_LISTENERS__?.[0];
    if (!listener) throw new Error("Supabase auth listener was not registered");
    listener("SIGNED_IN", {
      access_token: "smoke-test-central-new-non-admin-access-token",
      refresh_token: "smoke-test-central-new-non-admin-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-central-new-non-admin", email: "new-non-admin@example.invalid" }
    });
  });
  await page.waitForFunction(() => window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__?.length === 2);
  await page.evaluate(() => window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__[1]({ data: false, error: null }));
  await page.waitForFunction(() =>
    document.querySelector("#central-admin-panel")?.hidden === true &&
    document.querySelector("#central-auth-panel")?.hidden === false
  );
  await page.evaluate(() => window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__[0]({ data: true, error: null }));
  await page.waitForTimeout(100);
  const state = await page.evaluate(() => ({
    adminPanelHidden: document.querySelector("#central-admin-panel")?.hidden,
    authPanelVisible: document.querySelector("#central-auth-panel")?.hidden === false,
    rpcCalls: window.__MYSHIFT_RPC_CALLS__
  }));
  assert.equal(state.adminPanelHidden, true, "stale admin approval must not reopen the central workspace");
  assert.equal(state.authPanelVisible, true, "the newer non-admin session must remain locked out");
  assert.deepEqual(state.rpcCalls, ["myshift_is_platform_admin", "myshift_is_platform_admin"]);
  assert.deepEqual(pageErrors, [], "stale admin result handling must not produce uncaught browser errors");
  await context.close();
});

test("KÖZPONTI discards an in-flight admin dashboard response after the session changes", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-central-dashboard-old-admin",
      refresh_token: "smoke-test-central-dashboard-old-refresh",
      token_type: "bearer",
      user: { id: "smoke-central-dashboard-old-admin", email: "old-admin@example.invalid" }
    },
    platformAdminByUser: {
      "smoke-central-dashboard-old-admin": true,
      "smoke-central-dashboard-new-user": false
    },
    currentAuthUserId: "smoke-central-dashboard-old-admin",
    deferDashboardStats: true
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/kozponti/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__MYSHIFT_RESOLVE_DASHBOARD__?.length === 1);
  await page.evaluate(() => {
    const scenario = window.__MYSHIFT_SUPABASE_SMOKE__;
    scenario.currentAuthUserId = "smoke-central-dashboard-new-user";
    window.__MYSHIFT_AUTH_LISTENERS__?.[0]?.("SIGNED_IN", {
      access_token: "smoke-test-central-dashboard-new-user",
      refresh_token: "smoke-test-central-dashboard-new-refresh",
      token_type: "bearer",
      user: { id: "smoke-central-dashboard-new-user", email: "new-user@example.invalid" }
    });
  });
  await page.waitForFunction(() =>
    document.querySelector("#central-admin-panel")?.hidden === true &&
    document.querySelector("#central-auth-panel")?.hidden === false
  );
  await page.evaluate(() => window.__MYSHIFT_RESOLVE_DASHBOARD__[0]({
    data: {
      registered_users: 999,
      registered_organizations: 99,
      active_memberships: 88,
      pending_invitations: 77,
      platform_admins: 6,
      platform_audit_entries: 555
    },
    error: null
  }));
  await page.waitForTimeout(100);
  const state = await page.evaluate(() => ({
    adminPanelHidden: document.querySelector("#central-admin-panel")?.hidden,
    usersStat: document.querySelector("#central-stat-users")?.textContent,
    dashboardStatus: document.querySelector("#central-dashboard-status")?.textContent
  }));
  assert.equal(state.adminPanelHidden, true, "new non-admin session must remain locked out");
  assert.equal(state.usersStat, "–", "stale dashboard data must not repopulate the locked workspace");
  assert.notEqual(state.dashboardStatus, "A statisztikák sikeresen frissültek.");
  assert.deepEqual(pageErrors, [], "discarding stale dashboard data must not produce uncaught browser errors");
  await context.close();
});

test("KÖZPONTI platform-admin workflow loads dashboard, companies, users and invitations and invokes guarded account action", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  const assertMobileFit = async label => {
    const layout = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth
    }));
    assert.ok(layout.documentWidth <= layout.viewportWidth + 1,
      "KÖZPONTI " + label + " must fit a 390px mobile viewport: " + JSON.stringify(layout));
  };
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
    window.confirm = () => true;
  }, {
    session: {
      access_token: "smoke-test-central-workflow-access-token",
      refresh_token: "smoke-test-central-workflow-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-central-admin", email: "central-admin@example.invalid" }
    },
    platformAdmin: true,
    adminWorkflow: true
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/kozponti/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#central-admin-panel")?.hidden === false);
  await page.waitForFunction(() => document.querySelector("#central-dashboard-status")?.textContent.includes("sikeresen frissültek"));
  await assertMobileFit("dashboard");
  assert.equal(await page.locator("#central-stat-users").textContent(), "12");
  await page.locator('[data-central-tab="companies"]').click();
  await page.waitForFunction(() => document.querySelector("#central-company-list")?.textContent.includes("Teszt Vállalkozás"));
  await assertMobileFit("companies view");
  assert.equal(await page.locator("#central-company-count").textContent(), "1 vállalkozás");
  await page.locator('[data-central-tab="users"]').click();
  await page.waitForFunction(() => document.querySelector("#central-user-list")?.textContent.includes("Teszt Dolgozó"));
  await assertMobileFit("users view");
  const userCard = page.locator(".central-user-card").first();
  assert.equal(await userCard.locator("h3").textContent(), "Teszt Dolgozó");
  await userCard.locator(".central-account-action").click();
  await page.waitForFunction(() => window.__MYSHIFT_FUNCTION_CALLS__?.length === 1);
  const functionCalls = await page.evaluate(() => window.__MYSHIFT_FUNCTION_CALLS__);
  assert.deepEqual(functionCalls, [{
    name: "manage-platform-user-account",
    options: { body: { public_id: "MY-SMOKE-01", action: "suspend" } }
  }]);
  await page.waitForFunction(() => document.querySelector("#central-user-status")?.textContent.includes("állapotok frissültek"));
  await page.locator('[data-central-tab="invitations"]').click();
  await page.waitForFunction(() => document.querySelector("#central-invitation-list")?.textContent.includes("Teszt Vállalkozás"));
  await assertMobileFit("invitations view");
  assert.ok((await page.locator(".central-invitation-card").count()) === 1);
  const rpcCalls = await page.evaluate(() => window.__MYSHIFT_RPC_CALLS__);
  for (const expected of [
    "myshift_is_platform_admin",
    "myshift_platform_dashboard_stats",
    "myshift_platform_organizations_overview",
    "myshift_platform_users_overview"
  ]) assert.ok(rpcCalls.includes(expected), "platform-admin workflow must invoke " + expected);
  assert.deepEqual(pageErrors, [], "KÖZPONTI workflow must not produce uncaught browser errors");
  await context.close();
});

test("KÖZPONTI ignores an account-action response after the admin session changes", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
    window.confirm = () => true;
  }, {
    session: {
      access_token: "smoke-test-central-action-old-admin",
      refresh_token: "smoke-test-central-action-old-refresh",
      token_type: "bearer",
      user: { id: "smoke-central-action-old-admin", email: "old-admin@example.invalid" }
    },
    platformAdmin: true,
    adminWorkflow: true,
    deferAccountAction: true
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/kozponti/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#central-admin-panel")?.hidden === false);
  await page.locator('[data-central-tab="users"]').click();
  await page.waitForFunction(() => document.querySelector("#central-user-list")?.textContent.includes("Teszt Dolgozó"));
  await page.locator(".central-user-card .central-account-action").first().click();
  await page.waitForFunction(() => window.__MYSHIFT_RESOLVE_ACCOUNT_ACTIONS__?.length === 1);
  await page.evaluate(() => {
    const scenario = window.__MYSHIFT_SUPABASE_SMOKE__;
    scenario.platformAdmin = false;
    const listener = window.__MYSHIFT_AUTH_LISTENERS__?.[0];
    if (!listener) throw new Error("Supabase auth listener was not registered");
    listener("SIGNED_IN", {
      access_token: "smoke-test-central-action-new-user",
      refresh_token: "smoke-test-central-action-new-refresh",
      token_type: "bearer",
      user: { id: "smoke-central-action-new-non-admin", email: "new-user@example.invalid" }
    });
  });
  await page.waitForFunction(() =>
    document.querySelector("#central-admin-panel")?.hidden === true &&
    document.querySelector("#central-auth-panel")?.hidden === false
  );
  await page.evaluate(() => window.__MYSHIFT_RESOLVE_ACCOUNT_ACTIONS__[0]({
    data: { success: true },
    error: null
  }));
  await page.waitForTimeout(100);
  const state = await page.evaluate(() => ({
    adminPanelHidden: document.querySelector("#central-admin-panel")?.hidden,
    authPanelVisible: document.querySelector("#central-auth-panel")?.hidden === false,
    userList: document.querySelector("#central-user-list")?.textContent || "",
    status: document.querySelector(".central-user-card [role=status]")?.textContent || ""
  }));
  assert.equal(state.adminPanelHidden, true, "new non-admin session must remain locked out");
  assert.equal(state.authPanelVisible, true, "new session must remain on the authentication panel");
  assert.doesNotMatch(state.userList, /Teszt Dolgozó/, "old admin user data must be cleared");
  assert.doesNotMatch(state.status, /A fiók felfüggesztve\./, "stale action result must not show a success message");
  assert.deepEqual(pageErrors, [], "stale account-action response must not produce uncaught browser errors");
  await context.close();
});

test("KÖZPONTI reports failed privileged account action without showing success", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
    window.confirm = () => true;
  }, {
    session: {
      access_token: "smoke-test-central-failed-action-access-token",
      refresh_token: "smoke-test-central-failed-action-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-central-admin-failed-action", email: "central-admin-failed@example.invalid" }
    },
    platformAdmin: true,
    adminWorkflow: true,
    functionError: { message: "Smoke-test: server rejected account action" }
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/kozponti/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#central-admin-panel")?.hidden === false);
  await page.locator('[data-central-tab="users"]').click();
  await page.waitForFunction(() => document.querySelector("#central-user-list")?.textContent.includes("Teszt Dolgozó"));
  const userCard = page.locator(".central-user-card").first();
  await userCard.locator(".central-account-action").click();
  await page.waitForFunction(() =>
    document.querySelector(".central-user-card [role=status]")?.textContent.includes("Smoke-test: server rejected account action")
  );
  const state = await page.evaluate(() => ({
    status: document.querySelector(".central-user-card [role=status]")?.textContent || "",
    calls: window.__MYSHIFT_FUNCTION_CALLS__ || []
  }));
  assert.match(state.status, /Nem sikerült:/);
  assert.match(state.status, /server rejected account action/);
  assert.doesNotMatch(state.status, /A fiók felfüggesztve\./);
  assert.equal(state.calls.length, 1);
  assert.deepEqual(pageErrors, [], "failed admin action must not produce uncaught browser errors");
  await context.close();
});

test("KÖZPONTI authenticated non-admin cannot load admin data or invoke privileged account actions", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
    window.confirm = () => true;
  }, {
    session: {
      access_token: "smoke-test-central-non-admin-workflow-access-token",
      refresh_token: "smoke-test-central-non-admin-workflow-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-central-non-admin", email: "central-non-admin@example.invalid" }
    },
    platformAdmin: false,
    adminWorkflow: true
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/kozponti/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() =>
    document.querySelector("#central-admin-panel")?.hidden === true &&
    document.querySelector("#central-auth-panel")?.hidden === false
  );
  const state = await page.evaluate(() => ({
    adminPanelHidden: document.querySelector("#central-admin-panel")?.hidden,
    authPanelVisible: document.querySelector("#central-auth-panel")?.hidden === false,
    rpcCalls: window.__MYSHIFT_RPC_CALLS__ || [],
    functionCalls: window.__MYSHIFT_FUNCTION_CALLS__ || []
  }));
  assert.equal(state.adminPanelHidden, true);
  assert.equal(state.authPanelVisible, true);
  assert.deepEqual(state.rpcCalls, ["myshift_is_platform_admin"],
    "non-admin session must not load dashboard, company, user or invitation data");
  assert.deepEqual(state.functionCalls, [],
    "non-admin session must not invoke privileged platform account actions");
  assert.deepEqual(pageErrors, [], "non-admin denial must not produce uncaught browser errors");
  await context.close();
});


test("CÉGES owner can open and close the project-location dialog from project creation", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-company-project-location-access-token",
      refresh_token: "smoke-test-company-project-location-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-company-project-location-owner", email: "project-owner@example.invalid" }
    },
    platformAdmin: false,
    companyMemberships: [{
      organization_id: "org-project-location-smoke",
      user_id: "smoke-company-project-location-owner",
      role: "company_owner",
      status: "active",
      permissions: {},
      work_group_id: null
    }],
    companyOrganizations: [{
      id: "org-project-location-smoke",
      name: "Projekt-helyszín teszt",
      work_approval_required: true
    }]
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl + "/apps/ceges/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#company-workspace")?.classList.contains("hidden") === false);
  await page.waitForFunction(() => document.querySelector("#companyWorkspaceName")?.textContent === "Projekt-helyszín teszt");
  await page.locator('nav button.mobile-group-toggle[aria-label="Projektek menü"]').click();
  await page.locator('nav button[data-page="projects"]').click();
  await page.waitForFunction(() => document.querySelector("#companyProjectCreatePanel")?.classList.contains("hidden") === false);
  await page.locator('#companyProjectCreateForm button[onclick*="myshiftCompanyProjectOpenLocation"]').click();
  const opened = await page.evaluate(() => ({
    visible: document.querySelector("#companyProjectLocationModal")?.getAttribute("aria-hidden") === "false",
    dialogVisible: !!document.querySelector('#companyProjectLocationModal [role="dialog"][aria-modal="true"]'),
    title: document.querySelector("#companyProjectLocationTitle")?.textContent
  }));
  assert.deepEqual(opened, {
    visible: true,
    dialogVisible: true,
    title: "Új projekt · helyszín"
  });
  await page.locator('#companyProjectLocationModal button[onclick="myshiftCompanyProjectCloseLocation()"]').click();
  const closed = await page.evaluate(() => ({
    hidden: document.querySelector("#companyProjectLocationModal")?.getAttribute("aria-hidden") === "true",
    openClass: document.querySelector("#companyProjectLocationModal")?.classList.contains("open")
  }));
  assert.deepEqual(closed, { hidden: true, openClass: false });
  assert.deepEqual(pageErrors, [], "project-location dialog lifecycle must not produce uncaught browser errors");
  await context.close();
});



test("CÉGES owner can update an existing project's saved map location", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  const browserDiagnostics = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("console", message => browserDiagnostics.push(message.type() + ": " + message.text()));
  await page.addInitScript(() => {
    const makeMap = () => ({
      setView() { return this; },
      invalidateSize() { return this; },
      fitBounds() { return this; },
      on() { return this; }
    });
    window.L = {
      map: makeMap,
      tileLayer: () => ({ addTo() { return this; } }),
      marker: () => ({
        addTo() { return this; },
        setLatLng() { return this; },
        bindPopup() { return this; },
        off() { return this; },
        on() { return this; }
      }),
      divIcon: options => options,
      latLngBounds: () => ({})
    };
  });
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-existing-project-location-access-token",
      refresh_token: "smoke-test-existing-project-location-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-existing-project-owner", email: "existing-project-owner@example.invalid" }
    },
    platformAdmin: false,
    companyMemberships: [{
      organization_id: "org-existing-project-location-smoke",
      user_id: "smoke-existing-project-owner",
      role: "company_owner",
      status: "active",
      permissions: {},
      work_group_id: null
    }],
    companyOrganizations: [{
      id: "org-existing-project-location-smoke",
      name: "Meglévő projekt helyszín teszt",
      work_approval_required: true
    }],
    companyProjects: [{
      id: "project-location-existing-01",
      organization_id: "org-existing-project-location-smoke",
      name: "Meglévő tesztprojekt",
      description: "Helyszínmódosítási teszt",
      address: "Régi cím, Budapest",
      latitude: 47.4800,
      longitude: 19.0200,
      status: "active",
      default_hours: 8,
      bonus_percent: 0,
      created_by: "smoke-existing-project-owner",
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-01T10:00:00Z"
    }],
    companyProjectAssignments: []
  });
  await page.route("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: "/* Leaflet test double supplied by addInitScript */" })
  );
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl + "/apps/ceges/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#company-workspace")?.classList.contains("hidden") === false);
  await page.locator('nav button.mobile-group-toggle[aria-label="Projektek menü"]').click();
  await page.locator('nav button[data-page="projects"]').click();
  await page.waitForFunction(() => {
    const text = document.querySelector("#companyProjectsList")?.textContent || "";
    return text.includes("Meglévő tesztprojekt") || /betöltési hiba|nem sikerült|nincs céges projekt/i.test(text);
  }, undefined, { timeout: 10000 });
  const projectListText = await page.locator("#companyProjectsList").textContent();
  assert.match(projectListText || "", /Meglévő tesztprojekt/, "project list did not render expected record: " + projectListText + "; browser diagnostics: " + browserDiagnostics.slice(-15).join(" | "));
  await page.locator("#companyProjectsList details.company-project-admin-editor > summary").click();
  await page.locator('#companyProjectsList .project-card-actions button[onclick*="myshiftCompanyProjectOpenLocation"]').click();
  await page.waitForFunction(() =>
    document.querySelector("#companyProjectLocationModal")?.getAttribute("aria-hidden") === "false"
  );
  await page.evaluate(() => window.myshiftCompanyProjectSetLocationPoint({ lat: 47.5012, lng: 19.0554 }));
  await page.locator('#companyProjectLocationModal button[onclick="myshiftCompanyProjectSaveLocation()"]').click();
  await page.waitForFunction(() => (window.__MYSHIFT_TABLE_UPDATES__ || []).length === 1);
  const state = await page.evaluate(() => ({
    updates: window.__MYSHIFT_TABLE_UPDATES__ || [],
    modalHidden: document.querySelector("#companyProjectLocationModal")?.getAttribute("aria-hidden") === "true",
    status: document.querySelector("#companyProjectLocationStatus")?.textContent
  }));
  assert.equal(state.updates.length, 1);
  assert.equal(state.updates[0].table, "organization_projects");
  assert.deepEqual(state.updates[0].values.address, "Régi cím, Budapest");
  assert.equal(state.updates[0].values.latitude, 47.5012);
  assert.equal(state.updates[0].values.longitude, 19.0554);
  assert.ok(state.updates[0].values.updated_at);
  assert.deepEqual(state.updates[0].filters, [
    ["id", "project-location-existing-01"],
    ["organization_id", "org-existing-project-location-smoke"]
  ]);
  assert.equal(state.modalHidden, true);
  assert.deepEqual(pageErrors, [], "existing project location update must not produce uncaught browser errors");
  await context.close();
});

test("CÉGES owner can search and save a new project's map coordinates", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(() => {
    const makeMap = () => ({
      setView() { return this; },
      invalidateSize() { return this; },
      on() { return this; }
    });
    window.L = {
      map: makeMap,
      tileLayer: () => ({ addTo() { return this; } }),
      marker: () => ({
        addTo() { return this; },
        setLatLng() { return this; },
        off() { return this; },
        on() { return this; }
      }),
      divIcon: options => options
    };
  });
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-company-project-coordinate-access-token",
      refresh_token: "smoke-test-company-project-coordinate-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-company-project-coordinate-owner", email: "coordinate-owner@example.invalid" }
    },
    platformAdmin: false,
    companyMemberships: [{
      organization_id: "org-project-coordinate-smoke",
      user_id: "smoke-company-project-coordinate-owner",
      role: "company_owner",
      status: "active",
      permissions: {},
      work_group_id: null
    }],
    companyOrganizations: [{
      id: "org-project-coordinate-smoke",
      name: "Koordináta teszt",
      work_approval_required: true
    }]
  });
  await page.route("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: "/* Leaflet test double supplied by addInitScript */" })
  );
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  // Stub the geocoder at the Fetch boundary. This keeps the UI integration
  // deterministic across Chromium and WebKit and avoids engine-specific CORS
  // preflight behavior for the external Nominatim service.
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    window.__MYSHIFT_GEOCODE_REQUESTS__ = [];
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input?.url || "";
      if (url.startsWith("https://nominatim.openstreetmap.org/search?")) {
        window.__MYSHIFT_GEOCODE_REQUESTS__.push(url);
        return Promise.resolve(new Response(JSON.stringify([
          { lat: "47.49790", lon: "19.04020", display_name: "Budapest, Hungary" }
        ]), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        }));
      }
      return nativeFetch(input, init);
    };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl + "/apps/ceges/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#company-workspace")?.classList.contains("hidden") === false);
  await page.locator('nav button.mobile-group-toggle[aria-label="Projektek menü"]').click();
  await page.locator('nav button[data-page="projects"]').click();
  await page.waitForFunction(() => document.querySelector("#companyProjectCreatePanel")?.classList.contains("hidden") === false);
  await page.locator('#companyProjectCreateForm button[onclick*="myshiftCompanyProjectOpenLocation"]').click();
  await page.locator("#companyProjectLocationSearch").fill("Budapest, teszt utca 1.");
  await page.locator('#companyProjectLocationModal button[onclick="myshiftCompanyProjectSearchLocation()"]').click();
  await page.waitForFunction(() => document.querySelector("#companyProjectLocationCoordinates")?.textContent === "47.49790, 19.04020");
  await page.locator('#companyProjectLocationModal button[onclick="myshiftCompanyProjectSaveLocation()"]').click();
  const saved = await page.evaluate(() => ({
    latitude: document.querySelector("#companyProjectNewLatitude")?.value,
    longitude: document.querySelector("#companyProjectNewLongitude")?.value,
    address: document.querySelector("#companyProjectNewAddress")?.value,
    modalHidden: document.querySelector("#companyProjectLocationModal")?.getAttribute("aria-hidden") === "true",
    geocodeRequests: window.__MYSHIFT_GEOCODE_REQUESTS__ || []
  }));
  assert.deepEqual(saved, {
    latitude: "47.4979",
    longitude: "19.0402",
    address: "Budapest, teszt utca 1.",
    modalHidden: true,
    geocodeRequests: [
      "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=Budapest%2C%20teszt%20utca%201."
    ]
  });
  assert.deepEqual(pageErrors, [], "project coordinate search and save must not produce uncaught browser errors");
  await context.close();
});


test("KÖZPONTI discards an in-flight invitation overview after the admin session changes", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-central-invitation-old-admin",
      refresh_token: "smoke-test-central-invitation-old-refresh",
      token_type: "bearer",
      user: { id: "smoke-central-invitation-old-admin", email: "old-admin@example.invalid" }
    },
    deferAdminChecks: true,
    adminWorkflow: true,
    deferInvitationOverview: true
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/kozponti/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__?.length === 1);
  await page.evaluate(() => window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__[0]({ data: true, error: null }));
  await page.waitForFunction(() =>
    document.querySelector("#central-admin-panel")?.hidden === false
  );
  await page.locator('[data-central-tab="invitations"]').click();
  await page.waitForFunction(() => window.__MYSHIFT_RESOLVE_INVITATION_OVERVIEWS__?.length === 1);
  await page.evaluate(() => {
    const scenario = window.__MYSHIFT_SUPABASE_SMOKE__;
    scenario.currentAuthUserId = "smoke-central-invitation-new-non-admin";
    const listener = window.__MYSHIFT_AUTH_LISTENERS__?.[0];
    if (!listener) throw new Error("Supabase auth listener was not registered");
    listener("SIGNED_IN", {
      access_token: "smoke-test-central-invitation-new-user",
      refresh_token: "smoke-test-central-invitation-new-refresh",
      token_type: "bearer",
      user: { id: "smoke-central-invitation-new-non-admin", email: "new-user@example.invalid" }
    });
  });
  await page.waitForFunction(() => window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__?.length === 2);
  await page.evaluate(() => window.__MYSHIFT_RESOLVE_ADMIN_CHECKS__[1]({ data: false, error: null }));
  await page.waitForFunction(() =>
    document.querySelector("#central-admin-panel")?.hidden === true &&
    document.querySelector("#central-auth-panel")?.hidden === false
  );
  await page.evaluate(() => window.__MYSHIFT_RESOLVE_INVITATION_OVERVIEWS__[0]({
    data: { users: [{
      public_id: "MY-STALE-INVITE",
      name: "Elavult meghívás-adat",
      email: "stale-invitation@example.invalid",
      invitations: [{
        organization: "Régi admin vállalkozása",
        email: "stale-invitation@example.invalid",
        status: "pending",
        expires_at: "2027-01-01T00:00:00Z"
      }]
    }] },
    error: null
  }));
  await page.waitForTimeout(100);
  const state = await page.evaluate(() => ({
    adminPanelHidden: document.querySelector("#central-admin-panel")?.hidden,
    authPanelVisible: document.querySelector("#central-auth-panel")?.hidden === false,
    invitationList: document.querySelector("#central-invitation-list")?.textContent || "",
    invitationStatus: document.querySelector("#central-invitation-status")?.textContent || ""
  }));
  assert.equal(state.adminPanelHidden, true, "new non-admin session must remain locked out");
  assert.equal(state.authPanelVisible, true, "new session must remain on the authentication panel");
  assert.doesNotMatch(state.invitationList, /Régi admin vállalkozása|stale-invitation@example\.invalid/,
    "stale invitation data must not repopulate the locked workspace");
  assert.doesNotMatch(state.invitationStatus, /1 meghívás betöltve\./,
    "stale invitation response must not show a successful load status");
  assert.deepEqual(pageErrors, [], "stale invitation response must not produce uncaught browser errors");
  await context.close();
});

test("KÖZPONTI invitation cards render untrusted overview fields as text", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-central-invitation-escape-access",
      refresh_token: "smoke-test-central-invitation-escape-refresh",
      token_type: "bearer",
      user: { id: "smoke-central-invitation-escape-admin", email: "escape-admin@example.invalid" }
    },
    platformAdmin: true,
    adminWorkflow: true,
    platformUsersOverview: {
      users: [{
        public_id: "MY-XSS-01",
        name: '<script>window.__MYSHIFT_XSS__=true</script>',
        email: "worker@example.invalid",
        invitations: [{
          organization: '<img src=x onerror="window.__MYSHIFT_XSS__=true">',
          email: '<svg onload="window.__MYSHIFT_XSS__=true">attacker@example.invalid</svg>',
          invitedUser: '<script>window.__MYSHIFT_XSS__=true</script>',
          status: "pending",
          expires_at: "2027-01-01T00:00:00Z"
        }]
      }]
    }
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/kozponti/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#central-admin-panel")?.hidden === false);
  await page.locator('[data-central-tab="invitations"]').click();
  await page.waitForFunction(() => document.querySelector("#central-invitation-list")?.textContent.includes("attacker@example.invalid"));
  const rendered = await page.evaluate(() => ({
    html: document.querySelector("#central-invitation-list")?.innerHTML || "",
    text: document.querySelector("#central-invitation-list")?.textContent || "",
    injected: window.__MYSHIFT_XSS__ === true,
    imageCount: document.querySelectorAll("#central-invitation-list img").length,
    svgCount: document.querySelectorAll("#central-invitation-list svg").length,
    scriptCount: document.querySelectorAll("#central-invitation-list script").length
  }));
  assert.match(rendered.text, /<img src=x onerror=/, "organization payload must remain literal text");
  assert.match(rendered.text, /<svg onload=/, "email payload must remain literal text");
  assert.match(rendered.text, /<script>window\.__MYSHIFT_XSS__=true<\/script>/, "invited-user payload must remain literal text");
  assert.equal(rendered.injected, false, "untrusted invitation fields must not execute");
  assert.equal(rendered.imageCount, 0, "untrusted organization text must not create an image element");
  assert.equal(rendered.svgCount, 0, "untrusted email text must not create an SVG element");
  assert.equal(rendered.scriptCount, 0, "untrusted invited-user text must not create a script element");
  assert.deepEqual(pageErrors, [], "untrusted invitation fields must not cause browser errors");
  await context.close();
});

test("KÖZPONTI platform-admin lists apply company, account, role and invitation filters", async () => {
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  await page.addInitScript(value => {
    window.__MYSHIFT_SUPABASE_SMOKE__ = value;
  }, {
    session: {
      access_token: "smoke-test-central-filters-access-token",
      refresh_token: "smoke-test-central-filters-refresh-token",
      token_type: "bearer",
      user: { id: "smoke-central-filter-admin", email: "filter-admin@example.invalid" }
    },
    platformAdmin: true,
    adminWorkflow: true
  });
  await page.route("https://unpkg.com/@supabase/supabase-js@2**", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: supabaseBrowserStub })
  );
  await page.goto(baseUrl + "/apps/kozponti/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#central-admin-panel")?.hidden === false);

  await page.locator('[data-central-tab="companies"]').click();
  await page.waitForFunction(() => document.querySelector("#central-company-list")?.textContent.includes("Teszt Vállalkozás"));
  await page.locator("#central-company-filter").selectOption("inactive");
  assert.equal(await page.locator(".central-company").first().isVisible(), false);
  await page.locator("#central-company-filter").selectOption("active");
  assert.equal(await page.locator(".central-company").first().isVisible(), true);
  await page.locator("#central-company-filter").selectOption("invites");
  assert.equal(await page.locator(".central-company").first().isVisible(), true);

  await page.locator('[data-central-tab="users"]').click();
  await page.waitForFunction(() => document.querySelector("#central-user-list")?.textContent.includes("Teszt Dolgozó"));
  await page.locator("#central-user-status-filter").selectOption("suspended");
  assert.equal(await page.locator(".central-user-card").first().isVisible(), false);
  await page.locator("#central-user-status-filter").selectOption("active");
  assert.equal(await page.locator(".central-user-card").first().isVisible(), true);
  await page.locator("#central-user-role-filter").selectOption({ label: "worker" });
  assert.equal(await page.locator(".central-user-card").first().isVisible(), true);

  await page.locator('[data-central-tab="invitations"]').click();
  await page.waitForFunction(() => document.querySelector("#central-invitation-list")?.textContent.includes("Teszt Vállalkozás"));
  await page.locator("#central-invitation-filter").selectOption("expired");
  assert.equal(await page.locator(".central-invitation-card").first().isVisible(), false);
  await page.locator("#central-invitation-filter").selectOption("pending");
  assert.equal(await page.locator(".central-invitation-card").first().isVisible(), true);
  assert.deepEqual(pageErrors, [], "central admin list filters must not produce uncaught browser errors");
  await context.close();
});
