export async function restoreDeletionGateAfterFailure(
  restoreMemberships: () => Promise<void>,
  restoreAccountBan: () => Promise<void>,
): Promise<void> {
  const failures: unknown[] = [];
  try {
    await restoreMemberships();
  } catch (error) {
    failures.push(error);
  }
  try {
    await restoreAccountBan();
  } catch (error) {
    failures.push(error);
  }
  if (failures.length > 0) {
    const message = failures.map((error) =>
      error instanceof Error ? error.message : String(error)
    ).join("; ");
    throw new Error("A fióktörlés visszaállítása nem teljes: " + message);
  }
}
