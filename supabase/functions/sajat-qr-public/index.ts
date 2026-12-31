import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import QRCode from "npm:qrcode@1.5.4";
import { normalizeFaultInput, validPhotoType, validToken, photoExtension } from "./core.ts";

const cors = {
  "Access-Control-Allow-Origin": "https://kissjanos18-arch.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || secrets.default;
if (!serviceKey) throw new Error("Supabase server-side secret key is unavailable.");
const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bucket = "sajat-qr-fault-photos";
const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY") || "";
const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY") || "";
const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "";

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function hasValidImageSignature(type: string, bytes: Uint8Array) {
  if (type === "image/jpeg") return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes.length > 8 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
  if (type === "image/webp") return bytes.length > 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP";
  if (type === "image/heic") return bytes.length > 12 && String.fromCharCode(...bytes.slice(4,8)) === "ftyp" && ["heic","heix","hevc","mif1"].includes(String.fromCharCode(...bytes.slice(8,12)));
  return false;
}
async function consumeLimit(key: string, limit: number, seconds: number) {
  const { data, error } = await admin.rpc("sajat_qr_consume_public_rate_limit", {
    p_bucket_key: key, p_now: new Date().toISOString(), p_limit: limit, p_window_seconds: seconds,
  });
  if (error) throw error;
  return data === true;
}
async function notifyResponsibles(assetId: string, reportId: string, itemName: string, description: string) {
  if (!vapidPublic || !vapidPrivate || !vapidSubject.startsWith("mailto:")) return { sent: 0, skipped: true };
  const { data: assignments, error: assignmentError } = await admin
    .from("sajat_qr_responsibles").select("responsible_user_id").eq("qr_asset_id", assetId);
  if (assignmentError) throw assignmentError;
  const userIds = [...new Set((assignments || []).map((row) => row.responsible_user_id).filter(Boolean))];
  if (!userIds.length) return { sent: 0, skipped: false };
  const { data: subscriptions, error: subscriptionError } = await admin
    .from("sajat_push_subscriptions").select("id,user_id,subscription").in("user_id", userIds);
  if (subscriptionError) throw subscriptionError;
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  let sent = 0;
  for (const row of subscriptions || []) {
    try {
      await webpush.sendNotification(row.subscription, JSON.stringify({
        title: "MYSHIFT · Új hibabejelentés",
        body: itemName + ": " + description.slice(0, 110),
        tag: "myshift-qr-fault-" + reportId,
        url: "./index.html?qr-report=" + encodeURIComponent(reportId),
      }));
      sent++;
    } catch (error) {
      const code = (error as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("sajat_push_subscriptions").delete().eq("id", row.id);
      else console.error("QR responsible push delivery failed", error);
    }
  }
  return { sent, skipped: false };
}


async function info(form: FormData, req: Request) {
  const token = form.get("token");
  if (!validToken(token)) return json({ error: "Invalid QR link" }, 400);
  const tokenHash = await sha256(token);
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!await consumeLimit(await sha256("info:" + tokenHash + ":" + ip), 30, 300)) {
    return json({ error: "Too many requests. Try again later." }, 429);
  }
  const { data, error } = await admin.from("sajat_qr_assets")
    .select("item_name,label,active").eq("token_hash", tokenHash).eq("active", true).maybeSingle();
  if (error) throw error;
  if (!data) return json({ error: "This QR link is unavailable" }, 404);
  return json({ itemName: data.item_name, label: data.label });
}

async function renderQr(form: FormData, req: Request) {
  const token = form.get("token");
  if (!validToken(token)) return json({ error: "Invalid QR link" }, 400);
  const tokenHash = await sha256(token);
  // QR-kép előállítása nem ad hozzáférést az eszközhöz; az érvényességet
  // a céloldal és a hibabejelentés minden alkalommal külön ellenőrzi.
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!await consumeLimit(await sha256("render:" + tokenHash + ":" + ip), 60, 300)) {
    return json({ error: "Too many requests. Try again later." }, 429);
  }
  const url = "https://kissjanos18-arch.github.io/-ranyilv-ntart-/apps/sajat/qr.html?t=" + encodeURIComponent(token);
  const svg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2, width: 360 });
  return new Response(svg, { status: 200, headers: { ...cors, "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store" } });
}

