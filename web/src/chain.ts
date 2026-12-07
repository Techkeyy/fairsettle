import { createPublicClient, http, type Address, type Hex } from "viem";
import { fairSettleAbi } from "../shared/abi";
import { MAX_LOG_RANGE } from "../shared/chain";
import { toLease, type Lease } from "../shared/lease";
import { chain, DEPLOY_BLOCK, FAIRSETTLE, RPC_URL } from "./config";

export const eth = createPublicClient({ chain, transport: http(RPC_URL), batch: { multicall: true } });

export async function readCount(): Promise<number> {
  if (!FAIRSETTLE) return 0;
  return Number(await eth.readContract({ address: FAIRSETTLE, abi: fairSettleAbi, functionName: "leaseCount" }));
}

export async function readLease(id: bigint): Promise<Lease> {
  if (!FAIRSETTLE) throw new Error("not deployed");
  const r = await eth.readContract({ address: FAIRSETTLE, abi: fairSettleAbi, functionName: "getLease", args: [id] });
  return toLease(id, r);
}

/** Every lease, newest first, read with one Multicall3 call. */
export async function readAllLeases(): Promise<Lease[]> {
  if (!FAIRSETTLE) return [];
  const n = await readCount();
  if (n === 0) return [];
  const ids = Array.from({ length: n }, (_, i) => BigInt(i));
  const res = await eth.multicall({
    contracts: ids.map((id) => ({ address: FAIRSETTLE!, abi: fairSettleAbi, functionName: "getLease", args: [id] }) as const),
    allowFailure: true,
  });
  const out: Lease[] = [];
  res.forEach((r, i) => {
    if (r.status === "success") out.push(toLease(ids[i], r.result));
  });
  return out.reverse();
}

export type Ev = { name: string; id: bigint; args: Record<string, unknown>; block: bigint; tx: Hex; index: number };

const events = fairSettleAbi.filter((x) => x.type === "event");

/** Contract events from `fromBlock`, in chunks of 1,000 blocks (the RPC limit). Optionally one lease only. */
export async function readEvents(fromBlock: bigint, opts: { leaseId?: bigint; maxBlocks?: bigint } = {}): Promise<Ev[]> {
  if (!FAIRSETTLE) return [];
  const head = await eth.getBlockNumber();
  let start = fromBlock < DEPLOY_BLOCK ? DEPLOY_BLOCK : fromBlock;
  if (opts.maxBlocks && head - start > opts.maxBlocks) start = head - opts.maxBlocks;
  const ranges: [bigint, bigint][] = [];
  for (let s = start; s <= head; s += MAX_LOG_RANGE) ranges.push([s, s + MAX_LOG_RANGE - 1n > head ? head : s + MAX_LOG_RANGE - 1n]);
  const out: Ev[] = [];
  // A few chunks at a time, to stay friendly with the public RPC.
  for (let i = 0; i < ranges.length; i += 4) {
    const parts = await Promise.all(
      ranges.slice(i, i + 4).map(([a, b]) =>
        eth.getLogs({ address: FAIRSETTLE as Address, events, fromBlock: a, toBlock: b, args: opts.leaseId !== undefined ? ({ id: opts.leaseId } as never) : undefined }),
      ),
    );
    for (const logs of parts)
      for (const l of logs) {
        const args = (l as unknown as { args: Record<string, unknown> }).args ?? {};
        out.push({ name: (l as unknown as { eventName: string }).eventName, id: args.id as bigint, args, block: l.blockNumber, tx: l.transactionHash, index: l.logIndex });
      }
  }
  return out.sort((a, b) => (a.block === b.block ? a.index - b.index : a.block < b.block ? -1 : 1));
}
