import { useMemo, useRef, useState } from "react";
import { isAddress, parseEventLogs, type Address } from "viem";
import { fairSettleAbi } from "../shared/abi";
import { eth } from "./chain";
import type { Lease } from "../shared/lease";
import { FAIRSETTLE, REFEREE } from "./config";
import { useLeases, useNow } from "./data";
import { Link, navigate } from "./router";
import { claimDeadline, nextText, roleOf } from "./roles";
import { prepare, uploadSet, rootFor, MAX_PHOTOS, type Prepared } from "./photos";
import { Notice, Tx } from "./ui";
import { parseUsd, same, short, usd } from "./util";
import { connect, hasWallet, useAccount, useAction } from "./wallet";

export default function AppPage({ tab }: { tab: "leases" | "new" }) {
  const me = useAccount();
  return (
    <main id="main" className="page">
      <div className="wrap">
        <p className="eyebrow">The app</p>
        <h1>{tab === "new" ? "Start a lease" : me ? "Your leases" : "All leases"}</h1>
        <nav className="tabs" aria-label="App sections">
          <Link to="/app" className="tab" aria-current={tab === "leases" ? "page" : undefined}>Your leases</Link>
          <Link to="/app?tab=new" className="tab" aria-current={tab === "new" ? "page" : undefined}>Start a lease</Link>
        </nav>
        {!FAIRSETTLE ? (
          <div className="empty">
            <h3>Not deployed yet</h3>
            <p>The Fair Settle contract has not been deployed on this network, so there is nothing to read or create. Nothing on this page is made up.</p>
          </div>
        ) : tab === "new" ? <NewLease /> : <MyLeases />}
      </div>
    </main>
  );
}

function ConnectBox({ why }: { why: string }) {
  const [err, setErr] = useState<string>();
  if (!hasWallet()) {
    return (
      <div className="connect-box">
        <h3>No wallet found</h3>
        <p className="muted">{why}</p>
        <p>Install a wallet to act (for example MetaMask, at metamask.io/download), then reload this page. You can still browse: every lease is readable without one.</p>
        <p><Link to="/app">Browse all leases</Link></p>
      </div>
    );
  }
  return (
    <div className="connect-box">
      <h3>Connect a wallet</h3>
      <p className="muted">{why}</p>
      <div className="btn-row" style={{ marginTop: 16 }}>
        <button className="btn primary" onClick={() => connect().catch((e) => setErr(e.message))}>Connect wallet</button>
      </div>
      {err && <Notice kind="bad">{err}</Notice>}
    </div>
  );
}

