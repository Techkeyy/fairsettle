import { useEffect, useState } from "react";
import { Link } from "./router";

// The hero illustration: lease #9 told as a calm loop. One clock `t` (seconds) drives every element, so the motion,
// the running tally and the pointer highlights stay in sync. Reduced motion shows the final frame and runs no clock.
// Amounts are the real ones from lease #9 on Aevum testnet (see /proof).

const LOOP = 10;
const FINAL = 8.8;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const pr = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const inOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
type Pt = [number, number];

const PIVOT: Pt = [280, 250];
const ARM = 105;
const end = (side: -1 | 1, a: number): Pt => {
  const r = (a * Math.PI) / 180;
  return [PIVOT[0] + side * ARM * Math.cos(r), PIVOT[1] + side * ARM * Math.sin(r)];
};
const panAt = (side: -1 | 1, a: number): Pt => {
  const e = end(side, a);
  return [e[0], e[1] + 38];
};
const angleAt = (t: number) => {
  const mp = inOut(pr(t, 1.1, 2.1));
  const wp = inOut(pr(t, 1.5, 2.5));
  const level = 1 - inOut(pr(t, 3.5, 4.4));
  return (-7 * mp * (1 - wp) + 8 * wp) * level;
};

type Key = "wood" | "metal" | "wall" | "rest" | "bond";
type Party = "tenant" | "landlord";
type Hl = Key | Party | null;
const TENANT_IN: Pt = [96, 438];

type Tok = { id: string; key: Key; party: Party; amt: number; t0: number; t1: number; from: (t: number) => Pt; to: Pt };
const TOKENS: Tok[] = [
  { id: "mL", key: "metal", party: "landlord", amt: 0.1, t0: 3.8, t1: 4.9, from: (t) => panAt(-1, angleAt(t)), to: [440, 438] },
  { id: "mT", key: "metal", party: "tenant", amt: 0.15, t0: 3.7, t1: 4.5, from: (t) => panAt(-1, angleAt(t)), to: [120, 438] },
  { id: "wL", key: "wall", party: "landlord", amt: 0.05, t0: 3.7, t1: 4.5, from: (t) => panAt(1, angleAt(t)), to: [488, 438] },
  { id: "wT", key: "wall", party: "tenant", amt: 0.3, t0: 3.9, t1: 5.0, from: (t) => panAt(1, angleAt(t)), to: [72, 438] },
  { id: "rest", key: "rest", party: "tenant", amt: 0.1, t0: 3.0, t1: 4.4, from: () => [236, 138], to: TENANT_IN },
  { id: "bT", key: "bond", party: "tenant", amt: 0.15, t0: 6.0, t1: 7.0, from: () => [280, 392], to: [132, 438] },
  { id: "bL", key: "bond", party: "landlord", amt: 0.05, t0: 6.1, t1: 7.1, from: () => [280, 392], to: [428, 438] },
];

const LEDGER: { key: Key; name: string; amt: string; how: string; l: string; t: string }[] = [
  { key: "wood", name: "Wood door", amt: "0.30", how: "accepted by the tenant", l: "0.30", t: "" },
  { key: "metal", name: "Metal door", amt: "0.25", how: "the AI referee splits it", l: "0.10", t: "0.15" },
  { key: "wall", name: "Wall", amt: "0.35", how: "the AI referee splits it", l: "0.05", t: "0.30" },
  { key: "rest", name: "Not claimed", amt: "0.10", how: "returns at once", l: "", t: "0.10" },
  { key: "bond", name: "Landlord's bond", amt: "0.20", how: "follows the share won", l: "0.05", t: "0.15" },
];
const PARTIES: Record<Key, Party[]> = { wood: ["landlord"], metal: ["landlord", "tenant"], wall: ["landlord", "tenant"], rest: ["tenant"], bond: ["landlord", "tenant"] };

function useClock(): number {
  const [t, setT] = useState(FINAL);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let t0 = 0;
    const tick = (now: number) => {
      if (!t0) t0 = now - 200;
      setT(((now - t0) / 1000) % LOOP);
      raf = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      t0 = 0;
      raf = requestAnimationFrame(tick);
    };
    const vis = () => (document.hidden ? cancelAnimationFrame(raf) : start());
    document.addEventListener("visibilitychange", vis);
    start();
    return () => {
      document.removeEventListener("visibilitychange", vis);
      cancelAnimationFrame(raf);
    };
  }, []);
  return t;
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

