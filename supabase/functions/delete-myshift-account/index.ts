import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://kissjanos18-arch.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = req.headers.get("Authorization");

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "A szerveroldali törlési funkció nincs teljesen konfigurálva." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  if (!authorization?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Bejelentkezés szükséges." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const token = authorization.slice("Bearer ".length);
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);

    if (userError || !userData.user) {
      return new Response(JSON.stringify({ error: "A munkamenet érvénytelen vagy lejárt. Jelentkezz be újra." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // This function uses service_role for protected deletion operations, so it
    // must independently reject an account that was suspended after its JWT was issued.
    const { data: currentAuthData, error: currentAuthError } =
      await admin.auth.admin.getUserById(userData.user.id);
    if (currentAuthError || !currentAuthData?.user) {
      return new Response(JSON.stringify({ error: "A felhasználói fiók nem található." }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Service-role deletion operations bypass the PostgREST pre-request gate.
    // Reject deleted accounts explicitly, as well as currently suspended accounts.
    if (currentAuthData.user.deleted_at) {
      return new Response(JSON.stringify({ error: "A törölt MYSHIFT-fiók nem indíthat fióktörlést." }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const bannedUntil = currentAuthData.user.banned_until;
    if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
      return new Response(JSON.stringify({ error: "A felfüggesztett MYSHIFT-fiók nem indíthat fióktörlést." }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Never allow the final platform administrator to delete their own account.
    const { data: platformAdmin, error: platformAdminError } = await admin
      .from("myshift_platform_admins")
      .select("user_id")
      .eq("user_id", userData.user.id)
      .maybeSingle();
    if (platformAdminError) throw platformAdminError;
    if (platformAdmin) {
      const { count: otherPlatformAdmins, error: countError } = await admin
        .from("myshift_platform_admins")
        .select("user_id", { count: "exact", head: true })
        .neq("user_id", userData.user.id);
      if (countError) throw countError;
      if ((otherPlatformAdmins ?? 0) < 1) {
        return new Response(JSON.stringify({
          error: "A fiók nem törölhető, mert ez az egyetlen MYSHIFT platformfőadmin-fiók. Előbb egy másik platformfőadmin hozzáférését kell biztosítani."
        }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Protected leadership memberships are blocked by a database DELETE trigger.
    // Check them before touching any auth session so the user is not logged out
    // when the account deletion would be rejected.
    const { data: memberships, error: membershipsError } = await admin
      .from("organization_members")
      .select("id, organization_id, role, permissions")
      .eq("user_id", userData.user.id);
    if (membershipsError) throw membershipsError;

    const protectedMemberships = (memberships ?? []).filter((membership) =>
      ["admin", "company_admin", "company_owner"].includes(membership.role) ||
      String(membership.permissions?.company_owner ?? "false") === "true"
    );

    if (protectedMemberships.length > 0) {
      return new Response(JSON.stringify({
        error: "A fiók védett céges vezetői tagsághoz tartozik. A törlés előtt a MYSHIFT platformfőadminnak át kell adnia vagy el kell távolítania ezeket a vezetői jogosultságokat. A fiók és a munkamenetek változatlanok maradtak."
      }), {
        status: 409,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check restrictive audit/ownership references before attempting deletion.
    // These records must be transferred or otherwise handled by the company first;
    // never remove company history implicitly as part of personal account deletion.
    const deletionReferences = [
      ["organization_drive_sessions", "created_by"],
      ["organization_drives", "created_by"],
      ["organization_invitations", "invited_by"],
      ["organization_job_files", "uploaded_by"],
      ["organization_job_folders", "created_by"],
      ["organization_payroll_monthly_adjustments", "updated_by"],
      ["organization_payroll_settings", "updated_by"],
      ["organization_projects", "created_by"],
      ["organization_vehicles", "created_by"],
      ["organization_work_entry_edit_requests", "requested_by"],
      ["organization_work_entry_edit_requests", "reviewed_by"],
      ["organization_work_groups", "created_by"],
      ["organization_work_entries", "created_by"],
      ["organization_work_entries", "approved_by"],
      ["organizations", "created_by"],
    ] as const;

    const referenceChecks = await Promise.all(
      deletionReferences.map(async ([table, column]) => {
        const { count, error } = await admin
          .from(table)
          .select("id", { count: "exact", head: true })
          .eq(column, userData.user.id);
        if (error) throw error;
        return count ?? 0;
      }),
    );

    if (referenceChecks.some((count) => count > 0)) {
      return new Response(JSON.stringify({
        error: "A fiók még céges rekordokhoz kapcsolódik (például cég vagy projekt létrehozójaként, meghívó küldőjeként, béradat módosítójaként vagy jóváhagyóként). A törlés előtt ezeket a kapcsolatokat a céges adminisztrációban rendezni vagy átadni kell. Céges adat nem törlődött."
      }), {
        status: 409,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Revoke refresh tokens only after all known deterministic blockers have
    // passed. This prevents the known protected-membership/FK cases from logging
    // the user out before returning a 409 response.
    // Supabase access JWTs already issued can remain valid until exp; this
    // revocation invalidates refresh sessions, not already-issued access JWTs.
    const { error: revokeError } = await admin.auth.admin.signOut(token, "global");
    if (revokeError) throw revokeError;

    // Delete the Auth user; Auth-owned sessions are removed with the user.
    // A rare concurrent database reference can still reject deletion after
    // revocation, so full atomicity requires a future transactional design.
    // A felhasználó törlése a myshift_user_data.user_id idegen kulcsán
    // beállított ON DELETE CASCADE miatt a felhőrekordot is eltávolítja.
    const { error: accountDeleteError } = await admin.auth.admin.deleteUser(userData.user.id);
    if (accountDeleteError) throw accountDeleteError;

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("MYSHIFT account deletion failed:", error);
    return new Response(JSON.stringify({ error: "A fiók törlése nem fejeződött be. Kérjük, próbáld újra később." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
