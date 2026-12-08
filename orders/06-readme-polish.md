# Builder order 06: README, JUDGE.md, and two small web fixes

**Authoritative status:** everything is live and proven on Aevum testnet. Contract `0xd208e9Ae1a9f48b35E393d6713910b0653DFBC71` (deploy block 5171011, deploy tx `0x74c74f9c5922d864a2b48465a1f83393e793b743f8649e41583e78abb7708014`). Site https://fair-settle.vercel.app (note: fairsettle.vercel.app is NOT ours). Repo https://github.com/Techkeyy/fairsettle. All 8 payoff rows ran on testnet: `docs/PROOF.md` and `web/shared/proof.json`, live at https://fair-settle.vercel.app/proof. Referee = OpenAI gpt-5.5, bounded on-chain. Keeper = GitHub Actions cron. CI green. There is no README yet.

Hackathon: QDay Aevum Builder Challenge #1 (DoraHacks). The 7 judging criteria, unweighted: UX; demo with transaction hashes; docs; innovation and agentic mechanics; technical quality (session keys, limits); real-world utility; safety (least privilege, revocation, prompt injection). Read director.md fully (product, mechanism, payoff table, claims ledger, honest limits, dodges); do not edit it.

## Part A: README.md (repo root) and JUDGE.md
Follow `C:\Users\HomePC\Desktop\skill\perfect-readme\` (read all of it first). Also apply its guidance on honesty: never call the idea "new", "first" or "novel"; state limits plainly.
README must include: one-line what it is + live link + proof link + CI badge (`.github/workflows/ci.yml`); the problem with the three sourced facts used on the landing page (read `web/src/Landing.tsx` for the exact figures and sources; do not invent figures); how it works (mermaid flow of the lease lifecycle and the silence rules); the payoff table; proof (the table from docs/PROOF.md with explorer links, or a short version plus a link); the AI referee and its hard bounds (what the key can and cannot do, prompt injection result from rows 5 and 8, doctored photo exclusion); safety and revocation (replace referee by both parties, public timeouts, relayer rails, keys); architecture (contract, web, API functions, keeper) with addresses; run it yourself (contracts tests incl. fork; web dev with local fork; env vars from `web/.env.example`); honest limits (move-out photos self-asserted, capture time is a hint, testnet only, referee is a model and can be wrong within the disputed items, per-instance rate limits, explorer verification broken so link the commit); credits (Aevum starter kit MIT, PQA Labs; OpenZeppelin). Keep it scannable.
JUDGE.md: a 3-minute path for a judge mapped to each of the 7 criteria, each with a direct link (live page, tx, file:line, test name). Verify every file path and line you cite exists.

## Part B: web fixes
1. `/proof` on narrow screens (< 700 px): the table collapses into rows without column labels, so numbers are unreadable. Make each row a labelled card on mobile (Lease, Landlord gets, Tenant gets, Table says, and a "matches" mark), keep the desktop table. Check at 375 px and 1280 px.
2. `/api/relay`: a failed lodge returns "The contract refused it (Error). Nothing changed." Decode the revert properly (custom errors from the FairSettle ABI, and tUSD8 errors such as insufficient balance / authorization used / expired) into plain words, e.g. "Your wallet doesn't hold enough tUSD8 for this deposit. Nothing changed." Apply the same decoding wherever the app shows a revert.
`pnpm build` passes. No long dashes in any copy.

## Must not change
`contracts/`, `keeper/`, `director.md`, `orders/`, `.env`.

## Report
Files changed, README section list, JUDGE.md links verified (list them), screenshots paths at 375 and 1280 for /proof, and the before/after relay message.
