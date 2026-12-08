import { clientIp, decisionKey, fail, limited } from "./_lib/env.js";
import { getText } from "./_lib/store.js";

// GET ?kind=set|doc|decision&key=<root | hash | leaseId>: returns the stored JSON text, exactly as stored.
export async function GET(req: Request) {
  if (limited(`get:${clientIp(req)}`, 240)) return fail("Too many requests. Wait a minute.", 429);
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind");
  const key = u.searchParams.get("key") ?? "";
  const path =
    kind === "set" && /^0x[0-9a-f]{64}$/.test(key) ? `sets/${key}.json`
    : kind === "doc" && /^0x[0-9a-f]{64}$/.test(key) ? `docs/${key}.json`
    : kind === "decision" && /^\d{1,18}$/.test(key) ? decisionKey(key)
    : null;
  if (!path) return fail("Invalid request.");
  const text = await getText(path);
  if (text === null) return fail("Not found.", 404);
  return new Response(text, { headers: { "content-type": "application/json", "cache-control": kind === "decision" ? "no-store" : "public, max-age=300" } });
}
