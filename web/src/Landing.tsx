import { Art1, Art2, Art3, Art4 } from "./Art";
import HeroLoop from "./HeroLoop";
import Settlement from "./Settlement";
import { SectionLink } from "./Shell";
import { CHAIN_ID, FAIRSETTLE, IS_TESTNET, REPO } from "./config";
import { useFeed } from "./data";
import { useReveal } from "./reveal";
import { Link } from "./router";
import { Tx } from "./ui";
import { usd } from "./util";
import { TUSD8 } from "../shared/chain";
import type { Ev } from "./chain";

export default function Landing() {
  const feed = useFeed();
  useReveal();
  return (
    <main id="main">
      <Hero />
      <LiveStrip feed={feed.data} loading={feed.loading} error={feed.error} />
      <Problem />
      <How />
      <section className="sec ink" id="settlement" aria-labelledby="settle-h">
        <div className="wrap">
          <p className="eyebrow">The settlement</p>
          <h2 id="settle-h">Watch a deposit settle.</h2>
          <Settlement feed={feed.data} feedLoading={feed.loading} feedError={feed.error} />
        </div>
      </section>
      <Rules />
      <Safety />
      <BuiltOn />
      <Limits />
    </main>
  );
}

function Hero() {
  return (
    <section className="hero" aria-labelledby="h1">
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="eyebrow">Rental deposits, on a deadline</p>
          <h1 id="h1">
            The landlord can't sit on your <em>deposit.</em>
          </h1>
          <p className="lede">
            A contract holds the deposit under fixed rules. What nobody disputes comes back at once. An AI referee decides only the disputed items, before a deadline, and the contract gives its key no other power.
          </p>
          <div className="cta-row">
            <Link to="/app" className="btn primary">Open the app</Link>
            <SectionLink id="settlement"><span className="btn">See a real settlement</span></SectionLink>
          </div>
        </div>
        <div className="hero-art-wrap">
          <HeroLoop />
        </div>
      </div>
    </section>
  );
}

// ---------- live strip ----------

const sum = (v: unknown) => (v as bigint[]).reduce((a, b) => a + b, 0n);

function describe(e: Ev): string | null {
  const a = e.args;
  const id = e.id.toString();
  const t = (v: unknown) => `${usd(v as bigint)} tUSD8`;
  switch (e.name) {
    case "LeaseCreated": return `Lease created · ${t(a.deposit)} deposit · lease #${id}`;
    case "Lodged": return `Deposit paid · ${t(a.deposit)} · lease #${id}`;
    case "Claimed": return `Claim filed · ${t(sum(a.amounts))} · lease #${id}`;
    case "Responded": return `Tenant responded · ${t(a.accepted)} accepted, ${t(a.disputed)} disputed · lease #${id}`;
    case "Decided": return `Referee decided · landlord ${t(a.toLandlord)}, tenant ${t(a.toTenant)} · lease #${id}`;
    case "SettledByTimeout": return `Timeout applied · lease #${id}`;
    case "Settled": return `Settled · landlord ${t(a.toLandlord)}, tenant ${t(a.toTenant)} · lease #${id}`;
    default: return null;
  }
}

function LiveStrip({ feed, loading, error }: { feed?: Ev[]; loading: boolean; error?: string }) {
  const rows = (feed ?? []).filter((e) => describe(e)).slice(-8).reverse();
  return (
    <div className="strip" aria-label="Latest contract events">
      <div className="wrap strip-inner">
        <span className="strip-label"><span className="pulse" aria-hidden="true" /> Live from chain</span>
        {!FAIRSETTLE ? <span className="muted">The contract is not deployed on this network yet.</span>
          : loading && !feed ? <span className="muted">Reading the chain</span>
          : error && !feed ? <span className="muted">Could not read the chain right now.</span>
          : rows.length === 0 ? <span className="muted">No leases yet. The first one will show up here.</span>
          : rows.map((e) => (
            <span className="ev" key={`${e.tx}-${e.index}`}>
              <Link to={`/lease/${e.id}`}>{describe(e)}</Link>
              <Tx hash={e.tx} label="tx" />
            </span>
          ))}
      </div>
    </div>
  );
}

