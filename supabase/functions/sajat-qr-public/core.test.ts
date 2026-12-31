import { assertEquals } from "jsr:@std/assert@1";
import { normalizeFaultInput, validPhotoType, validToken, photoExtension, MAX_FAULT_PHOTO_BYTES } from "./core.ts";

Deno.test("fault description is trimmed and bounded", () => {
  const valid = normalizeFaultInput("  Hiba a szivattyúnál  ", "");
  assertEquals(valid.ok, true);
  assertEquals(valid.ok ? valid.description : null, "Hiba a szivattyúnál");
  assertEquals(normalizeFaultInput("no", "").ok, false);
  assertEquals(normalizeFaultInput("ok description", "spam").ok, false);
  assertEquals(normalizeFaultInput("x".repeat(4001), "").ok, false);
});
Deno.test("public token requires high-entropy URL-safe token shape", () => {
  assertEquals(validToken("A".repeat(48)), true);
  assertEquals(validToken("short"), false);
  assertEquals(validToken("x".repeat(40) + "."), false);
  assertEquals(validToken(null), false);
});
Deno.test("photos are limited to JPEG, PNG, WebP and HEIC under 5 MiB", () => {
  assertEquals(validPhotoType("image/jpeg", 1024), true);
  assertEquals(validPhotoType("image/heic", 1024), true);
  assertEquals(validPhotoType("image/gif", 1024), false);
  assertEquals(validPhotoType("image/png", MAX_FAULT_PHOTO_BYTES + 1), false);
  assertEquals(validPhotoType("image/webp", 0), false);
  assertEquals(photoExtension("image/webp"), "webp");
  assertEquals(photoExtension("image/heic"), "heic");
});
