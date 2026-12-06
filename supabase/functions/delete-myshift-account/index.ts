import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://kissjanos18-arch.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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