// ---------- problem ----------

function Problem() {
  return (
    <section className="sec" id="problem" aria-labelledby="problem-h">
      <div className="wrap">
        <p className="eyebrow">The problem</p>
        <h2 id="problem-h" className="problem-line" style={{ maxWidth: "20ch" }}>Landlords go silent, claim vaguely, or keep it all.</h2>
        <div className="facts">
          <div className="fact"><div className="big num">1 in 4</div><p>renters struggle to get their deposit back.</p><p className="src"><a href="https://www.generationrent.org/?p=10334" target="_blank" rel="noreferrer">Generation Rent, 2025</a></p></div>
          <div className="fact"><div className="big num">26%</div><p>of 1,000 US renters surveyed said they lost a deposit.</p><p className="src"><a href="https://web.archive.org/web/20260218062023/https://www.aol.com/news/2013-01-29-security-deposit-refund.html" target="_blank" rel="noreferrer">Rent.com survey, 2013</a></p></div>
          <div className="fact"><div className="big">By law</div><p>UK landlords must protect a deposit in an approved scheme. The idea is old; the scheme is a middleman.</p><p className="src">UK tenancy deposit protection rules</p></div>
        </div>
        <p className="answer">Fair Settle puts the rules in a contract: nobody has to be trusted to be fair, and every silence has an end.</p>
        <p className="muted small">Prior work exists, for example <a href="https://github.com/LSUDOKO/FairNest" target="_blank" rel="noreferrer">FairNest</a>. The mechanism here is the point.</p>
      </div>
    </section>
  );
}

// ---------- how it works ----------

