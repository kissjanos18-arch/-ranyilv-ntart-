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

    // Keep company history intact. Soft-deleting the Auth user preserves the
    // auth.users row and therefore all historical foreign-key references.
    // Current access is removed separately: suspend every active company
    // membership and remove only current project-assignment links.
    const { error: suspendMembershipsError } = await admin
      .from("organization_members")
      .update({ status: "suspended" })
      .eq("user_id", userData.user.id)
      .eq("status", "active");
    if (suspendMembershipsError) throw suspendMembershipsError;

    const { error: removeProjectAssignmentsError } = await admin
      .from("organization_project_members")
      .delete()
      .eq("user_id", userData.user.id);
    if (removeProjectAssignmentsError) throw removeProjectAssignmentsError;

    // Revoke refresh tokens after removing current company access. Soft deletion
    // below also marks the Auth account deleted; the PostgREST pre-request gate
    // rejects any already-issued JWT that is still presented.
    const { error: revokeError } = await admin.auth.admin.signOut(token, "global");
    if (revokeError) throw revokeError;

    // Soft-delete the Auth user: deleted_at disables the account while keeping
    // auth.users and company-history foreign keys intact. This is intentional;
    // a hard delete here would cascade-delete memberships, work entries, shifts,
    // payroll rows, driving records and GPS points.
    const { error: accountDeleteError } = await admin.auth.admin.deleteUser(userData.user.id, true);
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
