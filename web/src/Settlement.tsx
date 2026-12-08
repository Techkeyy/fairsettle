import { useEffect, useRef, useState } from "react";
import type { Hex } from "viem";
import { acceptedTotal, type Lease } from "../shared/lease";
import { readLease, type Ev } from "./chain";
import { Tx } from "./ui";
import { usd, windowText } from "./util";

type Seg = { key: "back" | "acc" | "toL" | "toT"; amount: bigint; title: string; sub: string; tx?: Hex };

type Model = { total: bigint; segs: Seg[]; rules: string[]; real: boolean; short?: boolean; leaseId?: bigint };

// Illustration used until a lease has settled by referee decision. Every number adds up: 600 + 100 + 225 + 150 = 1,075.
const EXAMPLE: Model = {
  real: false,
  total: 1_075_000_000n,
  segs: [
    { key: "back", amount: 600_000_000n, title: "Back to the tenant at once", sub: "Deposit minus the claim, paid when the tenant answers." },
    { key: "acc", amount: 100_000_000n, title: "Accepted by the tenant", sub: "Items the tenant agreed to, paid to the landlord at once." },
    { key: "toL", amount: 225_000_000n, title: "Referee: to the landlord", sub: "180.00 awarded plus 45.00 of the 75.00 bond." },
    { key: "toT", amount: 150_000_000n, title: "Referee: to the tenant", sub: "120.00 not awarded plus 30.00 of the bond." },
  ],
  rules: ["No claim in time: the whole deposit goes to the tenant", "Tenant silent: every item goes to the referee", "Referee silent: the disputed money goes to the tenant"],
};

// The proof run's lease with every segment (partial accept, dispute, bond): shown from the proof file, read back from chain.
type ProofRow = { row: number; leaseId: number; steps: { label: string; tx: string }[]; decision?: { items: { award: string }[] } };
// Loaded on demand so the landing bundle stays small.
const loadFeatured = () => import("../shared/proof.json").then((m) => (m.default as unknown as { rows: ProofRow[] }).rows.find((r) => r.row === 5));

function model(l: Lease, evs: Ev[]): Model {
  const D = l.deposit;
  const back = D - l.claimTotal;
  const acc = acceptedTotal(l);
  const toL = l.paidLandlord - acc;
  const toT = l.paidTenant - back;
  const resp = evs.find((e) => e.name === "Responded");
  const dec = evs.find((e) => e.name === "Decided");
  const won = dec ? (dec.args.awards as bigint[]).reduce((a, b) => a + b, 0n) : 0n;
  return build(l, { resp: resp?.tx, dec: dec?.tx, won, back, acc, toL, toT });
}

function build(l: Lease, x: { resp?: Hex; dec?: Hex; won: bigint; back: bigint; acc: bigint; toL: bigint; toT: bigint }): Model {
  const { resp, dec, won, back, acc, toL, toT } = x;
  const bondL = toL - won;
  return {
    real: true,
    short: Math.min(l.claimWindow, l.responseWindow, l.decideWindow) < 86400,
    leaseId: l.id,
    total: l.deposit + l.bond,
    segs: [
      { key: "back", amount: back, title: "Back to the tenant at once", sub: "Deposit minus the claim.", tx: resp },
      { key: "acc", amount: acc, title: "Accepted by the tenant", sub: "Paid to the landlord at once.", tx: resp },
      { key: "toL", amount: toL, title: "Referee: to the landlord", sub: `${usd(won)} awarded${bondL > 0n ? ` plus ${usd(bondL)} of the ${usd(l.bond)} bond` : ""}.`, tx: dec },
      { key: "toT", amount: toT, title: "Referee: to the tenant", sub: "Not awarded, plus the tenant's share of the bond.", tx: dec },
    ],
    rules: [
      `Landlord had ${windowText(l.claimWindow)} to claim`,
      `Tenant had ${windowText(l.responseWindow)} to answer, then every item goes to the referee`,
      `Referee had ${windowText(l.decideWindow)} to decide, then the disputed money goes to the tenant`,
    ],
  };
}

