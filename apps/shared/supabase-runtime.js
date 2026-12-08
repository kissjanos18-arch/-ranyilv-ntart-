/*
 * MYSHIFT shared browser runtime
 * Shared by SAJÁT, CÉGES and KÖZPONTI PWA entry points.
 * This module owns only cross-app infrastructure; it does not read or write
 * personal work records, company records, or platform-admin data.
 */
(function (global) {
  "use strict";

  const SUPABASE_URL = "https://xhyhubjhpcnhnolbeguj.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_fiRS2YdOZ3ikm0UwNuVCeA_vsg_w4iJ";

  function getSupabaseClient() {
    if (global.__MYSHIFT_SHARED_SUPABASE__) return global.__MYSHIFT_SHARED_SUPABASE__;
    if (!global.supabase || typeof global.supabase.createClient !== "function") {
      throw new Error("A Supabase klienskönyvtár nem töltődött be.");
    }
    // Keep the default supabase-js auth storage key so the three PWAs can
    // reuse the same authenticated session on the same browser profile.
    const client = global.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    Object.defineProperty(global, "__MYSHIFT_SHARED_SUPABASE__", {
      value: client,
      configurable: false,
      enumerable: false,
      writable: false
    });
    return client;
  }

  async function fetchAllRows(queryFactory, pageSize) {
    if (typeof queryFactory !== "function") throw new TypeError("A queryFactory függvény kötelező.");
    const size = Number.isInteger(pageSize) && pageSize > 0 && pageSize <= 1000 ? pageSize : 1000;
    const rows = [];
    for (let from = 0; ; from += size) {
      const result = await queryFactory().range(from, from + size - 1);
      if (result.error) return { data: null, error: result.error };
      const page = Array.isArray(result.data) ? result.data : [];
      rows.push(...page);
      if (page.length < size) break;
    }
    return { data: rows, error: null };
  }

  async function checkPlatformAdmin(client) {
    const supabase = client || getSupabaseClient();
    const result = await supabase.rpc("myshift_is_platform_admin");
    if (result.error) throw result.error;
    return result.data === true;
  }

  function subscribeAuth(client, callback) {
    if (typeof callback !== "function") throw new TypeError("Az auth callback függvény kötelező.");
    return (client || getSupabaseClient()).auth.onAuthStateChange(callback);
  }

  global.MYSHIFT_SHARED_RUNTIME = Object.freeze({
    version: "1.0.0",
    getSupabaseClient,
    fetchAllRows,
    checkPlatformAdmin,
    subscribeAuth
  });
})(window);
