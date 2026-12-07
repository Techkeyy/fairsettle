// Documents stored next to the chain data. Their hashes are what the contract commits to.
import type { Hex } from "viem";

/** Claim doc: item descriptions in the same order as the on-chain items. claimDocHash = keccak256(its exact text). */
export type ClaimDoc = { version: 1; leaseId: string; items: { description: string }[] };
/** Tenant note: the free-text statement. noteHash = keccak256(its exact text), or zero when there is none. */
export type NoteDoc = { version: 1; leaseId: string; statement: string };

export type Decision = {
  version: 1;
  leaseId: string;
  model: string;
  items: { index: number; amount: string; disputed: boolean; award: string; reason: string }[];
  summary: string;
  unverified: string[];
  decidedAt: string;
};

export type ApiError = { error: string };
export type RelayResponse = { hash: Hex };
