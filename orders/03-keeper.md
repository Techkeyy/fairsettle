# Builder order 03: keeper (timeouts + referee wake-up)

**Authoritative status:** the FairSettle contract is done (`contracts/src/FairSettle.sol`, ABI in `contracts/out/FairSettle.sol/FairSettle.json` after `forge build`). Not yet deployed. The web app (order 02) owns `web/`, including `web/api/referee.ts`, which decides a disputed lease when POSTed `{ leaseId }`.

**Why:** every timeout in Fair Settle is public (`settle(id)`), and anyone can trigger it from the app. The keeper makes sure nobody has to: it calls `settle` when a timeout is due and wakes the referee for disputed leases.

## Objective
`keeper/keeper.mjs` (plain Node 22+, ESM, dependency: `viem` only; own `keeper/package.json`) and `.github/workflows/keeper.yml`.

## Behaviour (one pass per run, then exit)
1. Read `leaseCount()` and `getLease(i)` for every lease (use viem multicall with Multicall3 `0xcA11bde05977b3631167028862bE2a173976CA11`).
2. Using the chain's latest block timestamp, find due timeouts exactly as `settle` defines them:
   - Active and now > endDate + claimWindow;
   - Claimed and now > responseDeadline;
   - Disputed and now > decideDeadline.
   For each, simulate `settle(id)` and send it (legacy tx) from `KEEPER_PRIVATE_KEY`. Wait for each receipt. Log the tx hash.
3. For every lease that is Disputed and not past decideDeadline (including ones that just became Disputed in step 2), POST `{ leaseId }` to `REFEREE_URL` (for example `https://<site>/api/referee`). Log the response status. Never retry in a loop; the next run tries again.
4. Exit 0 even if one lease fails (log it); exit 1 only if the RPC is unreachable.

Env: `RPC_URL` (default `https://rpc-test.qday.info`), `FAIRSETTLE_ADDRESS`, `KEEPER_PRIVATE_KEY`, `REFEREE_URL`. If `FAIRSETTLE_ADDRESS` is missing, print "not configured" and exit 0.

## Workflow
`.github/workflows/keeper.yml`: `schedule: cron "*/5 * * * *"` plus `workflow_dispatch`; Node 22; `cd keeper && npm ci && node keeper.mjs`; env from repository secrets with the same names. Commit a `keeper/package-lock.json` so `npm ci` works.

## Test
Run it once against a local Shanghai anvil fork of Aevum with the contract deployed, a lease whose claim window has passed, and an anvil key: show it settles the lease and that a second run finds nothing due. Use `anvil --fork-url https://rpc-test.qday.info --hardfork shanghai --chain-id 440050 --port 8577`, deploy with `forge script contracts/script/Deploy.s.sol` (read it first), and create the lease with `cast send`. For `REFEREE_URL` in the test, point at a URL that returns 404 and show it logs and continues.

## Must not change
`contracts/`, `web/`, `director.md`, `.env`.

## Stop conditions
STOP and report if the local fork cannot be started or the deploy script fails.

## Report
Files, the exact commands you ran, and the log output of both keeper runs.
