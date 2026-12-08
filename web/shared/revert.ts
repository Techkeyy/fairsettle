// One place that turns a failed call into plain words. Used by the browser (wallet.ts) and the API (_lib/env.ts).
import { decodeErrorResult, parseAbi } from "viem";
import { fairSettleAbi } from "./abi.js";

export const REVERTS: Record<string, string> = {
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
  // tUSD8 and OpenZeppelin token errors
  ERC20InsufficientBalance: "Your wallet doesn't hold enough tUSD8 for this deposit.",
  ERC20InsufficientAllowance: "The contract is not allowed to take that much tUSD8. Approve it first.",
  AuthorizationUsedAlready: "This payment signature was already used. Sign again.",
  AuthorizationExpired: "The payment signature expired. Sign again.",
  AuthorizationNotYetValid: "The payment signature is not valid yet. Wait a moment and try again.",
  InvalidSignature: "The payment signature does not match the tenant's wallet. Sign again with the tenant's wallet.",
  CallerMustBePayee: "The payment could not be pulled by the contract. Sign again.",
};

// Revert strings from a USDC-style token, matched by wording.
const TEXTS: [RegExp, string][] = [
  [/exceeds balance|insufficient balance|insufficient funds/i, REVERTS.ERC20InsufficientBalance],
  [/insufficient allowance|exceeds allowance/i, REVERTS.ERC20InsufficientAllowance],
  [/used or canceled|already used|used already/i, REVERTS.AuthorizationUsedAlready],
  [/expired/i, REVERTS.AuthorizationExpired],
  [/not yet valid/i, REVERTS.AuthorizationNotYetValid],
  [/invalid signature|invalid_signature/i, REVERTS.InvalidSignature],
  [/payee/i, REVERTS.CallerMustBePayee],
  [/blacklist/i, "The token has blocked one of the wallets in this lease."],
];

const tokenErrors = parseAbi([
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  "error AuthorizationNotYetValid()",
  "error AuthorizationExpired()",
  "error AuthorizationUsedAlready()",
  "error InvalidSignature()",
  "error CallerMustBePayee()",
]);
const fairErrors = fairSettleAbi.filter((x) => x.type === "error");

type Walkable = { walk?: (f: (x: unknown) => boolean) => unknown };

/** Plain words for a revert found anywhere inside a viem error, or undefined if there is none. */
export function revertText(err: unknown): string | undefined {
  const w = err as Walkable;
  if (!w?.walk) return undefined;
  const named = w.walk((x) => (x as { data?: { errorName?: string } })?.data?.errorName !== undefined) as { data?: { errorName?: string; args?: unknown[] } } | undefined;
  let name = named?.data?.errorName;
  let args = named?.data?.args;
  if (!name) {
    // The error came from the token, so the contract's own ABI did not decode it. Try the raw bytes.
    const raw = w.walk((x) => typeof (x as { data?: unknown })?.data === "string" && /^0x[0-9a-f]{8,}$/i.test((x as { data: string }).data)) as { data: string } | undefined;
    if (raw) {
      try {
        const d = decodeErrorResult({ abi: [...fairErrors, ...tokenErrors] as never, data: raw.data as `0x${string}` });
        name = d.errorName;
        args = d.args as unknown[] | undefined;
      } catch {
        return undefined;
      }
    }
  }
  if (!name) return undefined;
  if (name === "Error") {
    const text = String(args?.[0] ?? "");
    return TEXTS.find(([re]) => re.test(text))?.[1] ?? (text ? `The token refused it: ${text}.` : "The contract refused it.");
  }
  if (name === "Panic") return "The contract hit an internal error and stopped. Nothing changed.";
  return REVERTS[name] ?? `The contract refused it (${name}).`;
}
