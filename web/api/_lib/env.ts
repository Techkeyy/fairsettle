// Shared server helpers: chain clients, key loading, request guards.
// The rate limits live in this function instance's memory. On Vercel every instance has its own copy
// and loses it on a cold start, so they slow abuse down but do not bound it. The simulate-first rule
// and the on-chain state checks are the real rails.
import { createPublicClient, createWalletClient, http, isHex, type Address, type Hex } from "viem";
import { nonceManager, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { revertText } from "../../shared/revert.js";
import { AEVUM_ID, AEVUM_RPC, makeChain } from "../../shared/chain.js";

const e = (k: string) => process.env[k]?.trim() || undefined;

export const CHAIN_ID = Number(e("CHAIN_ID") ?? e("VITE_CHAIN_ID") ?? AEVUM_ID);
export const RPC_URL = e("RPC_URL") ?? e("VITE_RPC_URL") ?? AEVUM_RPC;
export const chain = makeChain(CHAIN_ID, RPC_URL);
export const FAIRSETTLE = (e("FAIRSETTLE_ADDRESS") ?? e("VITE_FAIRSETTLE_ADDRESS")) as Address | undefined;

// Decisions are stored per chain and contract, so a redeployed contract (lease ids restart at 0) never reuses old ones.
export const decisionKey = (leaseId: string | number | bigint) => `decisions/${CHAIN_ID}-${(FAIRSETTLE ?? "none").toLowerCase()}/${leaseId}.json`;
export const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });

const accounts = new Map<string, PrivateKeyAccount | null>();
export function account(envName: "RELAYER_PRIVATE_KEY" | "REFEREE_PRIVATE_KEY"): PrivateKeyAccount | undefined {
  if (accounts.has(envName)) return accounts.get(envName) ?? undefined;
  const raw = e(envName);
  const key = (raw?.startsWith("0x") ? raw : `0x${raw ?? ""}`) as Hex;
  const a = raw && isHex(key) && key.length === 66 ? privateKeyToAccount(key, { nonceManager }) : null;
  accounts.set(envName, a);
  return a ?? undefined;
}

export function walletFor(a: PrivateKeyAccount) {
  return createWalletClient({ account: a, chain, transport: http(RPC_URL) });
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
export const fail = (error: string, status = 400) => json({ error }, status);

const hits = new Map<string, number[]>();
export function limited(bucket: string, max: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const recent = (hits.get(bucket) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(bucket, recent);
  if (hits.size > 5000) for (const [k, t] of hits) if (t.every((x) => now - x >= windowMs)) hits.delete(k);
  return recent.length > max;
}

export function clientIp(req: Request): string {
  const trusted = e("TRUSTED_IP_HEADER")?.toLowerCase() ?? "x-vercel-forwarded-for";
  const v = req.headers.get(trusted) ?? req.headers.get("x-real-ip");
  if (v) return v.split(",")[0].trim();
  const xff = req.headers.get("x-forwarded-for");
  return xff ? (xff.split(",").at(-1) ?? "unknown").trim() : "local";
}

const inFlight = new Map<string, number>();
/** True if this key was free and is now held for `ms`. */
export function hold(key: string, ms = 90_000): boolean {
  const now = Date.now();
  for (const [k, t] of inFlight) if (now - t > ms) inFlight.delete(k);
  if (inFlight.has(key)) return false;
  inFlight.set(key, now);
  return true;
}
export const release = (key: string) => inFlight.delete(key);

/** A plain-language reason for a failed simulation. */
export function reasonOf(err: unknown): string {
  const reason = revertText(err);
  if (reason) return `${reason} Nothing changed.`;
  return (err as { shortMessage?: string }).shortMessage ?? "The chain refused it. Nothing changed.";
}

/** Sends a legacy transaction from `a` (Aevum accepts legacy transactions only). Callers simulate first. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function send(a: PrivateKeyAccount, address: Address, abi: any, functionName: string, args: unknown[]): Promise<Hex> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return walletFor(a).writeContract({ address, abi, functionName, args, type: "legacy" } as any);
}
