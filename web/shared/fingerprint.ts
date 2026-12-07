// Photo fingerprints. Used identically in the browser and on the server.
//   photo fingerprint = sha256(file bytes), as bytes32
//   set root          = keccak256(abi.encodePacked(sorted ascending photo fingerprints))
import { concat, keccak256, type Hex } from "viem";

export const MAX_PHOTOS = 12;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<Hex> {
  const buf = bytes instanceof Uint8Array ? (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) : bytes;
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return ("0x" + Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("")) as Hex;
}

export function rootOf(hashes: Hex[]): Hex {
  const sorted = [...hashes.map((h) => h.toLowerCase() as Hex)].sort();
  return keccak256(concat(sorted));
}

export type SetManifest = {
  root: Hex;
  photos: { sha256: Hex; url: string; path: string; name: string; capturedAt: string | null }[];
};

export const isHash32 = (v: unknown): v is Hex => typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v);
