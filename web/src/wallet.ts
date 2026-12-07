import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createWalletClient, custom, type Address, type EIP1193Provider, type Hex, type WalletClient } from "viem";
import { chain, CHAIN_ID } from "./config";
import { eth } from "./chain";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export const hasWallet = () => typeof window !== "undefined" && !!window.ethereum;

export class WalletError extends Error {
  constructor(
    message: string,
    public cancelled = false,
  ) {
    super(message);
  }
}

// ---- the connected account, shared by every component ----
let account: Address | undefined;
const subs = new Set<() => void>();
const set = (a: Address | undefined) => {
  account = a;
  subs.forEach((f) => f());
};
export const useAccount = () =>
  useSyncExternalStore(
    (f) => {
      listen();
      subs.add(f);
      return () => subs.delete(f);
    },
    () => account,
  );

let listening = false;
/** Follows account changes made in the wallet. Safe to call often; the wallet may inject itself late. */
function listen() {
  if (listening || typeof window === "undefined" || !window.ethereum) return;
  listening = true;
  // Pick up an already authorised account without opening any prompt.
  window.ethereum
    .request({ method: "eth_accounts" })
    .then((a) => set((a as Address[])[0]))
    .catch(() => {});
  window.ethereum.on?.("accountsChanged", (a: unknown) => set((a as Address[])[0]));
}
listen();

const codeOf = (e: unknown) => (e as { code?: number; cause?: { code?: number } }).code ?? (e as { cause?: { code?: number } }).cause?.code;

/** Connects, then makes sure the wallet is on the right chain (adding it if needed). */
export async function connect(): Promise<{ client: WalletClient; account: Address }> {
  if (!window.ethereum) throw new WalletError("No wallet found in this browser. Install a wallet extension such as MetaMask, then reload.");
  listen();
  const client = createWalletClient({ chain, transport: custom(window.ethereum) });
  let accounts: Address[];
  try {
    accounts = await client.requestAddresses();
  } catch (e) {
    throw mapError(e);
  }
  try {
    await client.switchChain({ id: CHAIN_ID });
  } catch (e) {
    const c = codeOf(e);
    if (c === 4902 || c === -32603) {
      try {
        await client.addChain({ chain });
      } catch (e2) {
        throw mapError(e2);
      }
    } else throw mapError(e);
  }
  set(accounts[0]);
  return { client, account: accounts[0] };
}

const REVERTS: Record<string, string> = {
  NoSuchLease: "That lease does not exist.",
  ZeroAddress: "An address was empty.",
  ZeroDeposit: "The deposit must be more than zero.",
  BadEndDate: "The end date must be in the future.",
  BadWindow: "Each window must be between 1 minute and 60 days.",
  BadParty: "The landlord, the tenant and the referee must be three different addresses.",
  NotLandlord: "Only the landlord can do this.",
  NotTenant: "Only the tenant can do this.",
  NotParty: "Only the landlord or the tenant can do this.",
  NotReferee: "Only this lease's referee can do this.",
  WrongState: "The lease is not in the right state for this. Someone may have just acted. Reload the page.",
  OutOfWindow: "This is outside the allowed time window.",
  TooLate: "The deadline for this step has passed.",
  NothingDue: "Nothing is due on this lease yet.",
  BadItems: "A claim needs between 1 and 8 items.",
  ZeroAmount: "Every item needs an amount above zero.",
  OverDeposit: "The total is more than the deposit.",
  BadEvidence: "An item cites photos that were not committed for this lease.",
  ZeroDocHash: "The claim document is missing.",
  ZeroRoot: "A photo set cannot be empty.",
  AlreadySet: "Your move-out photos are already set. They cannot be changed.",
  BadMask: "That selection does not match the claim items.",
  BadAwards: "That decision is not allowed for this claim.",
  SignatureExpired: "The signature expired. Sign again.",
  BadSignature: "The signature does not match the tenant. Sign again with the tenant's wallet.",
  NoProposal: "There is no open proposal.",
  NotCounterparty: "The other party has to accept a proposal, not the one who made it.",
};

export function mapError(e: unknown): WalletError {
  const any = e as { name?: string; code?: number; shortMessage?: string; message?: string; walk?: (f: (x: unknown) => boolean) => unknown };
  if (e instanceof WalletError) return e;
  const rejected =
    any.code === 4001 ||
    any.name === "UserRejectedRequestError" ||
    !!any.walk?.((x) => (x as { name?: string })?.name === "UserRejectedRequestError" || (x as { code?: number })?.code === 4001);
  if (rejected) return new WalletError("Cancelled in your wallet. Nothing changed.", true);
  const revert = any.walk?.((x) => (x as { data?: { errorName?: string } })?.data?.errorName !== undefined) as { data?: { errorName?: string } } | undefined;
  const name = revert?.data?.errorName;
  if (name) return new WalletError(`${REVERTS[name] ?? `The contract refused it (${name}).`} Nothing changed.`);
  if (/insufficient funds|exceeds the balance/i.test(any.message ?? "")) return new WalletError("Your wallet does not have enough tQDAY for the network fee. Nothing changed.");
  if (/exceeds balance|transfer amount exceeds/i.test(any.message ?? "")) return new WalletError("Your wallet does not have enough tUSD8. Nothing changed.");
  return new WalletError(any.shortMessage ?? any.message ?? "That did not work. Nothing changed.");
}

// ---- running an action with honest status ----
export type Phase = "idle" | "wallet" | "pending" | "done" | "failed";
export type Status = { phase: Phase; message?: string; hash?: Hex };

export type Ctx = { say: (m: string) => void; waitFor: (hash: Hex) => Promise<void> };

/** Success is shown only after the receipt says success. */
export async function waitReceipt(hash: Hex): Promise<void> {
  let r;
  try {
    r = await eth.waitForTransactionReceipt({ hash, timeout: 120_000 });
  } catch {
    throw new WalletError("Sent, but this page could not confirm it. Check the transaction before trying again.");
  }
  if (r.status !== "success") throw new WalletError("The transaction was included but failed on chain. Nothing changed.");
}

export function useAction(onDone?: () => void) {
  const [status, setStatus] = useState<Status>({ phase: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const put = (s: Status) => alive.current && setStatus(s);
  /** `fn` returns the hash of the transaction whose receipt decides success, or void when it already waited. */
  const run = async (fn: (ctx: Ctx) => Promise<Hex | void>) => {
    put({ phase: "wallet", message: "Waiting for your wallet" });
    try {
      const ctx: Ctx = {
        say: (m) => put({ phase: "wallet", message: m }),
        waitFor: async (h) => {
          put({ phase: "pending", message: "Waiting for the chain to confirm", hash: h });
          await waitReceipt(h);
        },
      };
      const hash = await fn(ctx);
      if (hash) {
        put({ phase: "pending", message: "Waiting for the chain to confirm", hash });
        await waitReceipt(hash);
      }
      put({ phase: "done", message: "Confirmed", hash: hash || undefined });
      onDone?.();
    } catch (e) {
      put({ phase: "failed", message: mapError(e).message });
    }
  };
  return { status, run, reset: () => put({ phase: "idle" }) };
}
