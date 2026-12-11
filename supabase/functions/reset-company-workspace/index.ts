const corsHeaders = {
  "Access-Control-Allow-Origin": "https://kissjanos18-arch.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

// Company-wide data deletion has not been approved. Keep this endpoint inert:
// selecting or opening a company workspace must never erase operational records.
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ code: "method-not-allowed" }, 405);
  return json({
    code: "company-reset-disabled",
    status: "disabled",
    reset_performed: false,
    message: "A céges adatok automatikus törlése nincs engedélyezve.",
  }, 410);
});
