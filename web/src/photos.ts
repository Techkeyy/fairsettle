import type { Hex } from "viem";
import { isHash32, MAX_PHOTOS, rootOf, sha256Hex, type SetManifest } from "../shared/fingerprint";

export { MAX_PHOTOS };

export type Prepared = { file: Blob; sha256: Hex; name: string; capturedAt: string | null; preview: string };

const LONG_SIDE = 2000;

/** Shrinks a photo to at most 2000 px on its long side and re-encodes it, then fingerprints exactly the bytes that will be uploaded. */
export async function prepare(file: File): Promise<Prepared> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} could not be read as an image. Use a JPEG, PNG or WebP photo.`);
  }
  const scale = Math.min(1, LONG_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  if (!blob) throw new Error(`${file.name} could not be prepared.`);
  const sha256 = await sha256Hex(await blob.arrayBuffer());
  return { file: blob, sha256, name: file.name.slice(0, 120), capturedAt: file.lastModified ? new Date(file.lastModified).toISOString() : null, preview: URL.createObjectURL(blob) };
}

export const rootFor = (ps: Prepared[]) => rootOf(ps.map((p) => p.sha256));

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? "The server refused the upload.");
  return j as T;
}

/** Uploads each photo, then asks the server to recompute the root and store the set. Returns the manifest. */
export async function uploadSet(ps: Prepared[], progress: (done: number, total: number) => void): Promise<SetManifest> {
  const stored: { sha256: Hex; path: string; name: string; capturedAt: string | null }[] = [];
  let n = 0;
  for (const p of ps) {
    const fd = new FormData();
    fd.set("file", new File([p.file], "photo.jpg", { type: "image/jpeg" }));
    fd.set("sha256", p.sha256);
    const r = await fetch("/api/upload", { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j as { error?: string }).error ?? "A photo could not be uploaded.");
    stored.push({ sha256: p.sha256, path: (j as { path: string }).path, name: p.name, capturedAt: p.capturedAt });
    progress(++n, ps.length);
  }
  return postJson<SetManifest>("/api/upload", { kind: "set", root: rootFor(ps), photos: stored });
}

export async function fetchStored<T>(kind: "set" | "doc" | "decision", key: string): Promise<{ value: T; text: string } | null> {
  const r = await fetch(`/api/get?kind=${kind}&key=${encodeURIComponent(key)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Could not load stored data.");
  const text = await r.text();
  return { value: JSON.parse(text) as T, text };
}

export type Check = { root: "match" | "mismatch"; photos: Record<string, boolean | null> };

/** Re-hashes every photo in the browser and recomputes the root against the one stored on chain. */
export async function verifySet(m: SetManifest, onchainRoot: Hex): Promise<Check> {
  const photos: Record<string, boolean | null> = {};
  await Promise.all(
    m.photos.map(async (p) => {
      try {
        const r = await fetch(p.url);
        photos[p.sha256] = r.ok && (await sha256Hex(await r.arrayBuffer())) === p.sha256.toLowerCase();
      } catch {
        photos[p.sha256] = null;
      }
    }),
  );
  const root = m.photos.every((p) => isHash32(p.sha256)) && rootOf(m.photos.map((p) => p.sha256)) === onchainRoot.toLowerCase() ? "match" : "mismatch";
  return { root, photos };
}
