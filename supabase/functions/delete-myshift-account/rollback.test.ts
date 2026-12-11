import { restoreDeletionGateAfterFailure } from "./rollback.ts";

Deno.test("restores both company memberships and the Auth ban", async () => {
  const calls: string[] = [];
  await restoreDeletionGateAfterFailure(
    async () => { calls.push("memberships"); },
    async () => { calls.push("auth-ban"); },
  );
  if (calls.join(",") !== "memberships,auth-ban") {
    throw new Error("Unexpected rollback order: " + calls.join(","));
  }
});

Deno.test("attempts Auth-ban restoration even if membership restoration fails", async () => {
  const calls: string[] = [];
  let failed = false;
  try {
    await restoreDeletionGateAfterFailure(
      async () => { calls.push("memberships"); throw new Error("membership rollback failed"); },
      async () => { calls.push("auth-ban"); },
    );
  } catch {
    failed = true;
  }
  if (!failed || calls.join(",") !== "memberships,auth-ban") {
    throw new Error("Auth-ban rollback was skipped after membership failure.");
  }
});

Deno.test("reports both rollback failures without skipping either attempt", async () => {
  const calls: string[] = [];
  let message = "";
  try {
    await restoreDeletionGateAfterFailure(
      async () => { calls.push("memberships"); throw new Error("membership failed"); },
      async () => { calls.push("auth-ban"); throw new Error("ban failed"); },
    );
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  if (calls.join(",") !== "memberships,auth-ban" ||
      !message.includes("membership failed") || !message.includes("ban failed")) {
    throw new Error("Rollback failures were not fully reported.");
  }
});

Deno.test("the final platform-admin guard remains before any account ban", async () => {
  const source = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const guard = source.indexOf("// Never allow the final platform administrator");
  const finalAdminCheck = source.indexOf("(otherPlatformAdmins ?? 0) < 1");
  const banGate = source.indexOf('ban_duration: "876000h"');
  if (guard < 0 || finalAdminCheck <= guard || banGate <= finalAdminCheck) {
    throw new Error("The final platform-admin protection must run before the deletion ban.");
  }
  const guardEnd = source.indexOf("// Protected leadership memberships", guard);
  const guardBlock = source.slice(guard, guardEnd);
  if (!guardBlock.includes("status: 409")) {
    throw new Error("The final platform-admin deletion guard must reject with HTTP 409.");
  }
  if (/\.from\("myshift_platform_admins"\)\s*\.update|\.from\("myshift_platform_admins"\)\s*\.delete/.test(source)) {
    throw new Error("Account deletion must not modify platform-admin grants.");
  }
});
