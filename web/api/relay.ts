import { isHex, parseSignature, type Hex } from "viem";
import { fairSettleAbi } from "../shared/abi.js";
import { toLease } from "../shared/lease.js";
import { account, chain, clientIp, fail, FAIRSETTLE, hold, json, limited, publicClient, reasonOf, release, send } from "./_lib/env.js";

// The relayer: tenants sign, this sends. It pays gas only. Rails, in order:
//  1. Only two calls on our FairSettle address: lodge and respondWithSig. Nothing else is ever forwarded.
//  2. The lease is read first and must be in the state that call needs.
//  3. Signature windows are capped at one hour.
//  4. The call is simulated before it is sent, so a bad signature costs nothing.
//  5. Rate limits per IP and per lease (per function instance, see _lib/env.ts), one send per lease at a time.
const MAX_WINDOW = 3600;
const isUint = (v: unknown): v is string => typeof v === "string" && /^\d{1,78}$/.test(v);

export async function GET() {
  const a = account("RELAYER_PRIVATE_KEY");
  return json({ enabled: Boolean(a && FAIRSETTLE), relayer: a?.address ?? null });
}

export async function POST(req: Request) {
  if (limited(`ip:${clientIp(req)}`, 10)) return fail("Too many requests. Wait a minute.", 429);
  const relayer = account("RELAYER_PRIVATE_KEY");
  if (!relayer || !FAIRSETTLE) return fail("Gasless mode is not available right now. Pay with your own gas instead.", 503);

  let b: Record<string, unknown>;
  try {
    b = await req.json();
    if (!b || typeof b !== "object") return fail("Invalid request.");
  } catch {
    return fail("Invalid request.");
  }
  if (!isUint(b.leaseId)) return fail("Invalid lease.");
  const id = BigInt(b.leaseId);
  if (limited(`lease:${id}`, 4)) return fail("Too many requests for this lease. Wait a minute.", 429);

  let lease;
  try {
    const count = (await publicClient.readContract({ address: FAIRSETTLE, abi: fairSettleAbi, functionName: "leaseCount" })) as bigint;
    if (id >= count) return fail("That lease does not exist.", 404);
    lease = toLease(id, await publicClient.readContract({ address: FAIRSETTLE, abi: fairSettleAbi, functionName: "getLease", args: [id] }));
  } catch {
    return fail("Could not read the lease. Try again.", 502);
  }
  const now = Math.floor(Date.now() / 1000);

  if (!hold(`send:${id}`)) return fail("A transaction for this lease is already being sent.", 409);
  try {
    let hash: Hex;
    if (b.kind === "lodge") {
      if (lease.state !== "Created") return fail("This lease is not waiting for a deposit.", 409);
      if (!isUint(b.validAfter) || !isUint(b.validBefore) || !Number.isInteger(b.v) || !isHex(b.r, { strict: true }) || !isHex(b.s, { strict: true })) return fail("Invalid signature.");
      const validBefore = BigInt(b.validBefore);
      if (validBefore <= BigInt(now) || validBefore > BigInt(now + MAX_WINDOW)) return fail("The signature window must end within the next hour.");
      const args = [id, BigInt(b.validAfter), validBefore, Number(b.v), b.r as Hex, b.s as Hex] as const;
      await publicClient.simulateContract({ account: relayer, address: FAIRSETTLE, abi: fairSettleAbi, functionName: "lodge", args });
      hash = await send(relayer, FAIRSETTLE, fairSettleAbi, "lodge", [...args]);
    } else if (b.kind === "respond") {
      if (lease.state !== "Claimed") return fail("This lease is not waiting for a response.", 409);
      if (!isUint(b.acceptMask) || !isUint(b.deadline) || !isHex(b.noteHash, { strict: true }) || b.noteHash.length !== 66 || !isHex(b.signature, { strict: true })) return fail("Invalid signature.");
      const deadline = BigInt(b.deadline);
      if (deadline <= BigInt(now) || deadline > BigInt(now + MAX_WINDOW)) return fail("The signature window must end within the next hour.");
      parseSignature(b.signature as Hex);
      const args = [id, BigInt(b.acceptMask), b.noteHash as Hex, deadline, b.signature as Hex] as const;
      await publicClient.simulateContract({ account: relayer, address: FAIRSETTLE, abi: fairSettleAbi, functionName: "respondWithSig", args });
      hash = await send(relayer, FAIRSETTLE, fairSettleAbi, "respondWithSig", [...args]);
    } else {
      return fail("Unknown request.");
    }
    return json({ hash, chainId: chain.id });
  } catch (err) {
    return fail(reasonOf(err), 422);
  } finally {
    setTimeout(() => release(`send:${id}`), 15_000);
  }
}

