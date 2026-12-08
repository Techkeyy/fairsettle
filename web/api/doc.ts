import { keccak256, toBytes } from "viem";
import { clientIp, fail, json, limited } from "./_lib/env.js";
import { putText } from "./_lib/store.js";

// POST { text, hash }: stores the exact text at docs/<keccak256(text)>.json after checking the hash.
export async function POST(req: Request) {
  if (limited(`doc:${clientIp(req)}`, 30)) return fail("Too many requests. Wait a minute.", 429);
  let body: { text?: string; hash?: string };
  try {
    body = await req.json();
    if (!body || typeof body !== "object") return fail("Invalid request.");
  } catch {
    return fail("Invalid request.");
  }
  if (typeof body.text !== "string" || body.text.length > 20_000) return fail("The document is missing or too long.");
  try {
    JSON.parse(body.text);
  } catch {
    return fail("The document is not valid JSON.");
  }
  const hash = keccak256(toBytes(body.text));
  if (body.hash && body.hash.toLowerCase() !== hash) return fail("The document does not match its hash.");
  await putText(`docs/${hash}.json`, body.text);
  return json({ hash });
}
