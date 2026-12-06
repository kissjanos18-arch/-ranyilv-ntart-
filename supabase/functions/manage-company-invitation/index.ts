import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  // The function still requires a valid Supabase Bearer token; CORS only controls browser access.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_COMPANY_ROLES = ["worker", "group_leader", "office_admin", "company_admin", "company_owner"] as const;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = req.headers.get("Authorization");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: "A meghívási funkció szerveroldali beállítása hiányos." }, 500);
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Bejelentkezés szükséges." }, 401);

  try {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const token = authorization.slice(7);
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    const actor = authData.user;
    if (authError || !actor?.email) return json({ error: "Érvénytelen bejelentkezés." }, 401);

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json();
    const action = String(body?.action || "");

    if (action === "invite") {
      const organizationId = String(body.organization_id || "");
      const email = String(body.email || "").trim().toLowerCase();
      const role = String(body.role || "worker");
      if (!organizationId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Adj meg érvényes e-mail-címet." }, 400);
      if (!(ALLOWED_COMPANY_ROLES as readonly string[]).includes(role)) return json({ error: "Ez a szerepkör nem hívható meg." }, 400);
      if (role === "company_owner") {
        const { data: isPlatformAdmin, error: platformAdminError } = await userClient.rpc("myshift_is_platform_admin");
        if (platformAdminError || isPlatformAdmin !== true) return json({ error: "Cégvezetői meghívást kizárólag a MYSHIFT platformfőadmin küldhet." }, 403);
      }

      // A company_owner invitation is a platform-admin-only operation.
      // It must not additionally require the inviter to hold an organization admin role:
      // the database RPC independently verifies platform-admin status for this role.
      if (role !== "company_owner") {
        const { data: membership, error: membershipError } = await userClient
          .from("organization_members").select("id")
          .eq("organization_id", organizationId).eq("user_id", actor.id)
          .in("role", ["admin", "company_admin"]).eq("status", "active").maybeSingle();
        if (membershipError || !membership) return json({ error: "Csak aktív Céges rendszergazda küldhet meghívót." }, 403);
      }

      // Do not disclose whether the address already has an account or membership.
      const rawToken = Array.from(crypto.getRandomValues(new Uint8Array(32))).map((b) => b.toString(16).padStart(2, "0")).join("");
      const tokenHash = await sha256(rawToken);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const { data: invitationId, error: insertError } = await admin.rpc("myshift_create_company_invitation", {
        p_organization_id: organizationId,
        p_email: email,
        p_role: role,
        p_token_hash: tokenHash,
        p_invited_by: actor.id,
        p_expires_at: expiresAt,
      });
      if (insertError || !invitationId) {
        const message = insertError?.code === "23505"
          ? "Ehhez az e-mail-címhez már van érvényes, függő meghívó ebben a cégben. Új meghívó előtt a régit vissza kell vonni vagy meg kell várni a lejáratát."
          : "A meghívás mentése nem sikerült: " + (insertError?.message || "Ismeretlen adatbázishiba.");
        return json({ error: message }, insertError?.code === "23505" ? 409 : 400);
      }
      const invitation = { id: invitationId };

      const redirectTo = "https://kissjanos18-arch.github.io/-ranyilv-ntart-/?company_invite=" + rawToken;
      const { error: mailError } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { myshift_company_invitation_id: invitation.id },
        redirectTo,
      });
      if (mailError) {
        await admin.from("organization_invitations").delete().eq("id", invitation.id);
        return json({ error: "A meghívó e-mailt nem sikerült elküldeni. Ellenőrizd a Supabase Auth e-mail-beállításait. " + mailError.message }, 400);
      }
      return json({ success: true, expires_at: expiresAt });
    }

    if (action === "accept") {
      const rawToken = String(body.token || "");
      const invitationId = String(body.invitation_id || "");
      if (!/^[a-f0-9]{64}$/i.test(rawToken) && !/^[0-9a-f-]{36}$/i.test(invitationId)) return json({ error: "A meghívó hivatkozása érvénytelen." }, 400);
      if (!actor.email_confirmed_at) return json({ error: "A meghívás elfogadásához előbb igazold az e-mail-címedet." }, 403);
      let invitationQuery = admin.from("organization_invitations")
        .select("id,organization_id,email,role,expires_at,accepted_at,revoked_at");
      invitationQuery = /^[a-f0-9]{64}$/i.test(rawToken)
        ? invitationQuery.eq("token_hash", await sha256(rawToken))
        : invitationQuery.eq("id", invitationId);
      const { data: invitation, error: invitationError } = await invitationQuery.maybeSingle();
      if (invitationError || !invitation) return json({ error: "A meghívó nem található vagy már nem érvényes." }, 404);
      if (invitation.email.toLowerCase() !== actor.email.toLowerCase()) return json({ error: "A meghívó másik e-mail-címhez szól." }, 403);
      if (!(ALLOWED_COMPANY_ROLES as readonly string[]).includes(invitation.role)) return json({ error: "A meghívóban szereplő céges szerepkör már nem engedélyezett." }, 400);
      if (invitation.revoked_at || new Date(invitation.expires_at).getTime() < Date.now()) return json({ error: "A meghívó lejárt vagy visszavonták." }, 410);

      const { data: existingMembership, error: existingMembershipError } = await admin.from("organization_members")
        .select("id,status,role").eq("organization_id", invitation.organization_id).eq("user_id", actor.id).maybeSingle();
      if (existingMembershipError) return json({ error: "A meglévő céges tagság ellenőrzése nem sikerült." }, 500);
      if (invitation.accepted_at) {
        if (existingMembership) return json({ success: true, already_accepted: true, organization_id: invitation.organization_id });
        return json({ error: "A meghívót már elfogadták, de a céges tagság nem található. Kérjük, jelezd az Adminnak." }, 409);
      }
      // An invitation must never silently reactivate an inactive member or overwrite
      // an existing role. Role/status changes have their own guarded admin workflow.
      if (existingMembership) {
        return json({
          error: existingMembership.status === "active"
            ? "Már tagja vagy ennek a vállalkozásnak. A meghívó nem módosítja a meglévő szerepkörödet."
            : "Ehhez a vállalkozáshoz már van inaktív tagságod. A meghívó nem aktiválhatja újra; kérd a cég adminisztrátorának segítségét.",
        }, 409);
      }
      const { error: memberError } = await admin.from("organization_members").insert({
        organization_id: invitation.organization_id, user_id: actor.id, role: invitation.role,
        status: "active", permissions: {},
      });
      if (memberError) return json({ error: "A céges tagság létrehozása nem sikerült: " + memberError.message }, 400);
      const { error: updateError } = await admin.from("organization_invitations")
        .update({ accepted_at: new Date().toISOString() }).eq("id", invitation.id);
      if (updateError) return json({ error: "A tagság létrejött, de a meghívó lezárása nem sikerült. Kérjük, jelezd az Adminnak." }, 500);
      return json({ success: true, organization_id: invitation.organization_id });
    }

    return json({ error: "Ismeretlen művelet." }, 400);
  } catch (error) {
    console.error("MYSHIFT company invitation error:", error);
    return json({ error: "A meghívás feldolgozása nem sikerült." }, 500);
  }
});
