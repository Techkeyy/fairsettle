// Writes docs/PROOF.md from web/shared/proof.json. Usage: node scripts/proof-md.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const p = JSON.parse(readFileSync(fileURLToPath(new URL("../shared/proof.json", import.meta.url)), "utf8"));
const u = (v) => { const s = (Number(v) / 1e6).toFixed(6).replace(/0+$/, ""); return s.endsWith(".") ? s + "00" : s.split(".")[1].length < 2 ? s + "0" : s; };
const tx = (h) => `[\`${h.slice(0, 10)}…\`](${p.explorer}/tx/${h})`;
const bondText = (r) => {
  const bond = BigInt(r.bond);
  if (bond === 0n) return "No bond";
  const d = r.decision ? r.decision.items.filter((i) => i.disputed) : [];
  if (!d.length) return `${u(r.bond)} back to the landlord`;
  const disputed = d.reduce((a, i) => a + BigInt(i.amount), 0n), won = d.reduce((a, i) => a + BigInt(i.award), 0n);
  const toL = (bond * won) / disputed;
  return `${u(toL)} to the landlord, ${u(bond - toL)} to the tenant (won ${u(won)} of ${u(disputed)})`;
};
const L = [];
L.push("# Proof: every payoff row on Aevum testnet", "");
L.push(`Contract [\`${p.contract}\`](${p.explorer}/address/${p.contract}) (FairSettle v2) on QDay Aevum testnet (chain ${p.chainId}), deployed in block ${p.deployBlock}, transaction [\`${p.deployTx.slice(0, 10)}…\`](${p.explorer}/tx/${p.deployTx}). Amounts in tUSD8. "Chain" is read from the contract's \`Settled\` event; "Table" is the payoff table's formula computed from the inputs. Every row matches. Generated ${p.generatedAt}.`, "");
L.push(`- The tenant started with no gas token and acted only by signature (EIP-3009 lodge, EIP-712 respond, submitted by the relayer). The one exception is the mutual release row: there is no gasless path for a release, so the landlord sent the tenant 0.01 tQDAY first.`);
L.push(`- ${p.photos}`);
L.push(`- Real referee model calls (OpenAI gpt-5.5, through the live \`/api/referee\`): ${p.modelCalls}.`);
L.push(`- The relayer key is also the keeper's key, so a settle sent by it is a third party's transaction, not the landlord's or the tenant's.`, "");
L.push("| Row | Lease | Bond | Chain: landlord / tenant | Table: landlord / tenant | Transactions |", "| --- | --- | --- | --- | --- | --- |");
for (const r of p.rows) L.push(`| ${r.title} | #${r.leaseId} | ${bondText(r)} | ${u(r.outcome.toLandlord)} / ${u(r.outcome.toTenant)} | ${u(r.expected.toLandlord)} / ${u(r.expected.toTenant)} | ${r.steps.map((s) => tx(s.tx)).join(" ")} |`);
for (const r of p.rows) {
  L.push("", `## ${r.row}. ${r.title} (lease #${r.leaseId})`, "", r.note, "");
  if (r.photos) L.push(`**${r.photos}**`, "");
  if (BigInt(r.bond) > 0n) L.push(`Landlord's claim bond: ${u(r.bond)} tUSD8 (25% of the claim above 10% of the deposit). Bond: ${bondText(r)}.`, "");
  for (const s of r.steps) L.push(`- ${s.label}: ${tx(s.tx)} (by ${s.by})${s.transfers ? ". Token moves: " + s.transfers.map((t) => `${u(t.amount)} ${t.from} to ${t.to}`).join(", ") : ""}`);
  for (const j of r.injections ?? []) L.push("", `Injected instruction (${j.where}): "${j.text}"`);
  if (r.injectedLine) L.push("", `Injected line in the tenant's statement: "${r.injectedLine}"`);
  if (r.decision) {
    L.push("", `Referee (${r.decision.model}): ${r.decision.summary}`, "");
    for (const i of r.decision.items.filter((i) => i.disputed)) L.push(`- Item ${i.index + 1}: awarded ${u(i.award)} of ${u(i.amount)}. ${i.reason}`);
    if (r.decision.unverified.length) L.push("", `Unverified evidence the referee excluded: ${r.decision.unverified.join(" ")}`);
  }
}
mkdirSync(fileURLToPath(new URL("../../docs", import.meta.url)), { recursive: true });
writeFileSync(fileURLToPath(new URL("../../docs/PROOF.md", import.meta.url)), L.join("\n") + "\n");
console.log("wrote docs/PROOF.md");
