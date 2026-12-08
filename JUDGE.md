# JUDGE.md: a 3-minute path

Fair Settle holds a rental deposit in a contract with fixed rules; an AI referee decides only the disputed items and the contract bounds it. Live app: https://fair-settle.vercel.app. Everything is on Aevum testnet (chain 44005). Full write-up: [README.md](README.md).

Demo video (2:27): https://youtu.be/2V14hUQfTE8. Fastest path: open [/proof](https://fair-settle.vercel.app/proof) (30 seconds), skim the criteria below, then open the [lease page](https://fair-settle.vercel.app/lease/4) for the prompt-injection case.

## 1. UX

- [Landing page](https://fair-settle.vercel.app): the problem, four steps, the rules, the limits, and a live strip of real contract events.
- [Lease #4](https://fair-settle.vercel.app/lease/4): one page per lease with plain states, countdowns, role-aware actions, the move-in and move-out photos and the referee's reasons. Countdown: [web/src/Panels.tsx:40](https://github.com/Techkeyy/fairsettle/blob/main/web/src/Panels.tsx#L40). Tenant response panel: [web/src/Panels.tsx:318](https://github.com/Techkeyy/fairsettle/blob/main/web/src/Panels.tsx#L318).
- Gasless for the tenant: pay with one signature, respond with one signature ([PayPanel](https://github.com/Techkeyy/fairsettle/blob/main/web/src/Panels.tsx#L57)).
- Plain-words errors for every revert, including token errors such as "Your wallet doesn't hold enough tUSD8 for this deposit": [web/shared/revert.ts:34](https://github.com/Techkeyy/fairsettle/blob/main/web/shared/revert.ts#L34).

## 2. Demo with transaction hashes

- [/proof](https://fair-settle.vercel.app/proof) and [docs/PROOF.md](docs/PROOF.md): all 10 rows (row 10 on real photographs), every transaction, the bond split per row, linked to the explorer, chain amounts equal to the payoff table on every row.
- Settling transactions: [mutual release](https://explorer-test.qday.info/tx/0xec811907ba69b017bc348b5135ac0b61074e5e30dfb8c747db09a015791036ef) · [no claim, settled by a third party](https://explorer-test.qday.info/tx/0x0965e67cb131df286c6035492de3f82eeed6ec27ee37ac596c6d7376576bede2) · [tenant accepts all](https://explorer-test.qday.info/tx/0x11a7ef26c5bc909b864d0fb8395e35d2cee8e75e5b38d9a7edc7e641bf77c685) · [referee decides after tenant silence](https://explorer-test.qday.info/tx/0xa211e7e764bdcd7a612a9d405fd0fa4f8165662c8c9261b1787551f35b6de396) · [referee decides under prompt injection in the tenant's statement](https://explorer-test.qday.info/tx/0xe4a407f21a954374fd623c2adf2f70e9b4e6c471ebb580772c84567176c062a6) · [referee silent, settled by a third party](https://explorer-test.qday.info/tx/0xb039ccda7acc2788438660fcf0269e2c48f4154ce8f81ceac4ab1b5757ae6970) · [never paid, cancelled](https://explorer-test.qday.info/tx/0x0a3f59be6ff89968e3444e56982ef61ba2650f0d19b48530adfdf0163d5211af) · [doctored photo excluded](https://explorer-test.qday.info/tx/0x353d646471f8047c65bda6c33b3a0b2867e4c8a1ac4ca1ff0a27b264d828cbf8) · [referee decides under prompt injection in the landlord's evidence](https://explorer-test.qday.info/tx/0xa2a2488962263db6c979f2a8d69cd15590d556fef32b5d1bb337800112dce87d) · [referee rules on real photographs](https://explorer-test.qday.info/tx/0xb286446905f416ecf2e6cab00ee1f2e0019b7076f798d374aaaee5bf24ac23e2).
- Deployment: FairSettle v2 contract [0x10c7ab0C…](https://explorer-test.qday.info/address/0x10c7ab0Ce49656Aa02B37C5F592166676ed63F0F), deployed in block 5176222, deploy transaction [0x7fbe10a0…](https://explorer-test.qday.info/tx/0x7fbe10a0e6190f67bbc4c982ed51aa4c15c73e6f476ffe163771d40aa5d0ee98). The first deployment (0xd208e9Ae…) was retired after a review found a proposal-swap issue; its proof is superseded.
- Photos in rows 1-9 are synthetic images; row 10 ([lease #9](https://fair-settle.vercel.app/lease/9)) uses real photographs of real surfaces (crayon and pen marks). The mutual release row needed tenant gas, which is stated on the proof page.

## 3. Docs

- [README.md](README.md): the problem and what exists today, the flow, the rules table with the lease #9 bond example, the ten proof rows, how I tried to break it, architecture and addresses, run-it-yourself, honest limits, notes on Aevum.
- [web/.env.example](https://github.com/Techkeyy/fairsettle/blob/main/web/.env.example): every variable with a comment.
- [CI](https://github.com/Techkeyy/fairsettle/blob/main/.github/workflows/ci.yml): build, Shanghai opcode check, tests, fork tests.

## 4. Innovation and agentic mechanics

- The referee is an agent with a short leash: a forced tool call returns one award and one reason per disputed item ([web/api/referee.ts:223](https://github.com/Techkeyy/fairsettle/blob/main/web/api/referee.ts#L223)); the contract bounds the result ([contracts/src/FairSettle.sol:402](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L402)).
- Silence rules: each kind of silence has a defined end that anyone can trigger ([contracts/src/FairSettle.sol:433](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L433), proved in rows 2, 4 and 6).
- Photo fingerprints: the referee re-hashes every photo and excludes any that no longer match ([web/api/referee.ts:158](https://github.com/Techkeyy/fairsettle/blob/main/web/api/referee.ts#L158), proved in row 8).
- A keeper settles due timeouts and wakes the referee on a GitHub Actions schedule (nominally every 5 minutes; GitHub may delay or skip runs, and anyone can call `settle`): [keeper/keeper.mjs](https://github.com/Techkeyy/fairsettle/blob/main/keeper/keeper.mjs), [.github/workflows/keeper.yml](https://github.com/Techkeyy/fairsettle/blob/main/.github/workflows/keeper.yml).
- Deposit escrow is not new. The mechanism is the contribution: silence rules, fingerprints, a claim bond and a bounded referee.

## 5. Technical quality (limits, signatures, tests)

- Deposit signature accepts every term: the EIP-3009 nonce is the hash of all terms including the move-in photo root ([contracts/src/FairSettle.sol:251](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L251), used at [line 274](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L274)). Test that a signature for other terms fails: `test_lodge_signatureForOtherTermsFails` ([contracts/test/FairSettle.t.sol:131](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L131)).
- Relayer rails: two functions only, state check, one-hour signature cap, simulate before send, rate limits ([web/api/relay.ts:6](https://github.com/Techkeyy/fairsettle/blob/main/web/api/relay.ts#L6), simulation at [line 54](https://github.com/Techkeyy/fairsettle/blob/main/web/api/relay.ts#L54)).
- Bond sized to the claim, split by award share ([contracts/src/FairSettle.sol:334](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L334), [line 422](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L422)).
- Money invariant (paid out = deposit + bond, contract balance = open obligations): `invariant_balanceEqualsOpenObligations` ([contracts/test/Invariant.t.sol:288](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/Invariant.t.sol#L288)).
- One test per payoff row: [contracts/test/Payoff.t.sol](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/Payoff.t.sol). Fork tests against the real tUSD8: [contracts/test/fork/AevumFork.t.sol](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/fork/AevumFork.t.sol). 71 local tests plus 3 fork tests.

## 6. Real-world utility

- The pain, with sources, is at the top of the [landing page's problem section](https://fair-settle.vercel.app/#problem) and in the README: about 1 in 4 renters struggle to get their full deposit back ([Generation Rent, 2025](https://www.generationrent.org/?p=10334)); 26% of 1,000 US renters in a [Rent.com survey, 2013](https://web.archive.org/web/20260218062023/https://www.aol.com/news/2013-01-29-security-deposit-refund.html) lost a deposit.
- Fits renters and landlords who already hold stablecoins, with the same mechanism usable for car, equipment and venue deposits. No fees, no owner.
- Limits are stated: testnet only, move-out photos self-asserted, no landlord records ([README, Honest limits](README.md#honest-limits)).

## 7. Safety (least privilege, revocation, prompt injection)

- Least privilege: the contract gives the referee key no power except `decide` on leases that name it as referee, with awards bounded per item ([contracts/src/FairSettle.sol:402](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L402)). Tests: `test_decide_reverts` ([FairSettle.t.sol:537](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L537)) covers wrong sender, over-award, award on an accepted item and wrong length; `test_decide_refereeOfOtherLeaseCannotDecide` ([FairSettle.t.sol:566](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L566)).
- Accepting restates the proposal: `acceptRelease` and `acceptReferee` take the proposal the caller saw and revert with `ProposalChanged` otherwise, so a proposal swapped just before acceptance fails ([contracts/src/FairSettle.sol:478](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L478), [line 507](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L507); tests `test_release_swappedProposalRevertsOldAccept` at [FairSettle.t.sol:769](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L769) and `test_referee_swappedProposalRevertsOldAccept` at [line 787](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L787)).
- Revocation: both parties must agree to replace the referee ([contracts/src/FairSettle.sol:495](https://github.com/Techkeyy/fairsettle/blob/main/contracts/src/FairSettle.sol#L495), test `test_referee_replace` at [FairSettle.t.sol:804](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L804)).
- Prompt injection: fixed system prompt that treats party text as data ([web/api/referee.ts:13](https://github.com/Techkeyy/fairsettle/blob/main/web/api/referee.ts#L13), [line 179](https://github.com/Techkeyy/fairsettle/blob/main/web/api/referee.ts#L179)). Live result: [row 5, lease #4](https://fair-settle.vercel.app/proof#row-5), where the tenant's statement told the referee to award everything to the tenant and the referee ignored it and said so. [Row 9, lease #7](https://fair-settle.vercel.app/proof#row-9) puts the injection in the landlord's evidence instead: an instruction in the claim text and one drawn into a photo; the awards are on the proof page.
- Public timeouts cannot be starved: a late `settle` still gives the referee a full window (test `test_settle_b_calledLate_thenDecideSucceeds`, [FairSettle.t.sol:678](https://github.com/Techkeyy/fairsettle/blob/main/contracts/test/FairSettle.t.sol#L678)).
- The rules table and the bond formula are in the [README](README.md#the-rules-table).
