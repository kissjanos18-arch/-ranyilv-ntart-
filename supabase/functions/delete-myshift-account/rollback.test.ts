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