export default function HeroLoop() {
  const t = useClock();
  const [hl, setHl] = useState<Hl>(null);
  const show = pr(t, 0, 0.6) * (1 - pr(t, 9.5, 10));
  const a = angleAt(t);
  const L = end(-1, a);
  const R = end(1, a);
  const pl = panAt(-1, a);
  const pRt = panAt(1, a);

  const isParty = hl === "tenant" || hl === "landlord";
  const match = (key: Key, ...parties: Party[]) => !hl || (isParty ? parties.includes(hl as Party) : key === hl);
  const wrap = (m: boolean) => ({ opacity: m ? 1 : 0.18 });

  const chipStart: Record<"wood" | "metal" | "wall", Pt> = { wood: [280, 54], metal: [280, 84], wall: [280, 114] };
  const woodP = inOut(pr(t, 0.9, 2.1));
  const woodPos: Pt = [lerp(280, 464, woodP) + 56 * Math.sin(Math.PI * woodP), lerp(54, 440, woodP * woodP)];
  const mp = inOut(pr(t, 1.1, 2.1));
  const wp = inOut(pr(t, 1.5, 2.5));
  const metalPos: Pt = [lerp(chipStart.metal[0], pl[0], mp), lerp(chipStart.metal[1], pl[1] - 6, mp)];
  const wallPos: Pt = [lerp(chipStart.wall[0], pRt[0], wp), lerp(chipStart.wall[1], pRt[1] - 6, wp)];
  const woodOp = 1 - pr(woodP, 0.88, 1);
  const panChipOp = 1 - pr(t, 3.5, 3.7);

  let tenant = 0;
  let landlord = 0.3 * Math.pow(woodP, 3);
  const toks = TOKENS.map((k) => {
    const p = inOut(pr(t, k.t0, k.t1));
    const start = k.from(Math.min(t, k.t0));
    const pos: Pt = [lerp(start[0], k.to[0], p), lerp(start[1], k.to[1], p)];
    const landed = p * p;
    if (k.party === "tenant") tenant += k.amt * landed;
    else landlord += k.amt * landed;
    const op = pr(t, k.t0 - 0.05, k.t0 + 0.1) * (1 - pr(p, 0.9, 1));
    return { ...k, pos, op };
  });

  const bondShow = pr(t, 5.2, 5.7) * (1 - pr(t, 5.95, 6.1));
  const done = t >= 7.6 && t < 9.5;
  const rowOn = (k: Key) => hl === k || (isParty && PARTIES[k].includes(hl as Party));

  return (
    <figure className="hero-loop" data-hl={hl ?? ""} onPointerLeave={() => setHl(null)}>
      <svg className="hero-art" viewBox="0 0 560 520" role="img" aria-labelledby="hl-t hl-d">
        <title id="hl-t">Lease 9 on Aevum testnet: a 1.00 deposit settled item by item</title>
        <desc id="hl-d">
          A deposit envelope releases three claim items. The wood door, 0.30, is accepted and goes straight to the landlord. The metal door, 0.25,
          and the wall, 0.35, are weighed on a scale by the AI referee, which awards 0.10 and 0.05 to the landlord and the rest back to the
          tenant. The unclaimed 0.10 returns to the tenant. The landlord's 0.20 bond splits 0.15 to the tenant and 0.05 to the landlord. The
          final tally is 0.70 for the tenant and 0.50 for the landlord.
        </desc>
        <g style={{ opacity: show }}>
          {/* envelope */}
          <rect x="160" y="8" width="240" height="124" rx="10" className="hv-paper" />
          <path d="M160 16 L280 86 L400 16" className="hv-fold" />
          <text x="280" y="116" textAnchor="middle" className="hv-label">deposit 1.00</text>

          {/* scale */}
          <path d="M280 250 V330 M236 330 H324" className="hv-beam" />
          <path d={`M${L[0]} ${L[1]} L${R[0]} ${R[1]}`} className="hv-beam" />
          <circle cx={PIVOT[0]} cy={PIVOT[1]} r="6" className="hv-pivot" />
          <text x="280" y="222" textAnchor="middle" className="hv-label ink">AI referee</text>
          {([[-1, pl, L], [1, pRt, R]] as const).map(([s, p, e]) => (
            <g key={s}>
              <path d={`M${e[0]} ${e[1]} L${p[0] - 56} ${p[1] - 14} M${e[0]} ${e[1]} L${p[0] + 56} ${p[1] - 14}`} className="hv-string" />
              <path d={`M${p[0] - 66} ${p[1] - 14} L${p[0] - 50} ${p[1] + 8} H${p[0] + 50} L${p[0] + 66} ${p[1] - 14}`} className="hv-pan" />
            </g>
          ))}

          {/* party boxes */}
          <g className={`hv-box hv-tenant ${hl === "tenant" ? "on" : ""}`} onPointerEnter={() => setHl("tenant")}>
            <rect x="8" y="420" width="176" height="92" rx="12" />
            <text x="24" y="446" className="hv-label ink">tenant</text>
            <text x="24" y="490" className="hv-amount">{fmt(tenant)}</text>
          </g>
          <g className={`hv-box hv-landlord ${hl === "landlord" ? "on" : ""}`} onPointerEnter={() => setHl("landlord")}>
            <rect x="376" y="420" width="176" height="92" rx="12" />
            <text x="392" y="446" className="hv-label ink">landlord</text>
            <text x="392" y="490" className="hv-amount">{fmt(landlord)}</text>
          </g>

          {/* bond coin */}
          <g style={wrap(match("bond", "landlord", "tenant"))} className="hv-hl" onPointerEnter={() => setHl("bond")}>
            <g style={{ opacity: bondShow }}>
              <text x="280" y="352" textAnchor="middle" className="hv-label">bond</text>
              <circle cx="280" cy="392" r="27" className="hv-coin" />
              <text x="280" y="397" textAnchor="middle" className="hv-chip-t">0.20</text>
            </g>
          </g>

          {/* chips leaving the envelope */}
          <g style={wrap(match("wood", "landlord"))} className="hv-hl" onPointerEnter={() => setHl("wood")}>
            <g transform={`translate(${woodPos[0]} ${woodPos[1]})`} style={{ opacity: pr(t, 0.2, 0.6) * woodOp }}>
              <rect x="-66" y="-14" width="132" height="28" rx="7" className="hv-chip" />
              <text y="5" textAnchor="middle" className="hv-chip-t">Wood door 0.30</text>
            </g>
          </g>
          <g style={wrap(match("metal", "landlord", "tenant"))} className="hv-hl" onPointerEnter={() => setHl("metal")}>
            <g transform={`translate(${metalPos[0]} ${metalPos[1]})`} style={{ opacity: pr(t, 0.3, 0.7) * panChipOp }}>
              <rect x="-66" y="-14" width="132" height="28" rx="7" className="hv-chip" />
              <text y="5" textAnchor="middle" className="hv-chip-t">Metal door 0.25</text>
            </g>
          </g>
          <g style={wrap(match("wall", "landlord", "tenant"))} className="hv-hl" onPointerEnter={() => setHl("wall")}>
            <g transform={`translate(${wallPos[0]} ${wallPos[1]})`} style={{ opacity: pr(t, 0.4, 0.8) * panChipOp }}>
              <rect x="-66" y="-14" width="132" height="28" rx="7" className="hv-chip" />
              <text y="5" textAnchor="middle" className="hv-chip-t">Wall 0.35</text>
            </g>
          </g>

          {/* awards */}
          {toks.map((k) => (
            <g key={k.id} style={wrap(match(k.key, k.party))} className="hv-hl" onPointerEnter={() => setHl(k.key)}>
              <g transform={`translate(${k.pos[0]} ${k.pos[1]})`} style={{ opacity: k.op }}>
                <rect x="-28" y="-12" width="56" height="24" rx="6" className={k.party === "tenant" ? "hv-tok-t" : "hv-tok-l"} />
                <text y="5" textAnchor="middle" className={k.party === "tenant" ? "hv-tok-tt" : "hv-tok-lt"}>{fmt(k.amt)}</text>
              </g>
            </g>
          ))}
        </g>
      </svg>

      <figcaption className="hv-ledger">
        <ul aria-label="Where each part of the deposit went">
          {LEDGER.map((r) => (
            <li
              key={r.key}
              tabIndex={0}
              className={rowOn(r.key) ? "on" : ""}
              onPointerEnter={() => setHl(r.key)}
              onFocus={() => setHl(r.key)}
              onBlur={() => setHl(null)}
            >
              <span className="hv-name"><b>{r.name}</b> <span className="num">{r.amt}</span><small>{r.how}</small></span>
              <span className="num hv-l">{r.l ? <><i>landlord</i> {r.l}</> : ""}</span>
              <span className="num hv-t">{r.t ? <><i>tenant</i> {r.t}</> : ""}</span>
            </li>
          ))}
        </ul>
        <div className={`hv-total ${done ? "done" : ""}`}>
          <button type="button" className={hl === "tenant" ? "on" : ""} onPointerEnter={() => setHl("tenant")} onFocus={() => setHl("tenant")} onBlur={() => setHl(null)}>
            Tenant <b className="num back">0.70</b>
          </button>
          <button type="button" className={hl === "landlord" ? "on" : ""} onPointerEnter={() => setHl("landlord")} onFocus={() => setHl("landlord")} onBlur={() => setHl(null)}>
            Landlord <b className="num">0.50</b>
          </button>
          <Link to="/lease/9" className="hv-link">Lease #9 on Aevum testnet, real photos</Link>
        </div>
      </figcaption>
    </figure>
  );
}
