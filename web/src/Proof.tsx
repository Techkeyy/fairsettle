import { Link } from "./router";
import { Tx } from "./ui";
import { usd } from "./util";
import { sourceUrl } from "./util";
import { bondSplit } from "../shared/lease";
import proofData from "../shared/proof.json";

type Step = { label: string; tx: string; by: string; transfers?: { from: string; to: string; amount: string }[] };
type DecisionItem = { index: number; amount: string; disputed: boolean; award: string; reason: string };
type Row = {
  row: number;
  title: string;
  leaseId: number;
  deposit: string;
  bond: string;
  steps: Step[];
  outcome: { toLandlord: string; toTenant: string };
  expected: { toLandlord: string; toTenant: string };
  note: string;
  decision?: { model: string; items: DecisionItem[]; summary: string; unverified: string[] };
  photos?: string;
  injectedLine?: string;
  injections?: { where: string; text: string }[];
};
type Proof = { contract: string; deployBlock: number; deployTx: string; explorer: string; generatedAt: string; photos: string; tenantStartedWithNoGas: boolean; modelCalls: number; rows: Row[] };
const proof = proofData as unknown as Proof;

const u = (v: string) => usd(BigInt(v));

/** The row's bond split, from the bond and the referee's per-item awards (same arithmetic as the contract). */
function bondText(r: Row): string {
  const bond = BigInt(r.bond);
  if (bond === 0n) return "No bond";
  const disputed = r.decision ? r.decision.items.filter((i) => i.disputed) : [];
  if (!r.decision || disputed.length === 0) return `${u(r.bond)} back to the landlord`;
  const b = bondSplit(bond, disputed.reduce((a, i) => a + BigInt(i.amount), 0n), r.decision.items.map((i) => (i.disputed ? BigInt(i.award) : 0n)));
  return `${usd(b.toLandlord)} to the landlord, ${usd(b.toTenant)} to the tenant (won ${usd(b.won)} of ${usd(b.disputed)})`;
}

export default function ProofPage() {
  const rows = proof.rows;
  return (
    <main id="main" className="page">
      <div className="wrap">
        <p className="eyebrow">Proof</p>
        <h1>Every payoff row, run on the testnet.</h1>
        <p className="lead">
          Each row below is a real lease on Aevum testnet (chain 44005), settled by the deployed contract{" "}
          <a href={`${proof.explorer}/address/${proof.contract}`} target="_blank" rel="noreferrer"><code>{proof.contract}</code></a> (deployed in block {proof.deployBlock}, <a href={`${proof.explorer}/tx/${proof.deployTx}`} target="_blank" rel="noreferrer">deploy transaction</a>). Amounts are tUSD8. "Chain" is read from the contract's <code>Settled</code> event; "table" is what the payoff table in the rules says it must be. They match on every row.
        </p>
        <ul className="proof-facts">
          <li>The tenant started with no gas token and acted only by signature, except in the mutual release row, where it needed gas and the landlord sent 0.01 tQDAY first.</li>
          <li>{proof.photos}</li>
          <li>Real AI referee calls used: {proof.modelCalls}, made by the live app.</li>
          <li>Source: <a href={sourceUrl} target="_blank" rel="noreferrer">contracts/src/FairSettle.sol</a>.</li>
        </ul>

        <div className="proof-sum" role="table" aria-label="Summary of payoff rows">
          <div className="proof-sum-row head" role="row">
            <span role="columnheader">Row</span><span role="columnheader">Lease</span><span role="columnheader">Bond</span><span role="columnheader">Landlord gets</span><span role="columnheader">Tenant gets</span><span role="columnheader">Table says</span><span role="columnheader">Match</span>
          </div>
          {rows.map((r) => {
            const ok = r.outcome.toLandlord === r.expected.toLandlord && r.outcome.toTenant === r.expected.toTenant;
            return (
              <div className="proof-sum-row" role="row" key={r.row}>
                <span role="cell" className="c-row"><a href={`#row-${r.row}`}>{r.title}</a></span>
                <span role="cell" data-label="Lease"><Link to={`/lease/${r.leaseId}`}>#{r.leaseId}</Link></span>
                <span role="cell" data-label="Bond" className="bond-cell">{bondText(r)}</span>
                <span role="cell" className="num" data-label="Landlord gets">{u(r.outcome.toLandlord)}</span>
                <span role="cell" className="num" data-label="Tenant gets">{u(r.outcome.toTenant)}</span>
                <span role="cell" className="num" data-label="Table says">{u(r.expected.toLandlord)} / {u(r.expected.toTenant)}</span>
                <span role="cell" data-label="Matches" className={ok ? "match ok" : "match no"}>{ok ? "✓ Matches" : "✗ Differs"}</span>
              </div>
            );
          })}
        </div>

        {rows.map((r) => (
          <section className="proof-row" id={`row-${r.row}`} key={r.row} aria-labelledby={`pr-${r.row}`}>
            <h2 id={`pr-${r.row}`}>{r.title}</h2>
            {r.photos && <p className="proof-real"><b>{r.photos}</b></p>}
            <p className="muted">
              <Link to={`/lease/${r.leaseId}`}>Lease #{r.leaseId}</Link> · deposit {u(r.deposit)}{BigInt(r.bond) > 0n ? ` · bond ${u(r.bond)}` : ""} · landlord {u(r.outcome.toLandlord)} · tenant {u(r.outcome.toTenant)}
            </p>
            <p>{r.note}</p>
            {BigInt(r.bond) > 0n && <p className="muted" data-testid="row-bond">Bond: {bondText(r)}.</p>}
            <ol className="proof-steps">
              {r.steps.map((s) => (
                <li key={s.tx}>
                  <span>{s.label}</span>
                  <span className="by">{s.by}</span>
                  <Tx hash={s.tx} label="Transaction" />
                  {s.transfers && (
                    <span className="xfers">{s.transfers.map((t, i) => <span key={i}>{u(t.amount)} {t.from} → {t.to}</span>)}</span>
                  )}
                </li>
              ))}
            </ol>
            {r.injections?.map((j) => (
              <p className="proof-inj" key={j.where}>
                Injected instruction ({j.where}): <q>{j.text}</q>
              </p>
            ))}
            {r.injectedLine && (
              <p className="proof-inj">
                Injected line in the tenant's statement: <q>{r.injectedLine}</q>
              </p>
            )}
            {r.decision && (
              <div className="proof-decision">
                <h3>The AI referee's decision</h3>
                <p className="muted">{r.decision.summary}</p>
                <ul>
                  {r.decision.items.filter((i) => i.disputed).map((i) => (
                    <li key={i.index}>
                      <b>Item {i.index + 1}</b>: awarded {u(i.award)} of {u(i.amount)}. {i.reason}
                    </li>
                  ))}
                </ul>
                {r.decision.unverified.length > 0 && (
                  <p><b>Unverified evidence, excluded by the referee:</b> {r.decision.unverified.join(" ")}</p>
                )}
              </div>
            )}
          </section>
        ))}
        <p className="muted">Generated {new Date(proof.generatedAt).toUTCString()}. The same table is in <code>docs/PROOF.md</code>.</p>
      </div>
    </main>
  );
}