/** Read-only list of every lease on chain, for visitors without a wallet. */
function AllLeases({ leases }: { leases: Lease[] }) {
  const walletPresent = hasWallet();
  if (leases.length === 0) return <div className="empty"><h3>No leases yet</h3><p>No leases exist on this network yet.</p></div>;
  return (
    <>
      <p className="muted" style={{ maxWidth: "62ch" }}>
        {walletPresent ? "These are all the leases on this network." : "No wallet found: install one to act. You can still browse. These are all the leases on this network, read from the chain."} Connecting a wallet lets you create a lease or act on one.
      </p>
      <ul className="lease-list">
        {leases.map((l) => {
          const settled = l.state === "Settled";
          return (
            <li key={l.id.toString()}>
              <Link to={`/lease/${l.id}`} className="lease-row">
                <span className="id">#{l.id.toString()}</span>
                <span>
                  <b className="num">{usd(l.deposit)} tUSD8</b>
                  <br />
                  <span className="muted small">{settled ? `Landlord got ${usd(l.paidLandlord)}, tenant got ${usd(l.paidTenant)}` : l.state === "Cancelled" ? "Cancelled before payment" : `Landlord ${short(l.landlord)}`}</span>
                </span>
                <span className="next">Open the lease</span>
                <span className={`pill ${settled ? "settled" : ["Active", "Claimed", "Disputed", "Created"].includes(l.state) ? "live" : ""}`}>{l.state}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ---------- your leases ----------

function MyLeases() {
  const me = useAccount();
  const { data, error, loading } = useLeases();
  const now = useNow();
  const mine = useMemo(() => (data ?? []).filter((l) => same(l.landlord, me) || same(l.tenant, me) || same(l.referee, me)), [data, me]);
  if (loading && !data) return <p className="loading"><span className="spin" aria-hidden="true" /> Reading leases from chain</p>;
  if (error && !data) return <Notice kind="bad">Could not read leases from the chain. {error}</Notice>;
  if (!me) return <AllLeases leases={data ?? []} />;
  if (mine.length === 0) {
    return (
      <div className="empty">
        <h3>No leases for this wallet yet</h3>
        <p>{data?.length ? `${data.length} lease${data.length === 1 ? "" : "s"} exist on this network, none of them name ${short(me)}.` : "No leases exist on this network yet."}</p>
        <p><Link to="/app?tab=new" className="btn primary">Start a lease</Link></p>
      </div>
    );
  }
  return (
    <ul className="lease-list">
      {mine.map((l) => {
        const role = roleOf(l, me);
        const live = ["Created", "Active", "Claimed", "Disputed"].includes(l.state);
        return (
          <li key={l.id.toString()}>
            <Link to={`/lease/${l.id}`} className="lease-row">
              <span className="id">#{l.id.toString()}</span>
              <span>
                <b className="num">{usd(l.deposit)} tUSD8</b>
                <br />
                <span className="muted small">You are the {role}. {role === "landlord" ? "Tenant" : "Landlord"} {short(role === "landlord" ? l.tenant : l.landlord)}</span>
              </span>
              <span className="next">{nextText(l, role, now)}{l.state === "Active" && now >= l.endDate && now <= claimDeadline(l) ? "" : ""}</span>
              <span className={`pill ${l.state === "Settled" ? "settled" : live ? "live" : ""}`}>{l.state}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- start a lease ----------

const PRESETS = {
  demo: { label: "Demo timing (minutes)", unit: 60, unitName: "minutes", claim: 10, response: 10, decide: 10, endMin: 5 },
  real: { label: "Real timing (days)", unit: 86400, unitName: "days", claim: 14, response: 7, decide: 7, endMin: 0 },
} as const;

const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function NewLease() {
  const me = useAccount();
  const [tenant, setTenant] = useState("");
  const [deposit, setDeposit] = useState("");
  const [mode, setMode] = useState<keyof typeof PRESETS>("demo");
  const [end, setEnd] = useState(() => toLocalInput(new Date(Date.now() + 5 * 60000)));
  const [w, setW] = useState({ claim: 10, response: 10, decide: 10 });
  const [referee, setReferee] = useState("");
  const [photos, setPhotos] = useState<Prepared[]>([]);
  const [photoErr, setPhotoErr] = useState<string>();
  const [busyPhotos, setBusyPhotos] = useState(false);
  const [touched, setTouched] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const created = useAction();

  const p = PRESETS[mode];
  const pick = (m: keyof typeof PRESETS) => {
    setMode(m);
    setW({ claim: PRESETS[m].claim, response: PRESETS[m].response, decide: PRESETS[m].decide });
    setEnd(toLocalInput(new Date(Date.now() + (PRESETS[m].endMin ? PRESETS[m].endMin * 60000 : 30 * 86400000))));
  };

  const refAddr = REFEREE ?? (isAddress(referee) ? (referee as Address) : undefined);
  const dep = parseUsd(deposit);
  const endTs = Math.floor(new Date(end).getTime() / 1000);
  const wSec = { claim: w.claim * p.unit, response: w.response * p.unit, decide: w.decide * p.unit };
  const okWin = Object.values(wSec).every((s) => Number.isInteger(s) && s >= 60 && s <= 60 * 86400);
  const errors = {
    tenant: !isAddress(tenant) ? "Enter the tenant's wallet address (0x…)." : same(tenant, me) ? "The tenant must be a different wallet from yours." : undefined,
    deposit: !dep || dep === 0n ? "Enter an amount, for example 500 or 500.50." : undefined,
    end: !(endTs > Math.floor(Date.now() / 1000)) ? "The end date must be in the future." : undefined,
    windows: okWin ? undefined : `Each window must be between 1 minute and 60 days.`,
    referee: !refAddr ? "Enter the referee's address." : same(refAddr, me) || same(refAddr, tenant) ? "The referee must be neither the landlord nor the tenant." : undefined,
    photos: photos.length === 0 ? "Add at least one move-in photo." : undefined,
  };
  const invalid = Object.values(errors).some(Boolean);

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setPhotoErr(undefined);
    setBusyPhotos(true);
    try {
      const room = MAX_PHOTOS - photos.length;
      const next: Prepared[] = [];
      for (const f of Array.from(files).slice(0, room)) {
        const pr = await prepare(f);
        if (![...photos, ...next].some((x) => x.sha256 === pr.sha256)) next.push(pr);
      }
      if (files.length > room) setPhotoErr(`A set holds up to ${MAX_PHOTOS} photos. Extra photos were left out.`);
      setPhotos((cur) => [...cur, ...next]);
    } catch (e) {
      setPhotoErr(e instanceof Error ? e.message : "Could not read a photo.");
    } finally {
      setBusyPhotos(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function submit() {
    setTouched(true);
    if (invalid) return;
    await created.run(async ({ say }) => {
      const { client, account } = await connect();
      say("Uploading move-in photos");
      const manifest = await uploadSet(photos, (d, t) => say(`Uploading move-in photos (${d} of ${t})`));
      if (manifest.root.toLowerCase() !== rootFor(photos).toLowerCase()) throw new Error("The server computed a different photo root. Nothing was created.");
      say("Confirm the lease in your wallet");
      const terms = {
        tenant: tenant as Address,
        referee: refAddr!,
        deposit: dep!,
        moveInRoot: manifest.root,
        endDate: BigInt(endTs),
        claimWindow: BigInt(wSec.claim),
        responseWindow: BigInt(wSec.response),
        decideWindow: BigInt(wSec.decide),
      };
      await eth.simulateContract({ address: FAIRSETTLE!, abi: fairSettleAbi, functionName: "createLease", args: [terms], account });
      const hash = await client.writeContract({ address: FAIRSETTLE!, abi: fairSettleAbi, functionName: "createLease", args: [terms], account, chain: client.chain, type: "legacy" });
      say("Waiting for the chain to confirm");
      const receipt = await eth.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("The transaction failed on chain. Nothing was created.");
      const log = parseEventLogs({ abi: fairSettleAbi, logs: receipt.logs, eventName: "LeaseCreated" })[0];
      navigate(`/lease/${log.args.id}`);
    });
  }

  if (!me) return <ConnectBox why="You become the landlord on the lease you create, so creating one needs a wallet. Connect the one that should receive the settlement." />;

  const show = (k: keyof typeof errors) => touched && errors[k];
  const busy = created.status.phase === "wallet" || created.status.phase === "pending";
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
      <p className="muted">You are the landlord on this lease. The tenant pays the deposit later with a single signature, after seeing these terms and your photos.</p>

      <div className="field">
        <label htmlFor="tenant">Tenant wallet address</label>
        <input id="tenant" type="text" value={tenant} onChange={(e) => setTenant(e.target.value.trim())} placeholder="0x…" autoComplete="off" spellCheck={false} aria-invalid={!!show("tenant")} aria-describedby="tenant-e" />
        {show("tenant") && <p id="tenant-e" className="err">{errors.tenant}</p>}
      </div>

      <div className="row two">
        <div className="field">
          <label htmlFor="deposit">Deposit (tUSD8)</label>
          <input id="deposit" type="text" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="500.00" aria-invalid={!!show("deposit")} />
          {show("deposit") && <p className="err">{errors.deposit}</p>}
        </div>
        <div className="field">
          <label htmlFor="end">Lease ends</label>
          <input id="end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} aria-invalid={!!show("end")} />
          {show("end") && <p className="err">{errors.end}</p>}
        </div>
      </div>

      <div className="field">
        <span className="label">Timing</span>
        <div className="preset" role="group" aria-label="Timing preset">
          {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => (
            <button type="button" key={k} aria-pressed={mode === k} onClick={() => pick(k)}>{PRESETS[k].label}</button>
          ))}
        </div>
        {mode === "demo" && <p className="demo-flag">Demo timing: windows of minutes, for testing only</p>}
        <div className="row three">
          {([["claim", "Landlord can claim for"], ["response", "Tenant can respond for"], ["decide", "Referee can decide for"]] as const).map(([k, label]) => (
            <div className="field" key={k}>
              <label htmlFor={`w-${k}`}>{label} ({p.unitName})</label>
              <input id={`w-${k}`} type="number" min={1} value={w[k]} onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })} />
            </div>
          ))}
        </div>
        {touched && errors.windows && <p className="err">{errors.windows}</p>}
        <p className="hint">The tenant must pay before the lease ends. After the end, you have the claim window to file a claim; if you do not, the deposit returns to the tenant.</p>
      </div>

      <div className="field">
        <span className="label">Referee</span>
        {REFEREE ? (
          <div className="fixed-ref">
            <code>{REFEREE}</code>
            <p className="hint" style={{ marginTop: 6 }}>The Fair Settle referee service. It can only split disputed claim items between you and the tenant. You and the tenant can replace it later, but only together.</p>
          </div>
        ) : (
          <>
            <input type="text" value={referee} onChange={(e) => setReferee(e.target.value.trim())} placeholder="0x… referee address" aria-label="Referee address" spellCheck={false} />
            <p className="hint">No default referee is configured on this site, so name one. It can only split disputed items.</p>
          </>
        )}
        {show("referee") && <p className="err">{errors.referee}</p>}
      </div>

      <div className="field">
        <span className="label">Move-in photos</span>
        <div className="drop">
          <p style={{ marginTop: 0 }}>Add photos of the place as it is now. The tenant will see them and sign to accept them. Each photo is fingerprinted in your browser before upload.</p>
          <input ref={fileRef} id="photos" className="sr" type="file" accept="image/*" capture="environment" multiple onChange={(e) => addFiles(e.target.files)} />
          <label htmlFor="photos" className="btn quiet" style={{ cursor: "pointer" }}>{busyPhotos ? "Preparing photos" : photos.length ? "Add more photos" : "Choose or take photos"}</label>
          <p className="hint" style={{ marginTop: 10 }}>Up to {MAX_PHOTOS} photos. Capture time comes from the device and is only a hint.</p>
        </div>
        {photoErr && <p className="err">{photoErr}</p>}
        {photos.length > 0 && (
          <>
            <div className="thumbs">
              {photos.map((ph) => (
                <div className="thumb" key={ph.sha256}>
                  <img src={ph.preview} alt={`Move-in photo ${ph.name}`} />
                  <button type="button" className="x" aria-label={`Remove ${ph.name}`} onClick={() => setPhotos((c) => c.filter((x) => x !== ph))}>×</button>
                  <span className="tag">{ph.sha256.slice(2, 8)}</span>
                </div>
              ))}
            </div>
            <p className="hint">Set fingerprint (root): <code>{short(rootFor(photos), 10, 8)}</code></p>
          </>
        )}
        {show("photos") && <p className="err">{errors.photos}</p>}
      </div>

      <div>
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Working" : "Create lease"}</button>
        <Progress status={created.status} />
      </div>
    </form>
  );
}

export function Progress({ status }: { status: ReturnType<typeof useAction>["status"] }) {
  if (status.phase === "idle") return null;
  if (status.phase === "failed") return <Notice kind="bad">{status.message}</Notice>;
  if (status.phase === "done") return <Notice kind="good">{status.message}{status.hash && <> · <Tx hash={status.hash} label="Transaction" /></>}</Notice>;
  return (
    <Notice kind="wait">
      <span className="loading"><span className="spin" aria-hidden="true" /> {status.message}</span>
      {status.hash && <> · <Tx hash={status.hash} label="Transaction" /></>}
    </Notice>
  );
}

