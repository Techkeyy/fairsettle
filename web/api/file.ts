import { fail } from "./_lib/env.js";
import { getBytes, storeMode } from "./_lib/store.js";

// Local development only: serves photos from .local-store/. In production photos are served by Vercel Blob.
export async function GET(req: Request) {
  if (storeMode !== "local") return fail("Not found.", 404);
  const path = new URL(req.url).searchParams.get("path") ?? "";
  if (!/^photos\/[0-9a-f]{64}\.(jpg|png|webp)$/.test(path)) return fail("Not found.", 404);
  const bytes = await getBytes(path);
  if (!bytes) return fail("Not found.", 404);
  const type = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg";
  return new Response(bytes as unknown as BodyInit, { headers: { "content-type": type, "cache-control": "public, max-age=31536000, immutable" } });
}
