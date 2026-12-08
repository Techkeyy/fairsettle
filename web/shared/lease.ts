// One place that turns the contract's getLease tuple into the shape the site and the API use.
// If the real ABI names a field differently, this is the only file to adapt.
import type { Address, Hex } from "viem";

export const STATES = ["Created", "Active", "Claimed", "Disputed", "Settled", "Cancelled"] as const;
export type StateName = (typeof STATES)[number];

export type Lease = {
  id: bigint;
  landlord: Address;
  tenant: Address;
  referee: Address;
  deposit: bigint;
  moveInRoot: Hex;
  endDate: number;
  claimWindow: number;
  responseWindow: number;
  decideWindow: number;
  state: StateName;
  responseDeadline: number;
  decideDeadline: number;
  landlordMoveOut: Hex;
  tenantMoveOut: Hex;
  amounts: bigint[];
  evidenceRoots: Hex[];
  bond: bigint;
  acceptMask: bigint;
  claimDocHash: Hex;
  noteHash: Hex;
  createdBlock: bigint;
  claimTotal: bigint;
  paidLandlord: bigint;
  paidTenant: bigint;
  releaseProposer: Address;
  releaseToLandlord: bigint;
  refereeProposer: Address;
  proposedReferee: Address;
};

export const ZERO32: Hex = "0x0000000000000000000000000000000000000000000000000000000000000000";
export const ZERO_ADDR: Address = "0x0000000000000000000000000000000000000000";
export const isZero = (h?: string) => !h || /^0x0*$/.test(h);

/** The contract's LeaseView (see FairSettle.getLease), with timestamps as numbers and the state as a name. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toLease(id: bigint, r: any): Lease {
  return {
    id,
    landlord: r.landlord,
    tenant: r.tenant,
    referee: r.referee,
    deposit: r.deposit,
    moveInRoot: r.moveInRoot,
    endDate: Number(r.endDate),
    claimWindow: Number(r.claimWindow),
    responseWindow: Number(r.responseWindow),
    decideWindow: Number(r.decideWindow),
    state: STATES[Number(r.state)] ?? "Created",
    responseDeadline: Number(r.responseDeadline),
    decideDeadline: Number(r.decideDeadline),
    landlordMoveOut: r.landlordMoveOut,
    tenantMoveOut: r.tenantMoveOut,
    amounts: [...r.amounts],
    evidenceRoots: [...r.evidenceRoots],
    bond: r.bond,
    acceptMask: r.acceptMask,
    claimDocHash: r.claimDocHash,
    noteHash: r.noteHash,
    createdBlock: BigInt(r.createdBlock),
    claimTotal: r.claimTotal,
    paidLandlord: r.paidLandlord,
    paidTenant: r.paidTenant,
    releaseProposer: r.releaseProposer,
    releaseToLandlord: r.releaseToLandlord,
    refereeProposer: r.refereeProposer,
    proposedReferee: r.proposedReferee,
  };
}

export const acceptedTotal = (l: Lease) => l.amounts.reduce((a, b, i) => (((l.acceptMask >> BigInt(i)) & 1n) === 1n ? a + b : a), 0n);
export const disputedTotal = (l: Lease) => l.claimTotal - acceptedTotal(l);
/** Bond rule: 25% of the claim above 10% of the deposit. */
export const bondFor = (deposit: bigint, claim: bigint) => (claim > deposit / 10n ? ((claim - deposit / 10n) * 25n) / 100n : 0n);

/**
 * Where the landlord's claim bond went, computed exactly as the contract does.
 * `awards` is the Decided event's per-item awards when the referee ruled; without it a settled lease returned the bond
 * (everything accepted, mutual release, or referee silent).
 */
export function bondSplit(bond: bigint, disputed: bigint, awards?: bigint[]) {
  if (bond === 0n) return { kind: "none" as const, toLandlord: 0n, toTenant: 0n, won: 0n, disputed };
  if (!awards || disputed === 0n) return { kind: "returned" as const, toLandlord: bond, toTenant: 0n, won: 0n, disputed };
  const won = awards.reduce((a, b) => a + b, 0n);
  const toLandlord = (bond * won) / disputed;
  return { kind: "split" as const, toLandlord, toTenant: bond - toLandlord, won, disputed };
}
