# Fair Settle: director.md

**STATUS (2026-12-08, later): DEPLOYED + PROVEN on testnet. FairSettle `0xd208e9Ae1a9f48b35E393d6713910b0653DFBC71` (block 5171011). Site LIVE https://fair-settle.vercel.app (+ /proof). All 8 payoff rows run on testnet, director re-read every lease's payouts from chain and recomputed by hand: all match (8a93080). Repo public, CI + keeper green. Referee = OpenAI gpt-5.5. README + JUDGE.md + mobile /proof + revert decoding done (f448068, deployed). Cold judge review running. Next: fix review findings, owner UAT, film, submit by 2026-12-10 22:00 UTC. Optional: re-run row 5 with owner's real photos.**

Hackathon: QDay Aevum Builder Challenge #1 (DoraHacks, https://dorahacks.io/hackathon/qday/detail). **Deadline 2026-12-11 08:00 UTC** (internal target: submit by 2026-12-10 22:00 UTC). Prizes $800/$500/$200. Top 5 present live on 2026-12-15.
Research: `Desktop/skill/idea-research/qday-aevum-builder-challenge-idea-research.md` (the idea was called Handback; the owner renamed it **Fair Settle** on 2026-12-07). Run 2 (Pricefall) was considered and set aside by the owner; the director agreed (close call; Fair Settle has the stronger pain and the stronger fit with the rubric's agent and safety criteria).

## Rules for any director taking over
- Follow `Desktop/skill/master director skill.txt`. Sub-agents build (Sonnet for code, Haiku for small mechanical tasks); the director reviews the evidence before accepting a PASS.
- Commit at checkpoints without asking; scan for secrets first; **never add Claude as co-author** (no Co-Authored-By lines).
- The owner does faucet claims, captchas and anything with their personal accounts. Testnet only.
- Change this file's STATUS line in the same commit as any log entry that changes the picture.
- Keep it simple: no extra features, no unnecessary defensive code. Find the root cause before fixing.
- Never claim Fair Settle is a "new idea" or the "first": deposit escrow has prior art (about 60 repos since 2020, Rentible, FairNest). The edge is the mechanism (silence rules, photo fingerprints, claim bond, bounded referee).

## Wallets (testnet only; keys in the gitignored `.env`)
- Deployer: `0xF0cB8c790Ee30B63BfF6AFE743457bb9F5940760` (needs tQDAY + tUSD8 from the Discord faucet)
- Referee service key: `0xB42F57E0998a798D8c44c0c2c3A46e5b65323737` (gas only; on-chain it can only call `decide` on leases that name it)
- Relayer: `0xab59Ee24C97591F3E1a5362413D48790959D612D` (gas only; submits tenant signatures)

## Network facts (from the official starter kit, github.com/qday-io/aevum-starter-kit)
Chain 44005, RPC `https://rpc-test.qday.info` (HTTPS only), explorer `https://explorer-test.qday.info`, gas token tQDAY, **Shanghai EVM** (no TSTORE/MCOPY, no OZ `*Transient`), legacy transactions, `eth_getLogs` limited to 1,000 blocks. tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals, EIP-2612 + EIP-3009, EIP-712 domain name "tUSD8" version "2". Multicall3 `0xcA11bde05977b3631167028862bE2a173976CA11`. Explorer verification is broken: link the exact commit instead. Faucet: Discord `/faucet` gives 1 tQDAY + 5 tUSD8 once per account (account must be older than 30 days).

## Phase 1: DEFINE

**Product:** Fair Settle, rental security deposits held by a contract with fixed, fair rules.
**Intended user:** landlords and tenants who already hold stablecoins (coliving and nomad rentals, landlords in dollarised rental markets); the same mechanism fits car, equipment and venue deposits.
**Core problem:** about one renter in four struggles to get the deposit back. Landlords go silent, claim vaguely or keep it all; disputes take weeks.
**Core promise:** the landlord can never sit on the deposit; the part nobody disputes comes back at once; the disputed part is decided by an AI referee before a deadline, and the contract only lets that referee split the disputed amount between the two parties.

**Core Outcome:** "Fair Settle is only genuinely working when a tenant's real tUSD8 deposit, after a real landlord claim and a real dispute, **lands back in the right wallets in the amounts the rules and the referee's decision say**, with the undisputed part returned before the dispute is decided, and nobody operating anything by hand."

**Real user journey (primary acceptance test):**
1. Landlord opens the app, connects a wallet, creates a lease: tenant address, deposit, end date, move-in photos (uploaded; fingerprints committed).
2. Landlord sends the tenant the lease link.
3. Tenant opens the link, sees the terms and the move-in photos, and pays the deposit with one signature (gasless). The signature also accepts the move-in photos.
4. The lease ends. Both upload move-out photos (fingerprints committed).
5. Landlord files a claim: up to 8 items, each with an amount and the photos it relies on, plus a bond if required.
6. Tenant accepts some items and disputes the rest, with one signature (gasless). The undisputed money moves in the same transaction.
7. The referee decides each disputed item and writes its reasons; money and bond move.
8. Both see the final settlement, every step with an explorer link.
Timeout paths: landlord never claims → anyone returns the deposit; tenant never answers → the claim goes to the referee; referee never decides → disputed money returns to the tenant.

## Mechanism (the spec builders implement; every row needs a test)

Lease terms, fixed at creation: landlord, tenant, referee, deposit D, moveInRoot, endDate, claimWindow, responseWindow, decideWindow. Testnet allows windows in minutes (labelled "demo timing" in the UI); defaults are days.

States: `Created → Active → Claimed → Disputed → Settled` (plus `Cancelled`, and `Settled` reached from several states).

| Function | Who | When | Effect |
| --- | --- | --- | --- |
| `createLease(terms)` | landlord | any time | stores terms, state Created |
| `cancel(id)` | landlord | Created | Cancelled |
| `lodge(id, validAfter, validBefore, v, r, s)` | anyone (relayer) | Created, before endDate | `receiveWithAuthorization(tenant → contract, D)` with **nonce = termsHash(id)**, so the tenant's signature accepts every term including moveInRoot. State Active |
| `setMoveOut(id, root)` | landlord or tenant (own slot) | Active, after endDate, before claim deadline | stores that party's move-out root once |
| `claim(id, amounts[], evidenceRoots[])` | landlord | Active, endDate < now ≤ endDate + claimWindow | 1 to 8 items, each amount > 0, sum C ≤ D, each evidence root must equal moveInRoot or a stored move-out root. Bond B = 25% × max(0, C − D/10), pulled from the landlord (`transferFrom`, landlord approves first). State Claimed, responseDeadline = now + responseWindow |
| `respond(id, acceptMask)` / `respondWithSig(id, acceptMask, deadline, sig)` | tenant (or relayer with the tenant's EIP-712 signature) | Claimed, ≤ responseDeadline | A = sum of accepted items → landlord; D − C → tenant; X = C − A. If X = 0: bond → landlord, Settled. Else Disputed, decideDeadline = now + decideWindow |
| `decide(id, awards[], reasonHash)` | referee of that lease only | Disputed, ≤ decideDeadline | award[i] ≤ amount[i] for disputed items, 0 for accepted. W = sum → landlord, X − W → tenant. Bond: landlord gets B × W / X, tenant gets the rest. Settled |
| `settle(id)` | **anyone** | timeouts | (a) Active and now > endDate + claimWindow, no claim: D → tenant, Settled. (b) Claimed and now > responseDeadline: D − C → tenant, all items disputed, Disputed with decideDeadline = responseDeadline + decideWindow. (c) Disputed and now > decideDeadline: X → tenant, B → landlord, Settled |
| `proposeRelease(id, toLandlord)` / `acceptRelease(id)` | landlord or tenant, then the other | Active or Claimed | toLandlord → landlord, rest + any bond as owed → tenant/landlord, Settled |
| `proposeReferee(id, new)` / `acceptReferee(id)` | landlord or tenant, then the other | before Settled | replaces the referee (revocation) |

Checks order: state first, then time windows against the stored deadlines, then amounts. Every transfer uses SafeERC20. State is written before transfers. Invariant: for every lease, total paid out = D + B, and the contract's tUSD8 balance equals the sum of open deposits and bonds.

**Payoff table** (from the research doc, revision 1, plus review round 2):

| Terminal state | Landlord | Tenant |
| --- | --- | --- |
| Mutual release L | L (+ bond back if any) | D − L |
| No claim by the deadline | 0 | D |
| Claim C, tenant accepts all | C, bond back | D − C |
| Claim C, tenant silent | after decide: W + B·W/C | D − C at once, then C − W + B·(1 − W/C) |
| Claim C, accepts A, disputes X | A at once, then W + B·W/X | D − C at once, then X − W + B·(1 − W/X) |
| Referee silent | A only, bond back | D − A |
| Lease never paid | nothing | nothing |

**Review round 2 fixes adopted (2026-12-07):**
1. Move-in photos are agreed by both: the tenant's lodge signature covers moveInRoot (nonce = termsHash). Move-out sets stay self-asserted: each party uploads its own, and the video says so out loud. Photos are taken or uploaded in the app; the app records capture time, which is a hint, not proof.
2. Bond raised to 25% of the amount above 10% of D, and the referee rules **per item** (0 to that item's amount). An item whose evidence doesn't match a committed root is rejected by the contract at claim time. This removes "split the difference" anchoring on the total.
3. Odds stated conditionally: about 10% for top 5 if 40 builds are submitted, about 4% if 100. Recount on 10 Dec.

**Cheapest dodges and their answers:** claim everything (bond + per-item review + tenant silence goes to the referee); stall by silence (each side's silence has a defined outcome); freeze the deposit (bounded by windows + bond); crony referee (both sign the referee in terms; replacement needs both); prompt injection in evidence or claim text (the worst case is a wrong award within the disputed items; shown in the demo); fake move-out photos (disclosed limit; both sides can upload); fresh landlord addresses (no landlord record in the MVP; not claimed).

## Claim → mechanism → proof ledger

| Claim | Mechanism | Boundary | Required proof | Status |
| --- | --- | --- | --- | --- |
| The landlord can't sit on the deposit | No landlord withdraw; `settle` (a) is public | Contract | testnet: timeout lease settled by a third party | PROVEN testnet lease 1 (settle a by third party) |
| Undisputed money comes back at once | `respond` pays D − C and A in the same tx | Contract | testnet tx showing both transfers | PROVEN testnet leases 4, 6, 7 (respond tx transfers) |
| Silence never costs the tenant the deposit | `settle` (b) sends all items to the referee | Contract | test + testnet | PROVEN testnet lease 3 (settle b then decide) |
| The contract only lets the referee split the disputed items between the two parties | `decide` checks msg.sender = lease.referee, award ≤ item, recipients fixed | Contract | adversarial tests: wrong sender, over-award, accepted item | PROVEN unit tests; testnet decides on leases 3, 4, 7 within bounds |
| Move-in photos are agreed by both | nonce = termsHash includes moveInRoot | Contract + tUSD8 | test: changed root → signature fails | PROVEN unit test (changed root fails) |
| Evidence can't be swapped later | claim evidence root must match a committed root; the referee service refuses photos whose hash isn't in the root | Contract (roots) + service (photos) | test + referee run with a doctored photo | PROVEN testnet lease 7 (doctored photo listed unverified, excluded) |
| Greedy claims cost the landlord | bond split by award share | Contract | testnet decide moving bond | PROVEN testnet leases 4, 7 (bond split by award share) |
| No gas for the tenant | EIP-3009 lodge + EIP-712 respond via relayer | Relayer (fallback: direct calls) | live lodge from a wallet with 0 tQDAY | PROVEN testnet: tenant had 0 tQDAY for leases 1-7 |
| The referee ignores injected instructions | fixed system prompt; evidence passed as data; awards bounded on-chain anyway | Service (soft) + contract (hard bound) | live run with an injected line | PROVEN (soft) testnet lease 4: injection ignored; hard bound by contract |

## Rubric → artifact (judges see each in under a minute)
- UX: live app, two roles, countdowns, plain states. Mobile check.
- Demo: explorer links for every payoff row on the Proof page; 2-minute film.
- Docs: README with a mermaid flow, env vars, addresses, payoff table, limits; JUDGE.md.
- Innovation: the bounded referee and the silence rules shown in the film.
- Technical: Foundry unit + fork + invariant tests, green CI badge.
- Utility: pain figures, statutory analogs, pricing line.
- Safety: scoped referee key, revocation, timeouts, prompt-injection case, payoff table.

## Scope
- **NOW:** contract above; web (landing + app: create lease, lease page with role-aware actions, photo upload with fingerprints, claim, respond, timeline, proof); `/api/relay` (lodge, respond), `/api/upload` (photos), `/api/referee` (decide); keeper (GitHub Actions every 5 minutes + "anyone can settle" buttons); tests; CI; README; film.
- **NEXT:** AI-drafted claim items for the landlord; email reminders.
- **LATER:** landlord records, multiple dispute types, yield on deposits, scheme partnerships.
- **Cut on purpose:** landlord reputation, multi-lease dashboards.

## Architecture (decided)
- `contracts/`: Foundry, Solidity 0.8.x, `evm_version = "shanghai"`, OpenZeppelin (SafeERC20, EIP712, ECDSA; no Transient).
- `web/`: Vite + React 19 + TypeScript + viem with an injected wallet (the owner's Spacefill pattern: hand-drawn SVG, CSS motion, scroll reveal, landing + app, live strip read from chain). Design follows `Desktop/skill/design-skill` and the editorial-ui skill. Fair Settle keeps its own identity.
- `web/api/`: Vercel functions: relay, upload (Vercel Blob), referee (Claude, vision; signs `decide` with the referee key).
- Keeper: `.github/workflows/keeper.yml` (cron every 5 minutes) calls `settle` on due leases and pings the referee for disputed ones.

## Orders
- 01 contracts: `orders/01-contracts.md`

## Log
- 2026-12-07: owner picked Fair Settle (ex-Handback). Director read the master skill, studied the Spacefill UI, set up the repo and wallets, wrote DEFINE.
- 2026-12-07: order 01 (contracts, Sonnet) and order 02 (web + API, Sonnet) running in parallel. Spec changes sent to 01: `claimDocHash` on claim, `noteHash` on respond, `createdBlock` stored, leaseId indexed. Note: forge libs landed at repo-root `lib/` (submodules); review at order 01 report. Aevum ~1 block/s (measured), gas 1 gwei.
- 2026-12-07: security pass found a settle(b) hole (late settle could starve the referee); fixed, test added (69 tests). Order 02 + fix pass 02b accepted (build green, no secrets): df8ab2c. Order 03 keeper accepted: 588327e. Mobile clipping was a headless-Chrome 500 px artifact; DOM shows no overflow.
- 2026-12-08: owner claimed faucet (1 tQDAY, 5 tUSD8). Deployed FairSettle (above). Sent 0.3 tQDAY each to referee (0xc77e49ed...) and relayer (0xd8355a64...). Keeper key = relayer key. Owner's only model key is OpenAI: referee moves to gpt-5.5 via order 04; .env var renamed OPENAI_API_KEY. Vercel CLI overwrote web/.env.local; its file moved to web/.env.vercel (gitignored).
- 2026-12-08: order 04 accepted (99b81c1). Vercel deployed; owner approved turning off Vercel Authentication (done via API, ssoProtection null). Production alias fair-settle.vercel.app. Keeper dispatched once on GitHub: green. Order 05 (testnet proof) dispatched (Sonnet).
- 2026-12-08: order 05 accepted after on-chain check (leases 0-8; lease 5 = orphan from a tenant underfunding, cancelled, not in proof). 3 real model calls. Landlord gas 0.0144 tQDAY. Order 06 dispatched.
- 2026-12-08: order 06 accepted (removed an unattributed quote from the README that could read as a testimonial). Prod deploys need `vercel alias set <deployment> fair-settle.vercel.app` after each `vercel deploy --prod` (run from web/). Cold judge review dispatched (Sonnet, read-only).
- Owner asked for: Discord faucet to the deployer; OK to reuse the Anthropic key from Desktop/porter/.env for the referee; real room photos (move-in clean, move-out with a mark).

## Security pass before deploy (order 01, 2026-12-07, director, critical-bug + audit lenses)
Read FairSettle.sol in full against the payoff table.
- Reentrancy: every money path is nonReentrant, state is written before transfers, SafeERC20. PASS.
- Signature binding: lodge nonce = termsHash (chainid, contract, id, every term); receiveWithAuthorization can only be pulled by the contract. respondWithSig is EIP-712 over (id, mask, noteHash, deadline); replay blocked by the Claimed state. PASS.
- Division by zero in decide: Disputed always has disputed > 0 (items have amount > 0; respond only enters Disputed with disputed > 0). PASS.
- Bounded loops (8 items). PASS.
- **FINDING (fixed in order 01b):** settle (b) set decideDeadline = responseDeadline + decideWindow, so a late settle(b) could leave the referee no time and settle (c) would hand the whole claim to the silent tenant (a profitable dodge). Fix: decideDeadline = settle time + decideWindow.
- Disclosed limit: tUSD8 is USDC-style; if the token ever blacklisted a party, transfers to them would revert and that lease would be stuck (testnet token; noted in README).