export default function Settlement({ feed, feedLoading, feedError }: { feed?: Ev[]; feedLoading: boolean; feedError?: string }) {
  const [real, setReal] = useState<Model | null>(null);
  const newest = feed?.filter((e) => e.name === "Decided").at(-1);
  useEffect(() => {
    let dead = false;
    loadFeatured()
      .then(async (featured) => {
        if (!featured) return false;
        const l = await readLease(BigInt(featured.leaseId));
        if (dead) return true;
        if (l.state !== "Settled") return false;
        const back = l.deposit - l.claimTotal, acc = acceptedTotal(l);
        const won = (featured.decision?.items ?? []).reduce((a, i) => a + BigInt(i.award), 0n);
        const tx = (start: string) => featured.steps.find((st) => st.label.startsWith(start))?.tx as Hex | undefined;
        setReal(build(l, { resp: tx("Tenant responds"), dec: tx("Referee decides"), won, back, acc, toL: l.paidLandlord - acc, toT: l.paidTenant - back }));
        return true;
      })
      .catch(() => false)
      .then((shown) => {
        if (shown || dead || !newest) return;
        readLease(newest.id)
          .then((l) => !dead && l.state === "Settled" && setReal(model(l, feed!.filter((e) => e.id === l.id))))
          .catch(() => {});
      });
    return () => {
      dead = true;
    };
  }, [newest?.id.toString(), newest?.tx]);

  const m = real ?? EXAMPLE;
  const ref = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState(0);
  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !("IntersectionObserver" in window)) return setLit(4);
    let timers: number[] = [];
    const io = new IntersectionObserver(
      (es) => {
        if (!es[0].isIntersecting) return;
        io.disconnect();
        timers = [1, 2, 3, 4].map((n) => window.setTimeout(() => setLit(n), n * 900));
      },
      { threshold: 0.4 },
    );
    if (ref.current) io.observe(ref.current);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []);

  const status = real ? `Lease ${real.leaseId} settled by the referee` : feedLoading ? "Reading the chain" : feedError ? "Chain unreadable, showing an example" : "Illustrative example";
  return (
    <div ref={ref}>
      <div className="settle-head">
        <p className="eyebrow" style={{ margin: 0 }}>{real ? "Read from chain" : "Not a real lease"}</p>
        <span className={`settle-tag ${real ? "live" : ""}`}>{status}</span>
      </div>
      <div className="bar-wrap">
        <div className="sbar" role="img" aria-label={`A bar of ${usd(m.total)} tUSD8 split into ${m.segs.map((s) => `${s.title} ${usd(s.amount)}`).join(", ")}`}>
          {m.segs.map((s, i) => (
            <div key={s.key} className={`seg ${s.key} ${lit > i ? "lit" : ""}`} style={{ flexGrow: Number(s.amount) || 0, flexBasis: 0, display: s.amount === 0n ? "none" : undefined }}>
              <span className="num">{usd(s.amount)}</span>
            </div>
          ))}
        </div>
        <div className="legend">
          {m.segs.map((s, i) => (
            <div key={s.key} className={`leg ${lit > i ? "lit" : ""}`}>
              <h4>
                <span className="sw" style={{ background: { back: "var(--back)", acc: "#dfe6dc", toL: "#e6c98f", toT: "#8fd6b6" }[s.key] }} />
                {s.title}
              </h4>
              <p className="amt num">{usd(s.amount)}</p>
              <p>{s.sub}</p>
              {s.tx && <p><Tx hash={s.tx} label="Transaction" /></p>}
            </div>
          ))}
        </div>
      </div>
      <div className="rule-labels">
        {m.rules.map((r) => (
          <span key={r}>{r}</span>
        ))}
      </div>
      {real && m.short && <p className="settle-note"><b>Demo timings.</b> This lease uses windows of minutes so it can be watched. Real leases use days (the "Real timing" preset in the app).</p>}
      <p className="settle-note">
        {real
          ? `Total ${usd(m.total)} tUSD8: the deposit plus the landlord's claim bond. Each segment lights up in the order the money moved.`
          : "No lease has been decided by the referee on this network yet, so this is a worked example, not chain data. It lights up with the newest real settlement as soon as one exists."}
      </p>
    </div>
  );
}
