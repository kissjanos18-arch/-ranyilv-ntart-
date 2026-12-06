import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://kissjanos18-arch.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Vary": "Origin",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = req.headers.get("Authorization");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "A központi fiókkezelés szerveroldali beállítása hiányos." }, 500);
  }
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Bejelentkezés szükséges." }, 401);

  try {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const token = authorization.slice(7);
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    const actor = authData.user;
    if (authError || !actor) return json({ error: "Érvénytelen bejelentkezés." }, 401);

    // This RPC is intentionally made with the caller JWT. The global PostgREST
    // pre-request gate rejects a suspended caller even if their access JWT is unexpired.
    const { data: isPlatformAdmin, error: permissionError } =
      await userClient.rpc("myshift_is_platform_admin");
    if (permissionError || isPlatformAdmin !== true) {
      return json({ error: "Ehhez a művelethez aktív MYSHIFT platformfőadmin-jogosultság szükséges." }, 403);
    }

    const body = await req.json();
    const publicId = String(body?.public_id || "").trim().toUpperCase();
    const action = String(body?.action || "");
    if (!/^MY-[A-Z0-9-]{1,24}$/.test(publicId) || !["suspend", "restore"].includes(action)) {
      return json({ error: "Érvénytelen felhasználó-azonosító vagy művelet." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: mapping, error: mappingError } = await admin
      .from("myshift_platform_user_ids")
      .select("user_id,public_id")
      .eq("public_id", publicId)
      .maybeSingle();
    if (mappingError || !mapping?.user_id) return json({ error: "A felhasználói azonosító nem található." }, 404);

    const targetUserId = mapping.user_id as string;
    if (targetUserId === actor.id) {
      return json({ error: "A saját platformfőadmin-fiókodat nem függesztheted fel." }, 403);
    }

    const { data: protectedAdmin, error: protectedAdminError } = await admin
      .from("myshift_platform_admins")
      .select("user_id")
      .eq("user_id", targetUserId)
      .maybeSingle();
    if (protectedAdminError) return json({ error: "A célfiók jogosultságát nem sikerült ellenőrizni." }, 500);
    if (protectedAdmin) {
      return json({ error: "Platformfőadmin-fiók nem függeszthető fel ezzel a művelettel." }, 403);
    }

    const { data: targetResult, error: targetError } = await admin.auth.admin.getUserById(targetUserId);
    const target = targetResult?.user;
    if (targetError || !target || target.deleted_at) {
      return json({ error: "A célfiók nem található vagy már törölt." }, 404);
    }

    const previousBan = target.banned_until || null;
    const wasSuspended = !!previousBan && new Date(previousBan).getTime() > Date.now();
    const { data: latestAudit, error: latestAuditError } = await admin
      .from("myshift_platform_audit_log")
      .select("operation,changed_at,new_data")
      .eq("target_user_id", targetUserId)
      .in("operation", ["platform_user_suspended", "platform_user_restored"])
      .order("changed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latestAuditError) return json({ error: "A fiók korábbi adminisztrációs állapotát nem sikerült ellenőrizni." }, 500);

    // Never clear a ban that was not created by this platform suspension workflow.
    const auditedBanUntil = latestAudit?.new_data?.banned_until || null;
    const platformSuspended = latestAudit?.operation === "platform_user_suspended"
      && !!auditedBanUntil
      && !!previousBan
      && new Date(auditedBanUntil).getTime() === new Date(previousBan).getTime();
    if (action === "suspend" && wasSuspended && !platformSuspended) {
      return json({ error: "A fiók már más okból tiltott. Ezt a tiltást a MYSHIFT nem írhatja felül." }, 409);
    }
    if (action === "restore" && !platformSuspended && wasSuspended) {
      return json({ error: "A fiók nem MYSHIFT-platformfelfüggesztés miatt tiltott, ezért itt nem állítható vissza." }, 409);
    }
    if ((action === "suspend" && platformSuspended && wasSuspended) ||
        (action === "restore" && !wasSuspended && latestAudit?.operation === "platform_user_restored")) {
      return json({ success: true, unchanged: true, public_id: publicId });
    }

    const banDuration = action === "suspend" ? "876000h" : "none";
    const { data: updated, error: updateError } = await admin.auth.admin.updateUserById(
      targetUserId,
      { ban_duration: banDuration },
    );
    if (updateError || !updated?.user) {
      return json({ error: "A fiók állapotát nem sikerült módosítani: " + (updateError?.message || "Ismeretlen Auth-hiba.") }, 502);
    }

    const operation = action === "suspend" ? "platform_user_suspended" : "platform_user_restored";
    const { error: auditError } = await admin.from("myshift_platform_audit_log").insert({
      actor_user_id: actor.id,
      target_user_id: targetUserId,
      operation,
      old_data: { public_id: publicId, banned_until: previousBan },
      new_data: {
        public_id: publicId,
        account_status: action === "suspend" ? "suspended" : "active",
        banned_until: updated.user.banned_until || null,
      },
    });

    if (auditError) {
      // Keep the action and its audit trail consistent if the append-only audit insert fails.
      const rollbackDuration = previousBan && new Date(previousBan).getTime() > Date.now()
        ? Math.max(1, Math.ceil((new Date(previousBan).getTime() - Date.now()) / 3600000)) + "h"
        : "none";
      const { error: rollbackError } = await admin.auth.admin.updateUserById(targetUserId, { ban_duration: rollbackDuration });
      if (rollbackError) {
        console.error("MYSHIFT platform account audit rollback failed:", rollbackError);
        return json({ error: "A naplózás és az automatikus visszaállítás sem sikerült. A fiók állapotát az adminisztrátori naplóban és a felhasználói listában azonnal ellenőrizni kell." }, 500);
      }
      return json({ error: "A művelet naplózása nem sikerült; a fiók korábbi állapotát visszaállítottuk." }, 500);
    }

    return json({
      success: true,
      public_id: publicId,
      account_status: action === "suspend" ? "suspended" : "active",
    });
  } catch (error) {
    console.error("MYSHIFT platform account management error:", error);
    return json({ error: "A központi fiókkezelés nem sikerült." }, 500);
  }
});
