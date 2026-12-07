# Builder order 01: FairSettle contract, tests, deploy script

**Authoritative status:** empty repo at `C:\Users\HomePC\Desktop\fairsettle`. Product and mechanism are defined in `director.md` (read the whole "Mechanism" section and the payoff table; it is the spec). No code exists yet.

**Why this phase exists:** the contract holds the money and enforces every rule the product promises. Everything else (web, relayer, referee) is built against it, so it must be right first.

## Objective
Create `contracts/` (Foundry) with `src/FairSettle.sol`, complete tests, and a deploy script for Aevum testnet.

## Reference
The official starter kit is cloned at `C:\Users\HomePC\AppData\Local\Temp\aevum-kit-src\aevum-starter-kit` (MIT, PQA Labs). Read `contracts/` there: `Checkout.sol` (the EIP-3009 `receiveWithAuthorization` pattern), `mocks/MockUSD8.sol` (same domain and EIP-3009 as real tUSD8), `test/Signing.sol`, `test/fork/AevumFork.t.sol`, `foundry.toml`, `script/Deploy.s.sol`, and `tools/check-shanghai.mjs`. You may copy `MockUSD8.sol`, `Signing.sol` and the Shanghai check. Keep their MIT headers and add a top comment naming the source ("from Aevum Starter Kit, MIT, PQA Labs"). Do not copy Checkout's logic; write FairSettle fresh.

## Required mechanism (exactly as in director.md)
- Token: tUSD8 address passed to the constructor (immutable).
- `createLease(Terms)` where Terms = tenant, referee, deposit, moveInRoot (bytes32), endDate, claimWindow, responseWindow, decideWindow. Landlord = msg.sender. Require deposit > 0, endDate > now, windows ≥ 60 seconds and ≤ 60 days, referee and tenant non-zero and distinct from the landlord. Emit `LeaseCreated(id, landlord, tenant, referee, deposit, moveInRoot, endDate, windows…)`.
- `termsHash(id)` view: `keccak256(abi.encode(block.chainid, address(this), id, landlord, tenant, referee, deposit, moveInRoot, endDate, claimWindow, responseWindow, decideWindow))`.
- `lodge(id, validAfter, validBefore, v, r, s)`: anyone may call; state Created; now < endDate; calls `receiveWithAuthorization(tenant, address(this), deposit, validAfter, validBefore, termsHash(id), v, r, s)`. Active. Emit `Lodged`.
- `cancel(id)`: landlord, Created only.
- `setMoveOut(id, root)`: landlord or tenant sets their own slot once; Active; endDate ≤ now ≤ endDate + claimWindow. Emit.
- `claim(id, uint256[] amounts, bytes32[] evidenceRoots)`: landlord; Active; endDate < now ≤ endDate + claimWindow; 1..8 items; each amount > 0; sum C ≤ D; each evidence root ∈ {moveInRoot, landlordMoveOut, tenantMoveOut} and non-zero. Bond B = (C − D/10) × 25 / 100 when C > D/10, else 0; pulled via `safeTransferFrom(landlord)`. Store items. Claimed; responseDeadline = now + responseWindow. Emit `Claimed(id, amounts, evidenceRoots, bond)`.
- `respond(id, uint256 acceptMask)` by tenant, and `respondWithSig(id, acceptMask, deadline, signature)` with EIP-712 typed data `Respond(uint256 leaseId,uint256 acceptMask,uint256 deadline)` signed by the tenant (OZ `EIP712` + `ECDSA`, domain name "FairSettle", version "1"). Claimed; now ≤ responseDeadline. Pays A to the landlord and D − C to the tenant; X = C − A. If X = 0, the bond goes back to the landlord and the lease is Settled; otherwise Disputed with decideDeadline = now + decideWindow. Mask bits above the item count must be zero. Emit `Responded(id, acceptMask, accepted, disputed)`.
- `decide(id, uint256[] awards, bytes32 reasonHash)`: msg.sender == lease.referee; Disputed; now ≤ decideDeadline; awards.length == items; accepted items must have award 0; disputed items award ≤ amount. W = sum. Pays W + bond×W/X (rounded down) to the landlord, the rest of X + bond to the tenant. Settled. Emit `Decided(id, awards, reasonHash, toLandlord, toTenant)`.
- `settle(id)`: anyone; the three timeout cases (a), (b), (c) from director.md. Revert if nothing is due. Emit `SettledByTimeout(id, kind)`.
- `proposeRelease(id, toLandlord)` / `acceptRelease(id)`: either party proposes, the other accepts (the same amount); Active or Claimed; toLandlord ≤ D. Bond (if Claimed) back to the landlord. Settled.
- `proposeReferee(id, newReferee)` / `acceptReferee(id)`: either party proposes, the other accepts; before Settled; new referee non-zero and not a party.
- Views the web needs: `getLease(id)` returning everything (terms, state, deadlines, roots, items, bond, accepted mask, pending proposals), `leaseCount()`. Use `uint64` timestamps if it keeps things simple; correctness first.
- Final emitted event on every terminal path: `Settled(id, toLandlord, toTenant)` with the totals for the whole lease (deposit + bond), so the web can read outcomes from one event.

