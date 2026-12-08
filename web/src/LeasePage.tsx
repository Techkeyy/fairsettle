import type { ReactNode } from "react";
import { bondSplit, disputedTotal, isZero, type Lease } from "../shared/lease";
import type { Ev } from "./chain";
import { FAIRSETTLE } from "./config";
import { useLease, useLeaseEvents, useNow } from "./data";
import { ClaimView, DecisionView, PhotoSets } from "./Evidence";
import { ClaimForm, Countdown, MorePanel, MoveOutPanel, PayPanel, RefereePanel, RespondPanel, SettleButton } from "./Panels";
import { claimDeadline, roleOf } from "./roles";
import { Link } from "./router";
import { Addr, Notice, Tx } from "./ui";
import { fmtDate, usd, windowText } from "./util";
import { useAccount } from "./wallet";

type St = "done" | "now" | "up" | "skip";

export default function LeasePage({ id }: { id: bigint }) {
  const me = useAccount();
  const now = useNow();
  const { data: lease, error, loading, reload } = useLease(id);
  const evs = useLeaseEvents(lease ?? undefined);
  const events = evs.data ?? [];

  if (!FAIRSETTLE) return <Shell><div className="empty"><h3>Not deployed yet</h3><p>The Fair Settle contract has not been deployed on this network, so there are no leases to show.</p></div></Shell>;
  if (loading && lease === undefined) return <Shell><p className="loading"><span className="spin" aria-hidden="true" /> Reading lease {id.toString()} from chain</p></Shell>;
  if (error && !lease) return <Shell><Notice kind="bad">Could not read this lease from the chain. {error}</Notice></Shell>;
  if (!lease) return <Shell><div className="empty"><h3>No lease {id.toString()}</h3><p>This lease does not exist on this network.</p><p><Link to="/app" className="btn primary">Your leases</Link></p></div></Shell>;

  const role = roleOf(lease, me);
  const ev = (name: string) => events.find((e) => e.name === name);
  const timeout = events.find((e) => e.name === "SettledByTimeout");
  const hasClaim = !isZero(lease.claimDocHash);
  const responded = !!ev("Responded");
  const decided = !!ev("Decided");
  const s = lease.state;
  const afterEnd = now >= lease.endDate;
  const claimWindowOpen = s === "Active" && now > lease.endDate && now <= claimDeadline(lease);

  const st: St[] = ["done", "up", "up", "up", "up", "up", "up"];
  if (s === "Created") st[1] = "now";
  else if (s === "Cancelled") { st[1] = "skip"; st[2] = st[3] = st[4] = st[5] = "skip"; st[6] = "done"; }
  else {
    st[1] = "done";
    if (s === "Active") { if (!afterEnd) st[2] = "now"; else { st[2] = "done"; st[3] = "now"; } }
    else {
      st[2] = "done";
      st[3] = hasClaim ? "done" : "skip";
      if (s === "Claimed") st[4] = "now";
      else st[4] = hasClaim ? "done" : "skip";
      if (s === "Disputed") st[5] = "now";
      else st[5] = decided || (s === "Settled" && hasClaim && timeout?.args.kind === 3) ? "done" : hasClaim && s !== "Claimed" ? "done" : "skip";
      if (s === "Settled" && hasClaim && !decided && timeout?.args.kind !== 3 && !(ev("Responded") && Number(ev("Responded")!.args.disputed) > 0)) st[5] = "skip";
      if (s === "Settled") st[6] = "done";
    }
  }
  if (s === "Settled") { st[6] = "done"; }

  return (
    <Shell>
      <div className="lease-head">
        <div>
          <p className="eyebrow">Lease</p>
          <h1>#{id.toString()} <span className={`pill ${s === "Settled" ? "settled" : s === "Cancelled" ? "" : "live"}`} style={{ verticalAlign: "middle" }}>{s}</span></h1>
          <div className="parties">
            <Addr a={lease.landlord} me={me} label="Landlord" />
            <Addr a={lease.tenant} me={me} label="Tenant" />
            <Addr a={lease.referee} me={me} label="Referee" />
          </div>
        </div>
        <div className="deposit-big num"><small>Deposit</small>{usd(lease.deposit)} <span style={{ fontSize: "0.5em", color: "var(--faint)" }}>tUSD8</span></div>
      </div>

      <div className="lease-grid">
        <div>
          <ol className="journey" aria-label="Lease journey">
            <Step n={1} st={st[0]} title="Lease created" tx={ev("LeaseCreated")}>
              <p className="jmeta">By the landlord, with the move-in photos fingerprinted into the terms.</p>
            </Step>

            <Step n={2} st={st[1]} title={s === "Cancelled" ? "Cancelled by the landlord" : "Deposit paid"} tx={ev("Lodged") ?? ev("Cancelled")}>
              {s === "Created" && (
                <>
                  <p className="jmeta">The tenant must pay before the lease ends. <Countdown to={lease.endDate} now={now} label="Lease ends in" /></p>
                  <PayPanel lease={lease} role={role} reload={reload} />
                </>
              )}
              {s !== "Created" && s !== "Cancelled" && <p className="jmeta">{usd(lease.deposit)} tUSD8 moved into the contract with the tenant's one signature.</p>}
            </Step>

            <Step n={3} st={st[2]} title="The lease runs" tx={undefined}>
              <p className="jmeta">Ends {fmtDate(lease.endDate)}.{s === "Active" && !afterEnd && <> <Countdown to={lease.endDate} now={now} label="Ends in" /></>}</p>
            </Step>

            <Step n={4} st={st[3]} title={s === "Active" || hasClaim ? "Move out and claim" : "No claim"} tx={ev("Claimed")}>
              {s === "Active" && afterEnd && (
                <>
                  <p className="jmeta">{claimWindowOpen ? <Countdown to={claimDeadline(lease)} now={now} label="Landlord can claim for" /> : <Countdown to={claimDeadline(lease)} now={now} label="Claim window" />}</p>
                  {claimWindowOpen && <MoveOutPanel lease={lease} role={role} reload={reload} />}
                  {claimWindowOpen && role === "landlord" && <ClaimForm lease={lease} reload={reload} />}
                  {claimWindowOpen && role !== "landlord" && <p className="jmeta">Waiting for the landlord to file a claim or let the window pass.</p>}
                  <SettleButton lease={lease} now={now} reload={reload} />
                </>
              )}
              {hasClaim && <p className="jmeta">Claim of <b className="num">{usd(lease.claimTotal)}</b> in {lease.amounts.length} item{lease.amounts.length === 1 ? "" : "s"}.</p>}
              {hasClaim && (
                <p className="jmeta" data-testid="bond-line">
                  {lease.bond > 0n
                    ? <>Landlord's claim bond: <b className="num">{usd(lease.bond)}</b> tUSD8 (25% of the claim above 10% of the deposit). The landlord posted it with the claim and loses the share the referee rejects.</>
                    : <>No claim bond: the claim is no more than 10% of the deposit.</>}
                </p>
              )}
              {s === "Settled" && !hasClaim && !ev("ReleaseProposed") && <p className="jmeta">The landlord filed no claim in the window.</p>}
            </Step>

            <Step n={5} st={st[4]} title="The tenant responds" tx={ev("Responded") ?? (timeout?.args.kind === 2 ? timeout : undefined)}>
              {s === "Claimed" && (
                <>
                  <p className="jmeta"><Countdown to={lease.responseDeadline} now={now} label="Tenant can respond for" /></p>
                  {now <= lease.responseDeadline ? <RespondPanel lease={lease} events={events} role={role} reload={reload} /> : <SettleButton lease={lease} now={now} reload={reload} />}
                </>
              )}
              {s !== "Claimed" && hasClaim && <ClaimView lease={lease} events={events} responded={responded} />}
            </Step>

            <Step n={6} st={st[5]} title="The referee decides" tx={ev("Decided")}>
              {s === "Disputed" && (
                <>
                  <p className="jmeta"><Countdown to={lease.decideDeadline} now={now} label="Referee can decide for" /></p>
                  {now <= lease.decideDeadline ? <RefereePanel lease={lease} reload={reload} /> : <SettleButton lease={lease} now={now} reload={reload} />}
                </>
              )}
              <DecisionView lease={lease} events={events} />
              {timeout?.args.kind === 3 && <p className="jmeta">The referee did not decide in time. The disputed money went to the tenant and the bond back to the landlord.</p>}
            </Step>

            <Step n={7} st={st[6]} title={s === "Cancelled" ? "Nothing moved" : "Settled"} tx={ev("Settled")}>
              {s === "Settled" && (
                <div className="panel">
                  <div className="sum-line"><span>Paid to the landlord</span><b className="num">{usd(lease.paidLandlord)}</b></div>
                  <div className="sum-line back"><span>Paid to the tenant</span><b className="num">{usd(lease.paidTenant)}</b></div>
                  {hasClaim && lease.bond > 0n && <p className="jmeta" data-testid="bond-split">{bondText(lease, events)}</p>}
                  <p className="hint" style={{ marginBottom: 0 }}>Total {usd(lease.paidLandlord + lease.paidTenant)} tUSD8: the deposit{lease.bond > 0n ? " plus the landlord's bond" : ""}.</p>
                </div>
              )}
            </Step>
          </ol>

          <MorePanel lease={lease} role={role} me={me} reload={reload} />

          <section style={{ marginTop: 48 }} aria-labelledby="photos-h">
            <h3 id="photos-h">Photos</h3>
            <p className="muted small">Every photo is re-fingerprinted in your browser and compared with the fingerprint stored on chain.</p>
            <PhotoSets lease={lease} me={role} />
          </section>
        </div>

        <aside className="lease-side" aria-label="Terms">
          <div className="side-box">
            <h4 style={{ marginBottom: 8 }}>Terms</h4>
            <dl>
              <div className="kv"><dt>You are</dt><dd>{role === "anyone" ? (me ? "A bystander (anyone can settle timeouts)" : "Not connected") : `The ${role}`}</dd></div>
              <div className="kv"><dt>Lease ends</dt><dd>{fmtDate(lease.endDate)}</dd></div>
              <div className="kv"><dt>Landlord claims within</dt><dd>{windowText(lease.claimWindow)}</dd></div>
              <div className="kv"><dt>Tenant responds within</dt><dd>{windowText(lease.responseWindow)}</dd></div>
              <div className="kv"><dt>Referee decides within</dt><dd>{windowText(lease.decideWindow)}</dd></div>
              <div className="kv"><dt>Move-in fingerprint</dt><dd><code>{lease.moveInRoot.slice(0, 12)}…{lease.moveInRoot.slice(-6)}</code></dd></div>
            </dl>
            <p className="hint" style={{ marginBottom: 0 }}>These are fixed on chain when the lease is created. Demo leases may use windows of minutes.</p>
          </div>
          {events.length > 0 && (
            <div className="side-box">
              <h4 style={{ marginBottom: 8 }}>Every step, on chain</h4>
              <ul className="timeline">
                {events.map((e) => (
                  <li key={`${e.tx}-${e.index}`}><span>{label(e)}</span><Tx hash={e.tx} label="" /></li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </Shell>
  );
}

function bondText(lease: Lease, events: Ev[]) {
  const dec = events.find((e) => e.name === "Decided");
  const b = bondSplit(lease.bond, disputedTotal(lease), dec ? (dec.args.awards as bigint[]) : undefined);
  if (b.kind === "split") return <>Bond: <b className="num">{usd(b.toLandlord)}</b> back to the landlord, <b className="num">{usd(b.toTenant)}</b> to the tenant, because the landlord won <b className="num">{usd(b.won)}</b> of the <b className="num">{usd(b.disputed)}</b> disputed.</>;
  return <>Bond: <b className="num">{usd(lease.bond)}</b> returned to the landlord.</>;
}

const label = (e: Ev) =>
  ({ LeaseCreated: "Lease created", Lodged: "Deposit paid", Cancelled: "Cancelled", MoveOutSet: "Move-out photos committed", Claimed: "Claim filed", Responded: "Tenant responded", Decided: "Referee decided", SettledByTimeout: "Timeout applied", Settled: "Settled", ReleaseProposed: "Release proposed", RefereeProposed: "Referee change proposed", RefereeChanged: "Referee replaced" })[e.name] ?? e.name;

function Shell({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="page">
      <div className="wrap">{children}</div>
    </main>
  );
}

function Step({ n, st, title, tx, children }: { n: number; st: St; title: string; tx?: Ev; children?: ReactNode }) {
  return (
    <li className={`jstep ${st}`} aria-current={st === "now" ? "step" : undefined}>
      <span className="jdot" aria-hidden="true">{st === "done" ? "✓" : n}</span>
      <h3>{title}{st === "skip" && <span className="tag"> · not needed</span>}</h3>
      {tx && <p className="jmeta"><Tx hash={tx.tx} label="On chain:" /></p>}
      {children}
    </li>
  );
}
