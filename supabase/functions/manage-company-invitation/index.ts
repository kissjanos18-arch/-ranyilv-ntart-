import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  // Restrict browser access to the published MYSHIFT origin; JWT authorization remains mandatory.
  "Access-Control-Allow-Origin": "https://kissjanos18-arch.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Vary": "Origin",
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
    // Invitation acceptance uses service_role RPCs; verify the actor's current
    // Auth ban state explicitly so an already-issued JWT cannot bypass suspension.
    const { data: currentAuthData, error: currentAuthError } =
      await admin.auth.admin.getUserById(actor.id);
    if (currentAuthError || !currentAuthData?.user) {
      return json({ error: "A felhasználói fiók nem található." }, 404);
    }
    // Service-role invitation RPCs bypass the PostgREST pre-request gate.
    // Re-check both global account states here, including soft-deleted Auth users.
    if (currentAuthData.user.deleted_at) {
      return json({ error: "A törölt MYSHIFT-fiók nem használhat meghívásokat." }, 403);
    }
    const bannedUntil = currentAuthData.user.banned_until;
    if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
      return json({ error: "A felfüggesztett MYSHIFT-fiók nem használhat meghívásokat." }, 403);
    }
    const body = await req.json();
    const action = String(body?.action || "");

    if (action === "invite") {
      const organizationId = String(body.organization_id || "");
      const email = String(body.email || "").trim().toLowerCase();
      const role = String(body.role || "worker");
      if (!organizationId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Adj meg érvényes e-mail-címet." }, 400);
      if (!(ALLOWED_COMPANY_ROLES as readonly string[]).includes(role)) return json({ error: "Ez a szerepkör nem hívható meg." }, 400);
      if (role === "company_owner" || role === "company_admin") {
        const { data: isPlatformAdmin, error: platformAdminError } = await userClient.rpc("myshift_is_platform_admin");
        if (platformAdminError || isPlatformAdmin !== true) {
          return json({ error: "Céges rendszergazdai vagy Cégvezetői meghívást kizárólag a MYSHIFT platformfőadmin küldhet." }, 403);
        }
      }

      // Privileged company roles are handled only by the platform admin.
      // Other company roles may be invited by an active company administrator.
      if (role !== "company_owner" && role !== "company_admin") {
        const { data: membership, error: membershipError } = await userClient
          .from("organization_members").select("id,role,permissions")
          .eq("organization_id", organizationId).eq("user_id", actor.id)
          .eq("status", "active").maybeSingle();
        const canManageInvitations = !!membership && (
          ["admin", "company_admin", "company_owner"].includes(membership.role)
          || membership.permissions?.company_owner === true
        );
        if (membershipError || !canManageInvitations) return json({ error: "Csak aktív Céges rendszergazda vagy Cégvezető küldhet meghívót." }, 403);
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

      // Membership creation and invitation consumption happen in one DB transaction.
      // This prevents double acceptance and orphaned active memberships.
      const { data: acceptance, error: acceptanceError } = await admin.rpc("myshift_accept_company_invitation", {
        p_invitation_id: invitation.id,
        p_user_id: actor.id,
        p_email: actor.email,
      });
      if (acceptanceError || !acceptance?.success) {
        const message = acceptanceError?.code === "23505"
          ? "Ehhez a vállalkozáshoz már létezik tagság, vagy a meghívót már felhasználták."
          : acceptanceError?.message || "A meghívás elfogadása nem sikerült.";
        return json({ error: message }, acceptanceError?.code === "42501" ? 403 : acceptanceError?.code === "P0002" ? 404 : 409);
      }
      return json({
        success: true,
        already_accepted: acceptance.already_accepted === true,
        organization_id: acceptance.organization_id,
      });
    }

    return json({ error: "Ismeretlen művelet." }, 400);
  } catch (error) {
    console.error("MYSHIFT company invitation error:", error);
    return json({ error: "A meghívás feldolgozása nem sikerült." }, 500);
  }
});