Rules: Solidity ^0.8.24, `evm_version = "shanghai"`, OpenZeppelin contracts via `forge install` (no `*Transient`, no ReentrancyGuardTransient; plain `ReentrancyGuard` is fine). State changes before transfers. SafeERC20 everywhere. Custom errors. Keep it short and readable: no upgradeability, no owner, no pause, no fees.

## Tests required (`forge test` must be green)
1. **Unit:** every function's happy path and every revert (wrong caller, wrong state, early, late, over-award, award on an accepted item, mask bits beyond items, evidence root not committed, more than 8 items, C > D, double lodge, signature for changed terms fails, replayed respond signature fails, expired respond signature).
2. **Payoff table:** one test per row of the director.md payoff table, asserting exact balances for landlord, tenant and contract (use amounts that exercise rounding, e.g. D = 1_000_000, C = 333_333).
3. **Order and timing:** decide after the deadline reverts and `settle` (c) applies; respond after the deadline reverts and `settle` (b) applies; claim after the claim window reverts and `settle` (a) applies; settle before any deadline reverts.
4. **Invariant / fuzz:** a handler that drives random leases through random paths; invariant: contract tUSD8 balance == sum of (deposit + bond) of non-settled leases minus what was already paid out of them; and per settled lease, toLandlord + toTenant == D + B.
5. **Fork test** (`test/fork/`, skipped when no RPC env): against real tUSD8 on a local fork of Aevum (`anvil --fork-url https://rpc-test.qday.info --hardfork shanghai`), lodge with a real EIP-3009 signature from a dealt account, claim, respond, decide.
6. Shanghai check: build output contains no Cancun opcodes (copy the kit's check, wire it into a `make check` or a short script).

## Deploy
`script/Deploy.s.sol` deploying FairSettle with the tUSD8 address, legacy transactions, reading `DEPLOYER_PRIVATE_KEY` from the root `.env`. **Do not deploy to Aevum testnet.** Deploy only to a local Shanghai fork to prove the script works. The director deploys to testnet after the audit pass.

## Must not change
`director.md`, `.env`, `.gitignore` (you may add lines to `.gitignore`).

## Security boundaries
Never print or commit private keys. Never send transactions to chain 44005.

## Stop conditions
STOP and report if: OpenZeppelin cannot be installed; the fork RPC is unreachable (then mark the fork test as not run, do not fake it); any payoff-table row cannot be made to balance exactly.

## Evidence required in your report
- File list.
- `forge test -vv` summary (counts, invariant runs) pasted as text.
- `forge build --sizes` line for FairSettle.
- The fork test output, or the exact error if unreachable.
- The Shanghai check output.
- A short list of any decision you made that the spec left open.
