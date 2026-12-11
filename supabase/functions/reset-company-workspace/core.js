export const COMPANY_CLEAN_START_MARKER_TABLE = "myshift_company_clean_start_v1";
export const COMPANY_CLEAN_START_DELETE_TABLES = Object.freeze([
  "organization_work_entry_edit_requests",
  "organization_work_entries",
  "organization_job_files",
  "organization_job_folders",
  "organization_projects"
]);
export const COMPANY_CLEAN_START_AUDIT_TABLES = Object.freeze([
  "organization_work_entries",
  "organization_work_entry_edit_requests",
  "organization_projects",
  "organization_project_members",
  "organization_job_folders",
  "organization_job_files"
]);
export const COMPANY_CLEAN_START_PRESERVED_TABLES = Object.freeze([
  "organizations",
  "organization_members",
  "organization_invitations",
  "organization_work_groups",
  "organization_payroll_settings",
  "organization_payroll_monthly_adjustments",
  "organization_vehicles",
  "organization_drives",
  "organization_drive_sessions",
  "organization_drive_gps_points",
  "organization_shift_assignments",
  "organization_notifications"
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isCompanyCleanStartBaseProject(name) {
  return String(name || "").trim().toLowerCase() === "műhely";
}

export function isCompanyCleanStartManager(membership) {
  if (!membership || membership.status !== "active") return false;
  return ["admin", "company_admin", "company_owner"].includes(membership.role)
    || membership.permissions?.company_owner === true;
}

export function assertCompanyJobFilePath(organizationId, path) {
  const parts = String(path || "").split("/");
  if (parts.length !== 3 || parts[0] !== organizationId || !UUID.test(parts[0]) || !UUID.test(parts[1]) || !UUID.test(parts[2])) {
    throw new Error("A JOB FILE tárhelyútvonala nem illeszkedik a kiválasztott szervezethez.");
  }
  return parts.join("/");
}

export async function companyCleanStartMarkerId(organizationId, cryptoApi = globalThis.crypto) {
  if (!UUID.test(String(organizationId || ""))) throw new Error("Érvénytelen szervezetazonosító.");
  if (!cryptoApi?.subtle?.digest) throw new Error("A biztonságos tisztaindítás-jelölő nem hozható létre.");
  const digest = await cryptoApi.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("MYSHIFT:CÉGES:CLEAN-START:V1:" + organizationId.toLowerCase())
  );
  const bytes = new Uint8Array(digest.slice(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
}

export async function listCompanyJobFileStoragePaths(bucket, organizationId) {
  if (!UUID.test(String(organizationId || ""))) throw new Error("Érvénytelen szervezetazonosító.");
  const paths = [];
  const listFolder = async (prefix, depth) => {
    let offset = 0;
    for (;;) {
      const { data, error } = await bucket.list(prefix, {
        limit: 1000,
        offset,
        sortBy: { column: "name", order: "asc" }
      });
      if (error) throw error;
      const entries = Array.isArray(data) ? data : [];
      for (const entry of entries) {
        const name = String(entry?.name || "");
        if (!name || name.includes("/") || name === "." || name === "..") {
          throw new Error("A JOB FILE tárhely váratlan könyvtárbejegyzést tartalmaz.");
        }
        if (entry.id === null) {
          if (depth !== 1 || !UUID.test(name)) {
            throw new Error("A JOB FILE tárhely könyvtárszerkezete eltér a várt szervezeti/projekt/fájl útvonaltól.");
          }
          await listFolder(prefix + "/" + name, 2);
        } else {
          if (depth !== 2 || !UUID.test(name)) {
            throw new Error("A JOB FILE tárhely fájlútvonala eltér a várt szervezeti/projekt/fájl szerkezettől.");
          }
          paths.push(assertCompanyJobFilePath(organizationId, prefix + "/" + name));
        }
      }
      if (entries.length < 1000) break;
      offset += 1000;
    }
  };
  await listFolder(organizationId, 1);
  return [...new Set(paths)];
}

export async function removeCompanyJobFileStoragePaths(bucket, organizationId, paths) {
  const unique = [...new Set((paths || []).map(path => assertCompanyJobFilePath(organizationId, path)))];
  for (let offset = 0; offset < unique.length; offset += 1000) {
    const batch = unique.slice(offset, offset + 1000);
    const { error } = await bucket.remove(batch);
    if (error) throw error;
  }
  return unique.length;
}