function How() {
  const steps = [
    { Art: Art1, t: "Pay with one signature", d: "The tenant reads the terms and the move-in photos, signs once, and the deposit moves into the contract. No gas needed." },
    { Art: Art2, t: "Move out, both take photos", d: "Each side adds its own move-out photos. Every photo is fingerprinted, so none can be swapped later." },
    { Art: Art3, t: "The landlord claims item by item", d: "Up to eight items, each with an amount and the photos it relies on. Bigger claims need a bond." },
    { Art: Art4, t: "Back at once, the rest to the referee", d: "What the tenant accepts or the claim leaves untouched is paid out immediately. The referee splits only the disputed items." },
  ];
  return (
    <section className="sec" id="how" aria-labelledby="how-h">
      <div className="wrap">
        <p className="eyebrow">How it works</p>
        <h2 id="how-h">Four steps, no one in the middle.</h2>
        <div className="cards">
          {steps.map(({ Art, t, d }, i) => (
            <article className="card" key={t}>
              <Art />
              <p className="step-n">STEP {i + 1}</p>
              <h3>{t}</h3>
              <p>{d}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- rules ----------

function Rules() {
  const rows = [
    ["The landlord never claims", "The whole deposit goes to the tenant. Anyone can trigger it once the claim window has passed.", "No claim in time"],
    ["The tenant accepts everything", "The landlord gets the claim and the bond back. The tenant gets the rest of the deposit.", "Response window"],
    ["The tenant accepts some, disputes the rest", "The accepted part goes to the landlord and the unclaimed rest to the tenant, both at once. The referee rules on each disputed item. The bond follows the share the landlord won.", "Before the referee decides"],
    ["An inflated claim costs the landlord", "The landlord posts a bond with the claim: 25% of the amount above 10% of the deposit. They lose the share of it that matches what the referee rejects of the disputed items.", "When the claim is filed"],
    ["The tenant stays silent", "The unclaimed rest returns to the tenant. Every claim item goes to the referee. Silence never costs the tenant the whole deposit.", "After the response window"],
    ["The referee stays silent", "The disputed money goes to the tenant and the bond goes back to the landlord.", "After the decision window"],
    ["Both agree to end early", "Either side proposes who gets what. The other accepts. Nothing moves without both.", "Any time before a decision"],
  ];
  return (
    <section className="sec" id="rules" aria-labelledby="rules-h">
      <div className="wrap">
        <p className="eyebrow">The rules</p>
        <h2 id="rules-h">Who gets what, even when someone goes quiet.</h2>
        <div className="rules">
          {rows.map(([a, b, c]) => (
            <div className="rule" key={a}>
              <h4>{a}</h4>
              <p className="gets">{b}</p>
              <p className="when">{c}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- safety ----------

function Safety() {
  const items = [
    ["The referee can only split the disputed items.", "The contract gives this key no power except decide on leases that name it as referee. Money can go only to the landlord and the tenant, never above an item's amount, never on an item the tenant accepted."],
    ["Prompt injection cannot move money elsewhere.", "If a claim or a photo tells the referee to award more, the worst case is a wrong award inside the disputed items. The contract bounds the rest."],
    ["Both parties can replace the referee.", "If both agree, a different referee takes over before the lease settles. One side alone cannot."],
    ["Every timeout is public.", "When a deadline passes, anyone can press settle. The tenant does not have to chase the landlord or the referee."],
  ];
  return (
    <section className="sec" id="safety" aria-labelledby="safety-h">
      <div className="wrap">
        <p className="eyebrow">Safety</p>
        <h2 id="safety-h">The referee has a short leash.</h2>
        <div className="safety-list">
          {items.map(([h, p]) => (
            <div className="safety-item" key={h}>
              <h4>{h}</h4>
              <p>{p}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function BuiltOn() {
  return (
    <section className="sec" aria-labelledby="built-h">
      <div className="wrap">
        <p className="eyebrow">Built on</p>
        <h2 id="built-h">Three parts, all checkable.</h2>
        <div className="built-grid">
          <div><h4>{IS_TESTNET ? "Aevum testnet (chain 44005)" : `Local Aevum fork (chain ${CHAIN_ID})`}</h4><p>The FairSettle contract holds every deposit and every rule. It has no owner, no pause and no fees.</p></div>
          <div><h4>tUSD8, gasless deposits</h4><p>The deposit token supports signed transfers. The tenant signs once and we pay the network fee. <code>{TUSD8.slice(0, 10)}…</code></p></div>
          <div><h4>An AI model as the referee</h4><p>An AI model reads the claim, the statements and the verified photos, and writes a reason for each disputed item. Its reasons are stored and hashed on chain, and the contract bounds what it can award.</p></div>
        </div>
      </div>
    </section>
  );
}

function Limits() {
  return (
    <section className="sec" id="limits" aria-labelledby="limits-h">
      <div className="wrap">
        <p className="eyebrow">What it does not do</p>
        <h2 id="limits-h">Honest limits.</h2>
        <ul className="limit-list">
          <li><b>Move-out photos are self-asserted.</b> Each side uploads its own. A fingerprint proves a photo was not changed later, not that it was taken at the flat. Capture time is a hint from the device.</li>
          <li><b>Evidence is stored publicly.</b> Photos, claim documents and tenant statements are stored publicly and addressed by hash. Photo names and capture times are not fingerprinted (only the photo bytes are), so the referee treats them as hints.</li>
          <li><b>Timeouts can be settled late.</b> An automatic job settles lapsed deadlines, and it can run late or skip a turn. Anyone can call <code>settle</code> themselves, and the app has a button for it.</li>
          <li><b>Releasing early is not gasless.</b> A mutual release is a normal transaction by each side, so the tenant needs gas for it.</li>
          <li><b>Demo timings are short.</b> Demo leases here use windows of minutes so a settlement can be watched. Real leases use days (the "Real timing" preset in the app).</li>
          <li><b>Testnet only.</b> Nothing here holds real money.</li>
          <li><b>No landlord records yet.</b> A fresh landlord address has no history to look up.</li>
          <li><b>The referee is an AI.</b> It can be wrong inside the disputed items. That is the whole of its power, and both sides can replace it.</li>
          <li><b>Not the first deposit escrow.</b> The mechanism is the point: silence rules, photo fingerprints, a claim bond and a bounded referee.</li>
        </ul>
        <p style={{ marginTop: 24 }}><a href={REPO} target="_blank" rel="noreferrer">Read the contract and the tests on GitHub</a></p>
      </div>
    </section>
  );
}
