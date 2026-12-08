import { isHash32, MAX_PHOTO_BYTES, MAX_PHOTOS, rootOf, sha256Hex, type SetManifest } from "../shared/fingerprint.js";
import { clientIp, fail, json, limited } from "./_lib/env.js";
import { getBytes, putBytes, putText } from "./_lib/store.js";
import type { Hex } from "viem";

// Two steps, because a serverless request body is small:
//   1. POST multipart { file, sha256 }            stores one photo at photos/<sha256>.<ext>
//   2. POST json { kind: "set", root, photos }    recomputes every hash and the root, then stores sets/<root>.json
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MIME: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function POST(req: Request) {
  if (limited(`upload:${clientIp(req)}`, 60)) return fail("Too many uploads. Wait a minute.", 429);
  const type = req.headers.get("content-type") ?? "";

  if (type.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return fail("Could not read the upload.");
    }
    const file = form.get("file");
    const claimed = form.get("sha256");
    if (!(file instanceof File)) return fail("No photo in the upload.");
    const ext = TYPES[file.type];
    if (!ext) return fail("Photos must be JPEG, PNG or WebP images.");
    if (file.size > MAX_PHOTO_BYTES) return fail("That photo is larger than 8 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha = await sha256Hex(bytes);
    if (typeof claimed === "string" && claimed.toLowerCase() !== sha) return fail("The photo changed in transit. Try again.");
    const path = `photos/${sha.slice(2)}.${ext}`;
    const url = await putBytes(path, bytes, MIME[ext]);
    return json({ sha256: sha, url, path });
  }

  let body: { kind?: string; root?: string; photos?: { sha256: string; path: string; name: string; capturedAt: string | null }[] };
  try {
    body = await req.json();
    if (!body || typeof body !== "object") return fail("Invalid request.");
  } catch {
    return fail("Invalid request.");
  }
  if (body.kind !== "set" || !Array.isArray(body.photos) || !isHash32(body.root)) return fail("Invalid request.");
  if (body.photos.length < 1 || body.photos.length > MAX_PHOTOS) return fail(`A set holds 1 to ${MAX_PHOTOS} photos.`);

  const out: SetManifest["photos"] = [];
  const seen = new Set<string>();
  for (const p of body.photos) {
    if (!p || typeof p !== "object" || !isHash32(p.sha256) || typeof p.path !== "string" || !/^photos\/[0-9a-f]{64}\.(jpg|png|webp)$/.test(p.path)) return fail("Invalid photo entry.");
    if (!p.path.startsWith(`photos/${p.sha256.slice(2).toLowerCase()}.`)) return fail("A photo path does not match its fingerprint.");
    if (seen.has(p.sha256.toLowerCase())) return fail("The same photo is in the set twice.");
    seen.add(p.sha256.toLowerCase());
    const bytes = await getBytes(p.path);
    if (!bytes) return fail("A photo of this set was not uploaded.");
    if ((await sha256Hex(bytes)) !== p.sha256.toLowerCase()) return fail("A stored photo does not match its fingerprint.");
    out.push({
      sha256: p.sha256.toLowerCase() as Hex,
      url: "",
      name: String(p.name ?? "").slice(0, 120),
      capturedAt: typeof p.capturedAt === "string" ? p.capturedAt.slice(0, 40) : null,
      path: p.path,
    });
  }
  const root = rootOf(out.map((p) => p.sha256));
  if (root !== body.root!.toLowerCase()) return fail("The set root does not match its photos.");
  const base = process.env.PUBLIC_BASE_URL ?? "";
  for (const p of out) p.url = (await urlFor(p.path)) ?? `${base}/api/file?path=${encodeURIComponent(p.path)}`;
  const manifest: SetManifest = { root, photos: out };
  await putText(`sets/${root}.json`, JSON.stringify(manifest));
  return json(manifest);
}

async function urlFor(path: string): Promise<string | null> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const { list } = await import("@vercel/blob");
  const { blobs } = await list({ prefix: path, limit: 5 });
  return blobs.find((b) => b.pathname === path)?.url ?? null;
}
