import { useCallback, useEffect, useRef, useState } from "react";
import type { Lease } from "../shared/lease";
import { readAllLeases, readEvents, readLease, type Ev } from "./chain";
import { FAIRSETTLE } from "./config";
import { nowSec } from "./util";

/** A clock that ticks every second, for countdowns. */
export function useNow(): number {
  const [n, setN] = useState(nowSec);
  useEffect(() => {
    const t = setInterval(() => setN(nowSec()), 1000);
    return () => clearInterval(t);
  }, []);
  return n;
}

type Async<T> = { data?: T; error?: string; loading: boolean; reload: () => void };

function usePolled<T>(load: () => Promise<T>, deps: unknown[], everyMs: number): Async<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let dead = false;
    const go = async () => {
      try {
        const v = await loadRef.current();
        if (!dead) {
          setData(v);
          setError(undefined);
        }
      } catch (e) {
        if (!dead) { console.error(e); setError("The network did not answer. Check your connection and try again."); }
      } finally {
        if (!dead) setLoading(false);
      }
    };
    go();
    const t = everyMs > 0 ? setInterval(go, everyMs) : undefined;
    return () => {
      dead = true;
      if (t) clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, everyMs]);
  return { data, error, loading, reload };
}

export const useLease = (id: bigint | undefined) =>
  usePolled<Lease | null>(async () => (id === undefined || !FAIRSETTLE ? null : await readLease(id).catch((e) => {
    if (/NoSuchLease/.test(String(e?.message ?? e)) || /reverted/i.test(String(e?.shortMessage ?? ""))) return null;
    throw e;
  })), [id?.toString()], 6000);

export const useLeases = () => usePolled<Lease[]>(readAllLeases, [], 12000);

export const useLeaseEvents = (lease?: Lease) =>
  usePolled<Ev[]>(async () => (lease ? await readEvents(lease.createdBlock, { leaseId: lease.id }) : []), [lease?.id.toString(), lease?.state, lease?.createdBlock.toString()], 0);

/** Recent contract events for the landing page (the last ~30,000 blocks, to keep the RPC calls few). */
export const useFeed = () => usePolled<Ev[]>(() => readEvents(0n, { maxBlocks: 30000n }), [], 20000);
