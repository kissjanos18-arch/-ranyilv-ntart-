import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { restoreDeletionGateAfterFailure } from "./rollback.ts";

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

    // Close the Auth gate before touching company memberships. Invitation acceptance
    // locks auth.users in its transaction, so this ban serializes with acceptance:
    // either acceptance commits first and is then suspended below, or the ban wins
    // and the invitation RPC rejects the account before creating/reactivating membership.
    const { error: deletionGateError } = await admin.auth.admin.updateUserById(userData.user.id, {
      ban_duration: "876000h",
    });
    if (deletionGateError) throw deletionGateError;

    const restoreAccountBanAfterFailure = async () => {
      const { error } = await admin.auth.admin.updateUserById(userData.user.id, {
        ban_duration: "none",
      });
      if (error) {
        console.error("MYSHIFT account deletion Auth-gate rollback failed:", error);
        throw error;
      }
    };

    // Keep company history intact. Soft deletion retains the Auth user row;
    // the historical user_id values remain available for joins and attribution.
    // Record exactly which active memberships this request suspends so a failed
    // Auth operation can restore only those rows, without reactivating older
    // suspensions made by a company administrator.
    const { data: suspendedMemberships, error: suspendMembershipsError } = await admin
      .from("organization_members")
      .update({ status: "suspended" })
      .eq("user_id", userData.user.id)
      .eq("status", "active")
      .select("id");
    if (suspendMembershipsError) {
      await restoreAccountBanAfterFailure();
      throw suspendMembershipsError;
    }

    const suspendedMembershipIds = (suspendedMemberships ?? []).map((membership) => membership.id);

    const restoreMembershipsAfterFailure = async () => {
      if (suspendedMembershipIds.length === 0) return;
      const { error } = await admin
        .from("organization_members")
        .update({ status: "active" })
        .in("id", suspendedMembershipIds)
        .eq("status", "suspended");
      if (error) {
        console.error("MYSHIFT account deletion membership rollback failed:", error);
        throw error;
      }
    };

    const restoreAfterDeletionFailure = async () =>
      restoreDeletionGateAfterFailure(restoreMembershipsAfterFailure, restoreAccountBanAfterFailure);

    // If token revocation fails, restore the memberships changed by this request.
    const { error: revokeError } = await admin.auth.admin.signOut(token, "global");
    if (revokeError) {
      await restoreAfterDeletionFailure();
      throw revokeError;
    }

    // Soft-delete the Auth user. If it fails, restore only the memberships
    // suspended above; the revoked session can be recreated by signing in again.
    const { error: accountDeleteError } = await admin.auth.admin.deleteUser(userData.user.id, true);
    if (accountDeleteError) {
      await restoreAfterDeletionFailure();
      throw accountDeleteError;
    }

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
