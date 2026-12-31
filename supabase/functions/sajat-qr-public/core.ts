export const MAX_FAULT_DESCRIPTION = 4000;
export const MAX_FAULT_PHOTO_BYTES = 5 * 1024 * 1024;

export function normalizeFaultInput(description: unknown, honeypot: unknown) {
  if (typeof honeypot === "string" && honeypot.trim()) {
    return { ok: false as const, status: 400, error: "Invalid request" };
  }
  if (typeof description !== "string") {
    return { ok: false as const, status: 400, error: "Description is required" };
  }
  const value = description.trim();
  if (value.length < 5 || value.length > MAX_FAULT_DESCRIPTION) {
    return { ok: false as const, status: 400, error: "Description must be 5–4000 characters" };
  }
  return { ok: true as const, description: value };
}

export function validPhotoType(type: string, size: number) {
  return size > 0 && size <= MAX_FAULT_PHOTO_BYTES &&
    ["image/jpeg", "image/png", "image/webp", "image/heic"].includes(type.toLowerCase());
}

export function validToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{40,128}$/.test(value);
}

export function photoExtension(type: string) {
  return ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" } as Record<string, string>)[type.toLowerCase()] || null;
}