async function submit(form: FormData, req: Request) {
  const token = form.get("token");
  if (!validToken(token)) return json({ error: "Invalid QR link" }, 400);
  const parsed = normalizeFaultInput(form.get("description"), form.get("website"));
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
  const tokenHash = await sha256(token);
  const { data: asset, error: assetError } = await admin.from("sajat_qr_assets")
    .select("id,owner_id,item_name,label,active").eq("token_hash", tokenHash).eq("active", true).maybeSingle();
  if (assetError) throw assetError;
  if (!asset) return json({ error: "This QR link is unavailable" }, 404);

  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rateKey = await sha256(tokenHash + ":" + ip);
  if (!await consumeLimit(rateKey, 5, 60)) return json({ error: "Too many requests. Try again later." }, 429);

  const photo = form.get("photo");
  let photoPath: string | null = null;
  if (photo instanceof File && photo.size > 0) {
    if (!validPhotoType(photo.type, photo.size)) return json({ error: "Photo must be JPEG, PNG, WebP or HEIC up to 5 MiB" }, 400);
    const bytes = new Uint8Array(await photo.arrayBuffer());
    if (!hasValidImageSignature(photo.type.toLowerCase(), bytes)) return json({ error: "Photo content does not match its file type" }, 400);
    photoPath = asset.owner_id + "/" + asset.id + "/" + crypto.randomUUID() + "." + photoExtension(photo.type);
    const { error } = await admin.storage.from(bucket).upload(photoPath, bytes, {
      contentType: photo.type.toLowerCase(), upsert: false,
    });
    if (error) throw error;
  }

  const trackingToken = randomToken();
  const trackingHash = await sha256(trackingToken);
  const { data: report, error: insertError } = await admin.from("sajat_qr_fault_reports").insert({
    qr_asset_id: asset.id, owner_id: asset.owner_id, description: parsed.description,
    photo_path: photoPath, tracking_token_hash: trackingHash,
  }).select("id,created_at,status").single();
  if (insertError) {
    if (photoPath) await admin.storage.from(bucket).remove([photoPath]);
    throw insertError;
  }
  let push = { sent: 0, skipped: false };
  try { push = await notifyResponsibles(asset.id, report.id, asset.item_name, parsed.description); }
  catch (error) { console.error("QR responsible notification failed", error); }
  return json({
    success: true, reportId: report.id, trackingToken, status: report.status,
    createdAt: report.created_at, itemName: asset.item_name, notificationsSent: push.sent,
  }, 201);
}
async function status(form: FormData, req: Request) {
  const token = form.get("trackingToken");
  if (!validToken(token)) return json({ error: "Invalid tracking code" }, 400);
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const trackingHash = await sha256(token);
  if (!await consumeLimit(await sha256(trackingHash + ":" + ip), 20, 300)) {
    return json({ error: "Too many requests. Try again later." }, 429);
  }
  const { data, error } = await admin.from("sajat_qr_fault_reports")
    .select("status,created_at,updated_at,qr_asset_id")
    .eq("tracking_token_hash", trackingHash).maybeSingle();
  if (error) throw error;
  if (!data) return json({ error: "Report not found" }, 404);
  const { data: asset, error: assetError } = await admin.from("sajat_qr_assets")
    .select("item_name").eq("id", data.qr_asset_id).maybeSingle();
  if (assetError) throw assetError;
  return json({ status: data.status, createdAt: data.created_at, updatedAt: data.updated_at, itemName: asset?.item_name || "Termék" });
}


