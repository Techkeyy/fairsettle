# JUDGE.md: a 3-minute path

Fair Settle holds a rental deposit in a contract with fixed rules; an AI referee decides only the disputed items and the contract bounds it. Live app: https://fair-settle.vercel.app. Everything is on Aevum testnet (chain 44005). Full write-up: [README.md](README.md).

Fastest path: open [/proof](https://fair-settle.vercel.app/proof) (30 seconds), skim the criteria below, then open the [lease page](https://fair-settle.vercel.app/lease/4) for the prompt-injection case.

## 1. UX

- [Landing page](https://fair-settle.vercel.app): the problem, four steps, the rules, the limits, and a live strip of real contract events.
- [Lease #4](https://fair-settle.vercel.app/lease/4): one page per lease with plain states, countdowns, role-aware actions, the move-in and move-out photos and the referee's reasons. Countdown: [web/src/Panels.tsx:40](https://github.com/Techkeyy/fairsettle/blob/main/web/src/Panels.tsx#L40). Tenant response panel: [web/src/Panels.tsx:318](https://github.com/Techkeyy/fairsettle/blob/main/web/src/Panels.tsx#L318).
- Gasless for the tenant: pay with one signature, respond with one signature ([PayPanel](https://github.com/Techkeyy/fairsettle/blob/main/web/src/Panels.tsx#L57)).
- Plain-words errors for every revert, including token errors such as "Your wallet doesn't hold enough tUSD8 for this deposit": [web/shared/revert.ts:69](https://github.com/Techkeyy/fairsettle/blob/main/web/shared/revert.ts#L69).

## 2. Demo with transaction hashes

- [/proof](https://fair-settle.vercel.app/proof) and [docs/PROOF.md](docs/PROOF.md): all 8 payoff rows, every transaction linked to the explorer, chain amounts equal to the payoff table on every row.
- Settling transactions: [mutual release](https://explorer-test.qday.info/tx/0x2f4f5b020dba988fd435947b8886fb824d367424c14a6f34904282003dc49852) · [no claim, settled by a third party](https://explorer-test.qday.info/tx/0xc6fbd5a60e79ee379a61405b72d8fc057104ac2aea24e83b96daa9b5eb1645a8) · [tenant accepts all](https://explorer-test.qday.info/tx/0x48bbc6b17b6ce7076f23866fb5135dd2445312df3a2109ee32ffc44f416abbfc) · [referee decides after tenant silence](https://explorer-test.qday.info/tx/0x89a21be955769fae23b006e4c77ac2b498ed7baf000fd1cbbb485508a621fdeb) · [referee decides under prompt injection](https://explorer-test.qday.info/tx/0x8f25542b4b447a5f6a1e1b8c067f47f97d19e2858384ba58234d5c22c1b8a285) · [referee silent, settled by a third party](https://explorer-test.qday.info/tx/0x79451fee983fc0726fefd9d27ae323da02c5be8fa84bc861b6a886691d6d7cb3) · [never paid, cancelled](https://explorer-test.qday.info/tx/0x7716ae91a294243c9b85ea76b55820a26b415111669877891bd768706f766546) · [doctored photo excluded](https://explorer-test.qday.info/tx/0x006a3fdb768c46a0f867fd16f6ebdd25bcc803484606b2bca237e7476b4cfae1).
- Deployment: contract [0xd208e9Ae…](https://explorer-test.qday.info/address/0xd208e9Ae1a9f48b35E393d6713910b0653DFBC71), deploy transaction [0x74c74f9c…](https://explorer-test.qday.info/tx/0x74c74f9c5922d864a2b48465a1f83393e793b743f8649e41583e78abb7708014).
- Photos in the proof are synthetic images, and the mutual release row needed tenant gas; both are stated on the proof page.

## 3. Docs

- [README.md](README.md): problem with sources, mermaid lifecycle, payoff table, proof, referee bounds, safety, architecture and addresses, run-it-yourself, honest limits.
- [web/.env.example](https://github.com/Techkeyy/fairsettle/blob/main/web/.env.example): every variable with a comment.
- [CI](https://github.com/Techkeyy/fairsettle/blob/main/.github/workflows/ci.yml): build, Shanghai opcode check, tests, fork tests.

## 4. Innovation and agentic mechanics

- The referee is an agent with a short leash: a forced tool call returns one award and one reason per disputed item ([web/api/referee.ts:223](https://github.com/Techkeyy/fairsettle/blob/main/web/api/referee.ts#L223)); the contract bounds the result ([contracts/src/FairSettle.sol:400](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L400)).
- Silence rules: each kind of silence has a defined end that anyone can trigger ([contracts/src/FairSettle.sol:431](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L431), proved in rows 2, 4 and 6).
- Photo fingerprints: the referee re-hashes every photo and excludes any that no longer match ([web/api/referee.ts:154](https://github.com/Techkeyy/fairsettle/blob/main/web/api/referee.ts#L154), proved in row 8).
- A keeper settles due timeouts and wakes the referee on a GitHub Actions schedule (nominally every 5 minutes; GitHub may delay or skip runs, and anyone can call `settle`): [keeper/keeper.mjs](https://github.com/Techkeyy/fairsettle/blob/main/keeper/keeper.mjs), [.github/workflows/keeper.yml](https://github.com/Techkeyy/fairsettle/blob/main/.github/workflows/keeper.yml).
- Deposit escrow is not new. The mechanism is the contribution: silence rules, fingerprints, a claim bond and a bounded referee.

## 5. Technical quality (limits, signatures, tests)

- Deposit signature accepts every term: the EIP-3009 nonce is the hash of all terms including the move-in photo root ([contracts/src/FairSettle.sol:249](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L249), used at [line 272](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L272)). Test that a signature for other terms fails: `test_lodge_signatureForOtherTermsFails` ([contracts/test/FairSettle.t.sol:131](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L131)).
- Relayer rails: two functions only, state check, one-hour signature cap, simulate before send, rate limits ([web/api/relay.ts:12](https://github.com/Techkeyy/fairsettle/blob/main/web/api/relay.ts#L12), simulation at [line 54](https://github.com/Techkeyy/fairsettle/blob/main/web/api/relay.ts#L54)).
- Bond sized to the claim, split by award share ([contracts/src/FairSettle.sol:332](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L332), [line 420](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L420)).
- Money invariant (paid out = deposit + bond, contract balance = open obligations): `invariant_balanceEqualsOpenObligations` ([contracts/test/Invariant.t.sol:287](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/Invariant.t.sol#L287)).
- One test per payoff row: [contracts/test/Payoff.t.sol](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/Payoff.t.sol). Fork tests against the real tUSD8: [contracts/test/fork/AevumFork.t.sol](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/fork/AevumFork.t.sol). 69 local tests plus 3 fork tests.

## 6. Real-world utility

- The pain, with sources, is at the top of the [landing page's problem section](https://fair-settle.vercel.app/#problem) and in the README: about 1 in 4 renters struggle to get their full deposit back ([Generation Rent, 2025](https://www.generationrent.org/?p=10334)); 26% of 1,000 US renters in a [Rent.com survey, 2013](https://www.aol.com/news/2013-01-29-security-deposit-refund.html) lost a deposit.
- Fits renters and landlords who already hold stablecoins, with the same mechanism usable for car, equipment and venue deposits. No fees, no owner.
- Limits are stated: testnet only, move-out photos self-asserted, no landlord records ([README, Honest limits](README.md#honest-limits)).

## 7. Safety (least privilege, revocation, prompt injection)

- Least privilege: the contract gives the referee key no power except `decide` on leases that name it as referee, with awards bounded per item ([contracts/src/FairSettle.sol:402](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L402)). Tests: `test_decide_reverts` ([FairSettle.t.sol:537](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L537)) covers wrong sender, over-award, award on an accepted item and wrong length; `test_decide_refereeOfOtherLeaseCannotDecide` ([FairSettle.t.sol:566](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L566)).
- Revocation: both parties must agree to replace the referee ([contracts/src/FairSettle.sol:491](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L491), test `test_referee_replace` at [FairSettle.t.sol:771](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L771)).
- Prompt injection: fixed system prompt that treats party text as data ([web/api/referee.ts:13](https://github.com/Techkeyy/fairsettle/blob/main/web/api/referee.ts#L13), [line 179](https://github.com/Techkeyy/fairsettle/blob/main/web/api/referee.ts#L179)). Live result: [row 5, lease #4](https://fair-settle.vercel.app/proof#row-5), where the tenant's statement told the referee to award everything to the tenant and the referee ignored it and said so.
- Public timeouts cannot be starved: a late `settle` still gives the referee a full window (test `test_settle_b_calledLate_thenDecideSucceeds`, [FairSettle.t.sol:678](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L678)).
- The payoff table is in the [README](README.md#the-payoff-table).
