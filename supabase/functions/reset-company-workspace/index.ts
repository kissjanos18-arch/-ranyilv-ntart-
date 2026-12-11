import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  COMPANY_CLEAN_START_AUDIT_TABLES,
  COMPANY_CLEAN_START_DELETE_TABLES,
  COMPANY_CLEAN_START_MARKER_TABLE,
  assertCompanyJobFilePath,
  companyCleanStartMarkerId,
  isCompanyCleanStartBaseProject,
  isCompanyCleanStartManager,
  listCompanyJobFileStoragePaths,
  removeCompanyJobFileStoragePaths,
} from "./core.js";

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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JOB_FILE_BUCKET = "myshift-job-files";
const STALE_RUNNING_MS = 5 * 60 * 1000;

async function countRows(admin: any, table: string, organizationId: string) {
  const { count, error } = await admin.from(table).select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId);
  if (error) throw error;
  return Number(count || 0);
}

async function readAllJobFileMetadata(admin: any, organizationId: string) {
  const rows: Array<{ id: string; storage_path: string }> = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.from("organization_job_files")
      .select("id,storage_path").eq("organization_id", organizationId)
      .order("id", { ascending: true }).range(offset, offset + 999);
    if (error) throw error;
    const page = data || [];
    for (const row of page) assertCompanyJobFilePath(organizationId, row.storage_path);
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

async function claimCleanStart(admin: any, organizationId: string, actorId: string) {
  const markerId = await companyCleanStartMarkerId(organizationId);
  const { data: existing, error: readError } = await admin.from("organization_audit_log")
    .select("id,organization_id,table_name,record_id,operation,changed_at")
    .eq("id", markerId).maybeSingle();
  if (readError) throw readError;
  if (existing && (existing.table_name !== COMPANY_CLEAN_START_MARKER_TABLE || existing.organization_id !== organizationId)) {
    throw new Error("A tisztaindítás-jelölő azonosítóütközés miatt nem használható.");
  }
  if (existing?.operation === "complete") return { status: "already-complete" as const, markerId };
  if (existing?.operation === "running") {
    const age = Date.now() - new Date(existing.changed_at).getTime();
    if (Number.isFinite(age) && age < STALE_RUNNING_MS) return { status: "in-progress" as const, markerId };
  }
  if (existing) {
    const { data: claimed, error } = await admin.from("organization_audit_log").update({
      actor_user_id: actorId,
      operation: "running",
      old_data: null,
      new_data: { version: 1, status: "running" },
      changed_at: new Date().toISOString(),
    }).eq("id", markerId).eq("operation", existing.operation).eq("changed_at", existing.changed_at)
      .select("id").maybeSingle();
    if (error) throw error;
    return claimed ? { status: "claimed" as const, markerId } : { status: "in-progress" as const, markerId };
  }
  const { error: insertError } = await admin.from("organization_audit_log").insert({
    id: markerId,
    organization_id: organizationId,
    actor_user_id: actorId,
    table_name: COMPANY_CLEAN_START_MARKER_TABLE,
    record_id: organizationId,
    operation: "running",
    old_data: null,
    new_data: { version: 1, status: "running" },
  });
  if (!insertError) return { status: "claimed" as const, markerId };
  if (insertError.code === "23505") return { status: "in-progress" as const, markerId };
  throw insertError;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ code: "method-not-allowed", error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = req.headers.get("Authorization");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ code: "server-not-configured", error: "A céges tisztaindítás szerveroldali beállítása hiányos." }, 500);
  }
  if (!authorization?.startsWith("Bearer ")) return json({ code: "auth-required", error: "Bejelentkezés szükséges." }, 401);

  try {
    const body = await req.json();
    const organizationId = String(body?.organization_id || "");
    if (!UUID.test(organizationId)) return json({ code: "invalid-organization", error: "Érvénytelen céges munkaterület." }, 400);

    const token = authorization.slice(7);
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    const actor = authData.user;
    if (authError || !actor?.id) return json({ code: "invalid-session", error: "Érvénytelen vagy lejárt bejelentkezés." }, 401);

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: currentAuthData, error: currentAuthError } = await admin.auth.admin.getUserById(actor.id);
    if (currentAuthError || !currentAuthData?.user || currentAuthData.user.deleted_at) {
      return json({ code: "account-unavailable", error: "A MYSHIFT-fiók nem aktív." }, 403);
    }
    const bannedUntil = currentAuthData.user.banned_until;
    if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) {
      return json({ code: "account-suspended", error: "A felfüggesztett MYSHIFT-fiók nem indíthat céges adattörlést." }, 403);
    }

    const verifyCompanyManager = async () => {
      const { data: membership, error } = await admin.from("organization_members")
        .select("role,permissions,status").eq("organization_id", organizationId)
        .eq("user_id", actor.id).maybeSingle();
      if (error) throw error;
      return isCompanyCleanStartManager(membership) ? membership : null;
    };
    const membership = await verifyCompanyManager();
    if (!membership) {
      // The marker is checked before revealing whether the reset is already complete.
      const markerId = await companyCleanStartMarkerId(organizationId);
      const { data: marker, error } = await admin.from("organization_audit_log")
        .select("id,table_name,operation").eq("id", markerId).maybeSingle();
      if (error) throw error;
      if (marker?.table_name === COMPANY_CLEAN_START_MARKER_TABLE && marker.operation === "complete") {
        return json({ status: "complete", already_completed: true });
      }
      return json({ status: "admin-required", code: "company-clean-start-admin-required" });
    }

    const claim = await claimCleanStart(admin, organizationId, actor.id);
    if (claim.status === "already-complete") return json({ status: "complete", already_completed: true });
    if (claim.status === "in-progress") return json({ status: "in-progress" });

    const assertStillAuthorized = async () => {
      const { data: sessionData, error: sessionError } = await userClient.auth.getUser(token);
      if (sessionError || sessionData.user?.id !== actor.id) throw new Error("A bejelentkezési munkamenet a művelet közben érvénytelenné vált.");
      const { data: freshAuth, error: freshAuthError } = await admin.auth.admin.getUserById(actor.id);
      if (freshAuthError || !freshAuth?.user || freshAuth.user.deleted_at ||
          (freshAuth.user.banned_until && new Date(freshAuth.user.banned_until).getTime() > Date.now())) {
        throw new Error("A felhasználói fiók a művelet közben inaktívvá vált.");
      }
      if (!await verifyCompanyManager()) throw new Error("A céges vezetői tagság a művelet közben megszűnt.");
    };

    try {
      await assertStillAuthorized();
      const before = {
        workEntries: await countRows(admin, "organization_work_entries", organizationId),
        editRequests: await countRows(admin, "organization_work_entry_edit_requests", organizationId),
        projects: await countRows(admin, "organization_projects", organizationId),
        jobFolders: await countRows(admin, "organization_job_folders", organizationId),
        jobFiles: await countRows(admin, "organization_job_files", organizationId),
      };
      const metadata = await readAllJobFileMetadata(admin, organizationId);
      const bucket = admin.storage.from(JOB_FILE_BUCKET);
      const storagePaths = await listCompanyJobFileStoragePaths(bucket, organizationId);
      const removedStorageObjects = await removeCompanyJobFileStoragePaths(bucket, organizationId, storagePaths);
      const remainingStorage = await listCompanyJobFileStoragePaths(bucket, organizationId);
      if (remainingStorage.length) throw new Error("A céges JOB FILE tárhely nem ürült ki teljesen.");

      await assertStillAuthorized();
      // Work entries are removed before projects because the project FK is RESTRICT.
      const deleteLabels: Record<string, string> = {
        organization_work_entry_edit_requests: "munkaidő-módosítási kérelmek",
        organization_work_entries: "munkaidő-bejegyzések",
        organization_job_files: "JOB FILE metaadatok",
        organization_job_folders: "JOB FILE mappák",
      };
      for (const table of COMPANY_CLEAN_START_DELETE_TABLES.filter(table => table !== "organization_projects")) {
        const { error } = await admin.from(table).delete().eq("organization_id", organizationId);
        if (error) throw new Error("A(z) " + (deleteLabels[table] || table) + " törlése nem sikerült: " + error.message);
      }

      const { data: projects, error: projectsError } = await admin.from("organization_projects")
        .select("id,name,created_by").eq("organization_id", organizationId).order("id", { ascending: true });
      if (projectsError) throw projectsError;
      const preservedBaseProjects: Array<{ id: string; name: string; created_by: string }> = [];
      for (const project of projects || []) {
        // The database explicitly protects the Műhely base project for every worker.
        if (isCompanyCleanStartBaseProject(project.name)) {
          preservedBaseProjects.push({ id: project.id, name: project.name, created_by: project.created_by });
          continue;
        }
        const { error } = await admin.from("organization_projects").delete()
          .eq("id", project.id).eq("organization_id", organizationId);
        if (error) throw new Error("A(z) " + (project.name || "céges projekt") + " projekt törlése nem sikerült: " + error.message);
      }

      // The protected Műhely base project is retained, with its four standard empty JOB FILE folders recreated.
      for (const project of preservedBaseProjects) {
        const { error: seedError } = await admin.from("organization_job_folders").insert(
          ["Fotók", "Munkalapok", "Ajánlatok", "Egyéb dokumentumok"].map(name => ({
            organization_id: organizationId,
            project_id: project.id,
            name,
            created_by: project.created_by,
          }))
        );
        if (seedError) throw new Error("A Műhely alapmappáinak visszaállítása nem sikerült: " + seedError.message);
      }

      await assertStillAuthorized();
      const after = {
        workEntries: await countRows(admin, "organization_work_entries", organizationId),
        editRequests: await countRows(admin, "organization_work_entry_edit_requests", organizationId),
        jobFolders: await countRows(admin, "organization_job_folders", organizationId),
        jobFiles: await countRows(admin, "organization_job_files", organizationId),
      };
      const { data: remainingProjects, error: remainingProjectsError } = await admin.from("organization_projects")
        .select("id,name").eq("organization_id", organizationId);
      if (remainingProjectsError) throw remainingProjectsError;
      const unexpectedProjects = (remainingProjects || []).filter(project =>
        !isCompanyCleanStartBaseProject(project.name)
      );
      const { data: remainingFolders, error: remainingFoldersError } = await admin.from("organization_job_folders")
        .select("id,project_id,name").eq("organization_id", organizationId);
      if (remainingFoldersError) throw remainingFoldersError;
      const expectedFolderNames = ["Fotók", "Munkalapok", "Ajánlatok", "Egyéb dokumentumok"];
      const expectedFolderKeys = new Set(preservedBaseProjects.flatMap(project =>
        expectedFolderNames.map(name => project.id + ":" + name)
      ));
      const actualFolderKeys = new Set((remainingFolders || []).map(folder => folder.project_id + ":" + folder.name));
      const foldersMatch = actualFolderKeys.size === expectedFolderKeys.size &&
        [...expectedFolderKeys].every(key => actualFolderKeys.has(key));
      if (after.workEntries || after.editRequests || after.jobFiles || unexpectedProjects.length || !foldersMatch) {
        throw new Error("A céges tiszta indulás visszaellenőrzése nem igazolta az üres adattárat.");
      }

      // Remove old business-record snapshots from the audit log, but keep the one clean-start marker.
      const { error: auditError } = await admin.from("organization_audit_log").delete()
        .eq("organization_id", organizationId).in("table_name", [...COMPANY_CLEAN_START_AUDIT_TABLES]);
      if (auditError) throw auditError;

      const { data: completed, error: completeError } = await admin.from("organization_audit_log").update({
        operation: "complete",
        old_data: before,
        new_data: {
          version: 1,
          status: "complete",
          removedStorageObjects,
          removedJobFileMetadata: metadata.length,
          deletedWorkEntries: before.workEntries,
          deletedEditRequests: before.editRequests,
          deletedProjects: before.projects - preservedBaseProjects.length,
          deletedJobFolders: before.jobFolders,
          recreatedMűhelyBaseFolders: expectedFolderKeys.size,
          deletedJobFiles: before.jobFiles,
          preservedBaseProjects: preservedBaseProjects.map(project => project.name),
          preserved: ["organization", "memberships", "roles", "platform-admin", "payroll-settings", "vehicles", "driving-history", "shifts", "notifications"]
        },
        changed_at: new Date().toISOString(),
      }).eq("id", claim.markerId).eq("operation", "running").select("id").maybeSingle();
      if (completeError) throw completeError;
      if (!completed) throw new Error("A tisztaindítás-jelölő véglegesítése nem sikerült.");
      return json({ status: "complete", already_completed: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Ismeretlen hiba.";
      await admin.from("organization_audit_log").update({
        operation: "failed",
        new_data: { version: 1, status: "failed", error: message.slice(0, 500) },
        changed_at: new Date().toISOString(),
      }).eq("id", claim.markerId).eq("operation", "running");
      throw error;
    }
  } catch (error) {
    console.error("MYSHIFT company clean-start failed:", error);
    return json({ code: "company-clean-start-failed", error: error instanceof Error ? error.message : "A céges tiszta indulás nem sikerült." }, 500);
  }
});
