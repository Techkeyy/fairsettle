// Storage for photos, photo sets, documents and referee decisions.
// Production: Vercel Blob (public, deterministic paths). Local development: files under .local-store/
// (only when BLOB_READ_WRITE_TOKEN is absent and NODE_ENV is not production), served by api/file.ts.
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { list, put } from "@vercel/blob";

const LOCAL = !process.env.BLOB_READ_WRITE_TOKEN && process.env.NODE_ENV !== "production";
const LOCAL_DIR = resolve(process.cwd(), ".local-store");

export const storeMode = LOCAL ? "local" : "blob";

const safe = (path: string) => {
  if (!/^[a-zA-Z0-9/_.-]+$/.test(path) || path.includes("..")) throw new Error("bad path");
  return path;
};

export async function putBytes(path: string, body: Uint8Array, contentType: string): Promise<string> {
  safe(path);
  if (LOCAL) {
    const file = join(LOCAL_DIR, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, body);
    return `/api/file?path=${encodeURIComponent(path)}`;
  }
  const r = await put(path, Buffer.from(body), { access: "public", contentType, addRandomSuffix: false, allowOverwrite: true });
  return r.url;
}

export async function getBytes(path: string): Promise<Uint8Array | null> {
  safe(path);
  if (LOCAL) {
    try {
      return new Uint8Array(await readFile(join(LOCAL_DIR, path)));
    } catch {
      return null;
    }
  }
  const { blobs } = await list({ prefix: path, limit: 5 });
  const hit = blobs.find((b) => b.pathname === path);
  if (!hit) return null;
  const res = await fetch(hit.url);
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}

export async function putText(path: string, text: string): Promise<string> {
  return putBytes(path, new TextEncoder().encode(text), "application/json");
}

export async function getText(path: string): Promise<string | null> {
  const b = await getBytes(path);
  return b ? new TextDecoder().decode(b) : null;
}

export async function exists(path: string): Promise<boolean> {
  return (await getBytes(path)) !== null;
}

export async function listLocal(): Promise<string[]> {
  try {
    return await readdir(LOCAL_DIR, { recursive: true });
  } catch {
    return [];
  }
}