const documentBucket = "sajat-qr-documents";
const allowedDocumentTypes = new Set([
  "application/pdf","image/jpeg","image/png","image/webp","image/heic","text/plain","text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
async function signedInUser(req: Request) {
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) return null;
  const auth = await admin.auth.getUser(bearer);
  return auth.error ? null : auth.data.user || null;
}
async function qrAccess(assetId: string, userId: string) {
  const { data: asset, error } = await admin.from("sajat_qr_assets").select("id,owner_id,active").eq("id",assetId).maybeSingle();
  if (error) throw error;
  if (!asset?.active) return { asset: null, owner: false, allowed: false };
  if (asset.owner_id === userId) return { asset, owner: true, allowed: true };
  const [responsible, grant] = await Promise.all([
    admin.from("sajat_qr_responsibles").select("id").eq("qr_asset_id",assetId).eq("responsible_user_id",userId).maybeSingle(),
    admin.from("sajat_qr_access_grants").select("id").eq("qr_asset_id",assetId).eq("grantee_user_id",userId).is("revoked_at",null).maybeSingle(),
  ]);
  if (responsible.error) throw responsible.error;
  if (grant.error) throw grant.error;
  return { asset, owner: false, allowed: !!responsible.data || !!grant.data };
}
async function documentUpload(form: FormData, req: Request) {
  const user = await signedInUser(req);
  if (!user) return json({ error: "Sign-in required" }, 401);
  const assetId = form.get("assetId"), file = form.get("file");
  if (typeof assetId !== "string" || !/^[0-9a-f-]{36}$/i.test(assetId) || !(file instanceof File)) return json({ error: "Invalid upload" }, 400);
  const access = await qrAccess(assetId,user.id);
  if (!access.allowed || !access.owner) return json({ error: "Owner access required" }, 403);
  if (file.size < 1 || file.size > 10 * 1024 * 1024 || !allowedDocumentTypes.has(file.type.toLowerCase())) {
    return json({ error: "A fájl legfeljebb 10 MiB és támogatott dokumentumformátum legyen." }, 400);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const extension = (file.name.split(".").pop() || "dat").replace(/[^a-z0-9]/gi,"").slice(0,10).toLowerCase() || "dat";
  const path = user.id + "/" + assetId + "/" + crypto.randomUUID() + "." + extension;
  const upload = await admin.storage.from(documentBucket).upload(path,bytes,{contentType:file.type.toLowerCase(),upsert:false});
  if (upload.error) throw upload.error;
  const { data, error } = await admin.from("sajat_qr_documents").insert({
    qr_asset_id:assetId,owner_id:user.id,storage_path:path,file_name:file.name.slice(0,240),
    content_type:file.type.toLowerCase(),size_bytes:file.size,
  }).select("id,file_name,content_type,size_bytes,created_at").single();
  if (error) { await admin.storage.from(documentBucket).remove([path]); throw error; }
  return json({ success:true,document:data },201);
}
async function documentList(form: FormData, req: Request) {
  const user = await signedInUser(req);
  if (!user) return json({ error: "Sign-in required" }, 401);
  const assetId = form.get("assetId");
  if (typeof assetId !== "string") return json({ error: "Invalid asset" },400);
  const access = await qrAccess(assetId,user.id);
  if (!access.allowed) return json({ error: "Access denied" },403);
  const { data,error } = await admin.from("sajat_qr_documents")
    .select("id,file_name,content_type,size_bytes,created_at").eq("qr_asset_id",assetId).order("created_at",{ascending:false});
  if (error) throw error;
  return json({ documents:data || [], canUpload:access.owner });
}
async function documentDownload(form: FormData, req: Request) {
  const user = await signedInUser(req);
  if (!user) return json({ error: "Sign-in required" },401);
  const documentId = form.get("documentId");
  if (typeof documentId !== "string") return json({ error: "Invalid document" },400);
  const { data: doc,error } = await admin.from("sajat_qr_documents").select("id,qr_asset_id,storage_path").eq("id",documentId).maybeSingle();
  if (error) throw error;
  if (!doc) return json({ error: "Document not found" },404);
  const access = await qrAccess(doc.qr_asset_id,user.id);
  if (!access.allowed) return json({ error: "Access denied" },403);
  const { data,error: signedError } = await admin.storage.from(documentBucket).createSignedUrl(doc.storage_path,60);
  if (signedError) throw signedError;
  return json({ url:data.signedUrl });
}
async function documentDelete(form: FormData, req: Request) {
  const user = await signedInUser(req);
  if (!user) return json({ error: "Sign-in required" },401);
  const documentId = form.get("documentId");
  if (typeof documentId !== "string") return json({ error: "Invalid document" },400);
  const { data: doc,error } = await admin.from("sajat_qr_documents").select("id,qr_asset_id,owner_id,storage_path").eq("id",documentId).maybeSingle();
  if (error) throw error;
  if (!doc || doc.owner_id !== user.id) return json({ error: "Document not found" },404);
  const removed = await admin.storage.from(documentBucket).remove([doc.storage_path]);
  if (removed.error) throw removed.error;
  const deleted = await admin.from("sajat_qr_documents").delete().eq("id",documentId).eq("owner_id",user.id);
  if (deleted.error) throw deleted.error;
  return json({ success:true });
}

async function photo(form: FormData, req: Request) {
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) return json({ error: "Sign-in required" }, 401);
  const auth = await admin.auth.getUser(bearer);
  if (auth.error || !auth.data.user) return json({ error: "Invalid session" }, 401);
  const reportId = form.get("reportId");
  if (typeof reportId !== "string" || !/^[0-9a-f-]{36}$/i.test(reportId)) return json({ error: "Invalid report id" }, 400);
  const userId = auth.data.user.id;
  const { data: report, error } = await admin.from("sajat_qr_fault_reports").select("photo_path,qr_asset_id,owner_id").eq("id",reportId).maybeSingle();
  if (error) throw error;
  if (!report?.photo_path) return json({ error: "Photo not found" }, 404);
  let allowed = report.owner_id === userId;
  if (!allowed) {
    const [responsible, grant] = await Promise.all([
      admin.from("sajat_qr_responsibles").select("id").eq("qr_asset_id",report.qr_asset_id).eq("responsible_user_id",userId).maybeSingle(),
      admin.from("sajat_qr_access_grants").select("id").eq("qr_asset_id",report.qr_asset_id).eq("grantee_user_id",userId).is("revoked_at",null).maybeSingle(),
    ]);
    if (responsible.error) throw responsible.error;
    if (grant.error) throw grant.error;
    allowed = !!responsible.data || !!grant.data;
  }
  if (!allowed) return json({ error: "Access denied" }, 403);
  const { data, error: signedError } = await admin.storage.from(bucket).createSignedUrl(report.photo_path,60);
  if (signedError) throw signedError;
  return json({ url: data.signedUrl });
}

async function updateStatus(form: FormData, req: Request) {
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) return json({ error: "Sign-in required" }, 401);
  const auth = await admin.auth.getUser(bearer);
  if (auth.error || !auth.data.user) return json({ error: "Invalid session" }, 401);
  const reportId = form.get("reportId");
  const nextStatus = form.get("status");
  if (typeof reportId !== "string" || !/^[0-9a-f-]{36}$/i.test(reportId)) return json({ error: "Invalid report id" }, 400);
  if (!["accepted","in_progress","waiting_parts","resolved","closed"].includes(String(nextStatus))) return json({ error: "Invalid status" }, 400);
  const userId = auth.data.user.id;
  const { data: report, error: reportError } = await admin.from("sajat_qr_fault_reports")
    .select("id,owner_id,qr_asset_id").eq("id", reportId).maybeSingle();
  if (reportError) throw reportError;
  if (!report) return json({ error: "Report not found" }, 404);
  let allowed = report.owner_id === userId;
  if (!allowed) {
    const { data: assignment, error: assignmentError } = await admin.from("sajat_qr_responsibles")
      .select("id").eq("qr_asset_id", report.qr_asset_id).eq("responsible_user_id", userId).maybeSingle();
    if (assignmentError) throw assignmentError;
    allowed = !!assignment;
  }
  if (!allowed) return json({ error: "Owner or assigned responsible access required" }, 403);
  const { data, error } = await admin.from("sajat_qr_fault_reports")
    .update({ status: nextStatus, updated_at: new Date().toISOString() })
    .eq("id", reportId).eq("owner_id", report.owner_id).select("id,status,updated_at").maybeSingle();
  if (error) throw error;
  if (!data) return json({ error: "Report not found" }, 404);
  return json({ success: true, report: data });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("origin");
  if (origin && origin !== "https://kissjanos18-arch.github.io") return json({ error: "Origin not allowed" }, 403);
  try {
    const form = await req.formData();
    const action = form.get("action");
    if (action === "info") return await info(form, req);
    if (action === "render") return await renderQr(form, req);
    if (action === "submit") return await submit(form, req);
    if (action === "status") return await status(form, req);
    if (action === "update-status") return await updateStatus(form, req);
    if (action === "photo") return await photo(form, req);
    if (action === "document-upload") return await documentUpload(form, req);
    if (action === "document-list") return await documentList(form, req);
    if (action === "document-download") return await documentDownload(form, req);
    if (action === "document-delete") return await documentDelete(form, req);
    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error("SAJAT QR public endpoint", error);
    return json({ error: "Unable to process request" }, 500);
  }
});
