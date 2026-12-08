import { useEffect, useRef, useState } from "react";
import { isAddress, keccak256, parseSignature, toBytes, type Address, type Hex } from "viem";
import { fairSettleAbi, tusd8Abi } from "../shared/abi";
import { fairSettleDomain, receiveWithAuthorizationTypes, respondTypes, TUSD8, tusd8Domain } from "../shared/chain";
import { bondFor, isZero, ZERO32, type Lease } from "../shared/lease";
import type { ClaimDoc, NoteDoc } from "../shared/protocol";
import type { Ev } from "./chain";
import { eth } from "./chain";
import { CHAIN_ID, FAIRSETTLE } from "./config";
import { ClaimView, evidenceName, PhotoSetView, useClaimDoc } from "./Evidence";
import { prepare, rootFor, uploadSet, MAX_PHOTOS, type Prepared } from "./photos";
import { Progress } from "./AppPage";
import { claimDeadline, type Role } from "./roles";
import { Notice } from "./ui";
import { nowSec, parseUsd, same, short, span, usd, windowText } from "./util";
import { connect, useAction, WalletError } from "./wallet";

// ---------- shared plumbing ----------

/** Simulates a contract call (so reverts become readable errors before the wallet opens), then sends it from the connected wallet. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function direct(functionName: string, args: any[], expect?: Address): Promise<Hex> {
  const { client, account } = await connect();
  if (expect && !same(account, expect)) throw new WalletError(`Switch your wallet to ${short(expect, 8, 6)} for this step.`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const req: any = { address: FAIRSETTLE!, abi: fairSettleAbi, functionName, args, account };
  await eth.simulateContract(req);
  return client.writeContract({ ...req, chain: client.chain, type: "legacy" });
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new WalletError((j as { error?: string }).error ?? "The server refused the request.");
  return j as T;
}

const storeDoc = (text: string) => postJson<{ hash: Hex }>("/api/doc", { text, hash: keccak256(toBytes(text)) });

function Countdown({ to, now, label }: { to: number; now: number; label: string }) {
  const left = to - now;
  return (
    <span className={`countdown ${left < 0 ? "over" : ""}`}>
      {label} <b className="num">{left >= 0 ? span(left) : `passed ${span(-left)} ago`}</b>
    </span>
  );
}
export { Countdown };

function Busy({ s }: { s: ReturnType<typeof useAction>["status"] }) {
  return <Progress status={s} />;
}
const isBusy = (s: ReturnType<typeof useAction>["status"]) => s.phase === "wallet" || s.phase === "pending";

// ---------- tenant: pay the deposit ----------

export function PayPanel({ lease, role, reload }: { lease: Lease; role: Role; reload: () => void }) {
  const gasless = useAction(reload);
  const own = useAction(reload);
  const [bal, setBal] = useState<bigint>();
  const [relay, setRelay] = useState<boolean>();
  const me = lease.tenant;
  useEffect(() => {
    eth.readContract({ address: TUSD8, abi: tusd8Abi, functionName: "balanceOf", args: [me] }).then(setBal).catch(() => {});
    fetch("/api/relay").then((r) => r.json()).then((j) => setRelay(!!j.enabled)).catch(() => setRelay(false));
  }, [me]);

  async function sign() {
    const { client, account } = await connect();
    if (!same(account, lease.tenant)) throw new WalletError(`Connect the tenant's wallet (${short(lease.tenant, 8, 6)}) to pay.`);
    const nonce = (await eth.readContract({ address: FAIRSETTLE!, abi: fairSettleAbi, functionName: "termsHash", args: [lease.id] })) as Hex;
    const validBefore = BigInt(nowSec() + 1800);
    const sig = await client.signTypedData({
      account,
      domain: tusd8Domain(CHAIN_ID),
      types: receiveWithAuthorizationTypes,
      primaryType: "ReceiveWithAuthorization",
      message: { from: lease.tenant, to: FAIRSETTLE!, value: lease.deposit, validAfter: 0n, validBefore, nonce },
    });
    const p = parseSignature(sig);
    return { validBefore, v: Number(p.v ?? BigInt(27 + p.yParity)), r: p.r, s: p.s };
  }

  const payGasless = () =>
    gasless.run(async ({ say }) => {
      say("Sign the deposit in your wallet. This costs no gas.");
      const s = await sign();
      say("Sending your signature, we pay the gas");
      const { hash } = await postJson<{ hash: Hex }>("/api/relay", { kind: "lodge", leaseId: lease.id.toString(), validAfter: "0", validBefore: s.validBefore.toString(), v: s.v, r: s.r, s: s.s });
      return hash;
    });
  const payOwn = () =>
    own.run(async ({ say }) => {
      say("Sign the deposit in your wallet");
      const s = await sign();
      say("Send the transaction from your wallet");
      return direct("lodge", [lease.id, 0n, s.validBefore, s.v, s.r, s.s], lease.tenant);
    });

  if (role !== "tenant") {
    return (
      <div className="panel action">
        <h4>Waiting for the tenant to pay the deposit</h4>
        <p className="muted" style={{ margin: 0 }}>
          {role === "landlord" ? "Send the tenant this page's link. They see the terms and your move-in photos, then pay with one signature." : "Only the tenant can pay this lease."}
        </p>
        {role === "landlord" && <CopyLink />}
      </div>
    );
  }
  const short$ = bal !== undefined && bal < lease.deposit;
  const minWin = Math.min(lease.claimWindow, lease.responseWindow, lease.decideWindow);
  return (
    <div className="panel action">
      <h4>Pay the deposit: {usd(lease.deposit)} tUSD8</h4>
      {minWin < 86400 && (
        <Notice kind="wait">
          These deadlines are minutes, not days: after the lease ends the landlord has {windowText(lease.claimWindow)} to claim, and you must respond within {windowText(lease.responseWindow)} of a claim or every item goes to the referee. Real leases use days; this looks like a demo lease.
        </Notice>
      )}
      <p className="muted">One signature accepts every term on this page, including the move-in photos below. The money moves into the contract, not to the landlord. It comes back by the rules.</p>
      <PhotoSetView root={lease.moveInRoot} title="Move-in photos you are accepting" who="Added by the landlord." />
      {short$ && <Notice kind="wait">Your wallet holds {usd(bal!)} tUSD8, less than the deposit.</Notice>}
      <div className="btn-row">
        <button className="btn primary" onClick={payGasless} disabled={isBusy(gasless.status) || isBusy(own.status) || relay === false}>
          Sign and pay (no gas)
        </button>
        <button className="linklike" onClick={payOwn} disabled={isBusy(gasless.status) || isBusy(own.status)}>
          Pay with my own gas instead
        </button>
      </div>
      {relay === false && <Notice kind="wait">Gas-free payment is not available right now. You can pay the gas yourself.</Notice>}
      <Busy s={gasless.status} />
      <Busy s={own.status} />
    </div>
  );
}

function CopyLink() {
  const [done, setDone] = useState(false);
  return (
    <div className="btn-row">
      <button className="btn small quiet" onClick={() => navigator.clipboard.writeText(window.location.href).then(() => setDone(true), () => setDone(false))}>
        {done ? "Link copied" : "Copy the lease link"}
      </button>
    </div>
  );
}

// ---------- both: move-out photos ----------

export function PhotoPicker({ photos, setPhotos, disabled }: { photos: Prepared[]; setPhotos: (f: (c: Prepared[]) => Prepared[]) => void; disabled?: boolean }) {
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  async function add(files: FileList | null) {
    if (!files?.length) return;
    setErr(undefined);
    setBusy(true);
    try {
      const room = MAX_PHOTOS - photos.length;
      const next: Prepared[] = [];
      for (const f of Array.from(files).slice(0, room)) {
        const p = await prepare(f);
        if (![...photos, ...next].some((x) => x.sha256 === p.sha256)) next.push(p);
      }
      if (files.length > room) setErr(`A set holds up to ${MAX_PHOTOS} photos. Extra photos were left out.`);
      setPhotos((c) => [...c, ...next]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not read a photo.");
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  }
  return (
    <div>
      <input ref={ref} id="pp" className="sr" type="file" accept="image/*" capture="environment" multiple disabled={disabled} onChange={(e) => add(e.target.files)} />
      <label htmlFor="pp" className="btn quiet small" style={{ cursor: "pointer" }}>{busy ? "Preparing photos" : photos.length ? "Add more photos" : "Choose or take photos"}</label>
      {err && <p className="err">{err}</p>}
      {photos.length > 0 && (
        <>
          <div className="thumbs">
            {photos.map((ph) => (
              <div className="thumb" key={ph.sha256}>
                <img src={ph.preview} alt={`Photo ${ph.name}`} />
                <button type="button" className="x" aria-label={`Remove ${ph.name}`} onClick={() => setPhotos((c) => c.filter((x) => x !== ph))}>×</button>
                <span className="tag">{ph.sha256.slice(2, 8)}</span>
              </div>
            ))}
          </div>
          <p className="hint">Set fingerprint: <code>{short(rootFor(photos), 10, 8)}</code></p>
        </>
      )}
    </div>
  );
}

export function MoveOutPanel({ lease, role, reload }: { lease: Lease; role: Role; reload: () => void }) {
  const [photos, setPhotos] = useState<Prepared[]>([]);
  const act = useAction(reload);
  if (role !== "landlord" && role !== "tenant") return null;
  const mine = role === "landlord" ? lease.landlordMoveOut : lease.tenantMoveOut;
  if (!isZero(mine)) return <Notice kind="good">Your move-out photos are committed. They cannot be changed.</Notice>;
  const go = () =>
    act.run(async ({ say }) => {
      say("Uploading photos");
      const m = await uploadSet(photos, (d, t) => say(`Uploading photos (${d} of ${t})`));
      say("Confirm in your wallet");
      return direct("setMoveOut", [lease.id, m.root], role === "landlord" ? lease.landlord : lease.tenant);
    });
  return (
    <div className="panel">
      <h4>Add your move-out photos</h4>
      <p className="muted" style={{ marginTop: 0 }}>
        Photograph the place as you leave it. You can add one set, once. Each side adds its own, and the video and the page both say so: these are self-asserted. A fingerprint proves a photo was not changed afterwards, not where it was taken.
      </p>
      <PhotoPicker photos={photos} setPhotos={setPhotos} disabled={isBusy(act.status)} />
      <div className="btn-row">
        <button className="btn primary small" disabled={photos.length === 0 || isBusy(act.status)} onClick={go}>Commit these photos</button>
      </div>
      <Busy s={act.status} />
    </div>
  );
}

// ---------- landlord: file a claim ----------

type Row = { desc: string; amount: string; root: Hex };

export function ClaimForm({ lease, reload }: { lease: Lease; reload: () => void }) {
  const [rows, setRows] = useState<Row[]>([{ desc: "", amount: "", root: lease.moveInRoot }]);
  const [touched, setTouched] = useState(false);
  const act = useAction(reload);
  const roots = [lease.moveInRoot, lease.landlordMoveOut, lease.tenantMoveOut].filter((r) => !isZero(r));
  const amounts = rows.map((r) => parseUsd(r.amount));
  const total = amounts.reduce<bigint>((a, b) => a + (b ?? 0n), 0n);
  const bond = bondFor(lease.deposit, total);
  const problems: string[] = [];
  rows.forEach((r, i) => {
    if (!r.desc.trim()) problems.push(`Item ${i + 1} needs a description.`);
    if (!amounts[i] || amounts[i] === 0n) problems.push(`Item ${i + 1} needs an amount above zero.`);
  });
  if (total > lease.deposit) problems.push(`The items add up to more than the deposit (${usd(lease.deposit)}).`);
  const set = (i: number, p: Partial<Row>) => setRows((c) => c.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const go = () => {
    setTouched(true);
    if (problems.length) return;
    return act.run(async ({ say, waitFor }) => {
      const { account } = await connect();
      if (!same(account, lease.landlord)) throw new WalletError(`Connect the landlord's wallet (${short(lease.landlord, 8, 6)}) to file a claim.`);
      say("Saving the claim details");
      const doc: ClaimDoc = { version: 1, leaseId: lease.id.toString(), items: rows.map((r) => ({ description: r.desc.trim().slice(0, 600) })) };
      const { hash: docHash } = await storeDoc(JSON.stringify(doc));
      if (bond > 0n) {
        const allowance = (await eth.readContract({ address: TUSD8, abi: tusd8Abi, functionName: "allowance", args: [account, FAIRSETTLE!] })) as bigint;
        if (allowance < bond) {
          say(`Approve the ${usd(bond)} bond in your wallet`);
          const { client } = await connect();
          const h = await client.writeContract({ address: TUSD8, abi: tusd8Abi, functionName: "approve", args: [FAIRSETTLE!, bond], account, chain: client.chain, type: "legacy" });
          await waitFor(h);
          say("Now confirm the claim");
        }
      }
      return direct("claim", [lease.id, amounts.map((a) => a!), rows.map((r) => r.root), docHash], lease.landlord);
    });
  };
  return (
    <div className="panel action">
      <h4>File a claim</h4>
      <p className="muted" style={{ marginTop: 0 }}>Up to 8 items. Each has an amount and the photos it relies on. The referee will look at exactly those photos.</p>
      <div className="items">
        {rows.map((r, i) => (
          <div className="item cols" key={i}>
            <div className="field">
              <label htmlFor={`d${i}`}>Item {i + 1}: what is damaged?</label>
              <input id={`d${i}`} type="text" value={r.desc} maxLength={600} onChange={(e) => set(i, { desc: e.target.value })} placeholder="Stained carpet in the bedroom" />
            </div>
            <div className="field">
              <label htmlFor={`a${i}`}>Amount</label>
              <input id={`a${i}`} type="text" inputMode="decimal" value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} placeholder="120.00" />
            </div>
            <div className="field">
              <label htmlFor={`e${i}`}>Photos it relies on</label>
              <select id={`e${i}`} value={r.root} onChange={(e) => set(i, { root: e.target.value as Hex })}>
                {roots.map((x) => (
                  <option key={x} value={x}>{evidenceName(lease, x)}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <span className="label" aria-hidden="true">&nbsp;</span>
              <button type="button" className="btn small quiet" aria-label={`Remove item ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((c) => c.filter((_, j) => j !== i))} style={{ padding: 0, width: 36, minHeight: 46 }}>×</button>
            </div>
          </div>
        ))}
      </div>
      <div className="btn-row">
        <button type="button" className="btn small quiet" disabled={rows.length >= 8} onClick={() => setRows((c) => [...c, { desc: "", amount: "", root: lease.moveInRoot }])}>Add an item</button>
      </div>
      <div style={{ marginTop: 16 }}>
        <div className="sum-line"><span>Claim total</span><b className="num">{usd(total)}</b></div>
        <div className="sum-line"><span>Bond you post (25% of the claim above 10% of the deposit: 25% × max(0, {usd(total)} − {usd(lease.deposit / 10n)}))</span><b className="num">{usd(bond)}</b></div>
        <p className="hint">{bond > 0n
          ? <>You post a bond of <b className="num">{usd(bond)}</b>; you lose part of it if the referee rejects part of your claim. It is pulled from your wallet now. The tenant gets the share of it matching what the referee rejects of the disputed items, and you get the rest back. If the tenant accepts everything, or the referee stays silent, you get all of it back.</>
          : <>No bond is needed while the claim is no more than {usd(lease.deposit / 10n)} (10% of the deposit). Above that you post a bond and lose part of it if the referee rejects part of your claim.</>}</p>
      </div>
      {touched && problems.length > 0 && <Notice kind="bad">{problems.join(" ")}</Notice>}
      <div className="btn-row">
        <button className="btn primary" disabled={isBusy(act.status)} onClick={go}>{bond > 0n ? "Approve the bond and file the claim" : "File the claim"}</button>
      </div>
      <Busy s={act.status} />
    </div>
  );
}

// ---------- tenant: respond ----------

export function RespondPanel({ lease, events, role, reload }: { lease: Lease; events: Ev[]; role: Role; reload: () => void }) {
  const [accept, setAccept] = useState<boolean[]>(() => lease.amounts.map(() => false));
  const [statement, setStatement] = useState("");
  const gasless = useAction(reload);
  const own = useAction(reload);
  const { doc, valid } = useClaimDoc(lease);
  const [relay, setRelay] = useState<boolean>();
  useEffect(() => {
    fetch("/api/relay").then((r) => r.json()).then((j) => setRelay(!!j.enabled)).catch(() => setRelay(false));
  }, []);
  const mask = accept.reduce((m, a, i) => (a ? m | (1n << BigInt(i)) : m), 0n);
  const accepted = lease.amounts.reduce((s, a, i) => (accept[i] ? s + a : s), 0n);
  const disputed = lease.claimTotal - accepted;

  async function noteHash(): Promise<Hex> {
    if (!statement.trim()) return ZERO32;
    const doc: NoteDoc = { version: 1, leaseId: lease.id.toString(), statement: statement.trim().slice(0, 2400) };
    return (await storeDoc(JSON.stringify(doc))).hash;
  }
  const respondGasless = () =>
    gasless.run(async ({ say }) => {
      const { client, account } = await connect();
      if (!same(account, lease.tenant)) throw new WalletError(`Connect the tenant's wallet (${short(lease.tenant, 8, 6)}) to respond.`);
      say("Saving your statement");
      const nh = await noteHash();
      say("Sign your response in your wallet. This costs no gas.");
      const deadline = BigInt(nowSec() + 1800);
      const signature = await client.signTypedData({
        account,
        domain: fairSettleDomain(CHAIN_ID, FAIRSETTLE!),
        types: respondTypes,
        primaryType: "Respond",
        message: { leaseId: lease.id, acceptMask: mask, noteHash: nh, deadline },
      });
      say("Sending your signature, we pay the gas");
      const { hash } = await postJson<{ hash: Hex }>("/api/relay", { kind: "respond", leaseId: lease.id.toString(), acceptMask: mask.toString(), noteHash: nh, deadline: deadline.toString(), signature });
      return hash;
    });
  const respondOwn = () =>
    own.run(async ({ say }) => {
      say("Saving your statement");
      const nh = await noteHash();
      say("Confirm in your wallet");
      return direct("respond", [lease.id, mask, nh], lease.tenant);
    });

  return (
    <div className="panel action">
      <h4>{role === "tenant" ? "Respond to the claim" : "The claim"}</h4>
      {doc.state === "ok" && !valid && <Notice kind="bad">The stored claim text does not match the hash on chain, so its descriptions are hidden.</Notice>}
      {role !== "tenant" ? (
        <ClaimView lease={lease} events={events} responded={false} />
      ) : (
        <>
          <p className="muted" style={{ marginTop: 0 }}>Tick the items you accept. Whatever you accept goes to the landlord now. Everything you do not accept goes to the referee. The part of your deposit the landlord did not claim comes back to you in the same transaction.</p>
          <div className="items">
            {lease.amounts.map((amt, i) => (
              <div className={`item ${accept[i] ? "accepted" : ""}`} key={i}>
                <div className="item-top">
                  <label className="check">
                    <input type="checkbox" checked={accept[i]} onChange={(e) => setAccept((c) => c.map((x, j) => (j === i ? e.target.checked : x)))} />
                    Item {i + 1}{doc.state === "ok" && valid ? `: ${doc.value.items[i]?.description}` : ""}
                  </label>
                  <span className="amt num">{usd(amt)}</span>
                </div>
                <span className="tag">Cites {evidenceName(lease, lease.evidenceRoots[i])}</span>
              </div>
            ))}
          </div>
          <div className="field" style={{ marginTop: 16 }}>
            <label htmlFor="stmt">Your statement for the referee (optional)</label>
            <textarea id="stmt" value={statement} maxLength={2400} onChange={(e) => setStatement(e.target.value)} placeholder="The carpet already had that mark at move-in, see photo 3." />
          </div>
          <div style={{ marginTop: 16 }}>
            <div className="sum-line back"><span>Back to you at once (deposit minus the claim)</span><b className="num">{usd(lease.deposit - lease.claimTotal)}</b></div>
            <div className="sum-line"><span>You accept, paid to the landlord</span><b className="num">{usd(accepted)}</b></div>
            <div className="sum-line"><span>You dispute, goes to the referee</span><b className="num">{usd(disputed)}</b></div>
          </div>
          <div className="btn-row">
            <button className="btn primary" onClick={respondGasless} disabled={isBusy(gasless.status) || isBusy(own.status) || relay === false}>Sign and respond (no gas)</button>
            <button className="linklike" onClick={respondOwn} disabled={isBusy(gasless.status) || isBusy(own.status)}>Respond with my own gas instead</button>
          </div>
          {relay === false && <Notice kind="wait">Gas-free payment is not available right now. You can pay the gas yourself.</Notice>}
          <Busy s={gasless.status} />
          <Busy s={own.status} />
        </>
      )}
    </div>
  );
}

// ---------- anyone: ask the referee, settle ----------

export function RefereePanel({ lease, reload }: { lease: Lease; reload: () => void }) {
  const act = useAction(reload);
  const go = () =>
    act.run(async ({ say }) => {
      say("The referee is reading the claim and the photos. This can take a minute.");
      const r = await postJson<{ decided: boolean; hash?: Hex; note?: string }>("/api/referee", { leaseId: lease.id.toString() });
      if (!r.decided) throw new WalletError(r.note ?? "Nothing to decide right now.");
      return r.hash;
    });
  return (
    <div className="panel action">
      <h4>Ask the referee to decide now</h4>
      <p className="muted" style={{ marginTop: 0 }}>Anyone can ask. The referee reads the claim, the statement and only the photos whose fingerprints match, writes a reason for each disputed item, and signs one decision. It cannot award more than an item's amount.</p>
      <div className="btn-row">
        <button className="btn primary" disabled={isBusy(act.status)} onClick={go}>Ask the referee now</button>
      </div>
      <Busy s={act.status} />
    </div>
  );
}

export function SettleButton({ lease, now, reload }: { lease: Lease; now: number; reload: () => void }) {
  const act = useAction(reload);
  const what =
    lease.state === "Active" && now > claimDeadline(lease)
      ? { h: "No claim was filed in time", p: `The claim window closed. The whole ${usd(lease.deposit)} tUSD8 returns to the tenant. Anyone can trigger this.`, b: "Return the deposit to the tenant" }
      : lease.state === "Claimed" && now > lease.responseDeadline
        ? { h: "The tenant did not answer in time", p: "The unclaimed part returns to the tenant now, and every claim item goes to the referee. Anyone can trigger this.", b: "Settle: send the items to the referee" }
        : lease.state === "Disputed" && now > lease.decideDeadline
          ? { h: "The referee did not decide in time", p: "The disputed money goes to the tenant and the bond goes back to the landlord. Anyone can trigger this.", b: "Settle: the referee was too late" }
          : null;
  if (!what) return null;
  return (
    <div className="panel action">
      <h4>{what.h}</h4>
      <p className="muted" style={{ marginTop: 0 }}>{what.p}</p>
      <div className="btn-row">
        <button className="btn primary" disabled={isBusy(act.status)} onClick={() => act.run(() => direct("settle", [lease.id]))}>{what.b}</button>
      </div>
      <Busy s={act.status} />
    </div>
  );
}

// ---------- secondary actions ----------

export function MorePanel({ lease, role, me, reload }: { lease: Lease; role: Role; me?: Address; reload: () => void }) {
  const cancel = useAction(reload);
  const release = useAction(reload);
  const refAct = useAction(reload);
  const [rel, setRel] = useState("");
  const [newRef, setNewRef] = useState("");
  if (lease.state === "Settled" || lease.state === "Cancelled") return null;
  const isLandlord: boolean = role === "landlord";
  const party = isLandlord || role === "tenant";
  const releaseOpen = lease.state === "Active" || lease.state === "Claimed";
  const relAmt = parseUsd(rel);
  const relPending = !isZero(lease.releaseProposer);
  const refPending = !isZero(lease.refereeProposer);
  if (!party) return null;
  return (
    <details className="more">
      <summary>More</summary>
      {lease.state === "Created" && isLandlord && (
        <div className="panel">
          <h4>Cancel this lease</h4>
          <p className="muted" style={{ marginTop: 0 }}>Possible only before the tenant pays. Nothing has moved yet.</p>
          <button className="btn small quiet" disabled={isBusy(cancel.status)} onClick={() => cancel.run(() => direct("cancel", [lease.id], lease.landlord))}>Cancel the lease</button>
          <Busy s={cancel.status} />
        </div>
      )}
      {party && releaseOpen && (
        <div className="panel">
          <h4>Agree an early release</h4>
          <p className="muted" style={{ marginTop: 0 }}>Either of you proposes how much goes to the landlord; the rest goes to the tenant. It only happens if the other accepts the same amount.</p>
          {relPending ? (
            <>
              <p style={{ margin: 0 }}>
                {same(lease.releaseProposer, me) ? "You proposed" : `${same(lease.releaseProposer, lease.landlord) ? "The landlord" : "The tenant"} proposed`}: <b className="num">{usd(lease.releaseToLandlord)}</b> to the landlord and <b className="num">{usd(lease.deposit - lease.releaseToLandlord)}</b> to the tenant.
              </p>
              {!same(lease.releaseProposer, me) && <div className="btn-row"><button className="btn small primary" disabled={isBusy(release.status)} onClick={() => release.run(() => direct("acceptRelease", [lease.id, lease.releaseToLandlord], me))}>Accept this release</button></div>}
            </>
          ) : null}
          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="rel">{relPending ? "Propose a different amount" : "Amount to the landlord (tUSD8)"}</label>
            <input id="rel" type="text" inputMode="decimal" value={rel} onChange={(e) => setRel(e.target.value)} placeholder="0.00" />
          </div>
          <div className="btn-row"><button className="btn small quiet" disabled={isBusy(release.status) || relAmt === null || relAmt > lease.deposit} onClick={() => release.run(() => direct("proposeRelease", [lease.id, relAmt!], me))}>Propose</button></div>
          <Busy s={release.status} />
        </div>
      )}
      {party && (
        <div className="panel">
          <h4>Replace the referee</h4>
          <p className="muted" style={{ marginTop: 0 }}>The current referee is <code>{short(lease.referee, 8, 6)}</code>. A new one takes over only when you both agree.</p>
          {refPending && (
            <>
              <p style={{ margin: 0 }}>{same(lease.refereeProposer, me) ? "You proposed" : `${same(lease.refereeProposer, lease.landlord) ? "The landlord" : "The tenant"} proposed`}: <code>{lease.proposedReferee}</code></p>
              {!same(lease.refereeProposer, me) && <div className="btn-row"><button className="btn small primary" disabled={isBusy(refAct.status)} onClick={() => refAct.run(() => direct("acceptReferee", [lease.id, lease.proposedReferee], me))}>Accept this referee</button></div>}
            </>
          )}
          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="nr">New referee address</label>
            <input id="nr" type="text" value={newRef} onChange={(e) => setNewRef(e.target.value.trim())} placeholder="0x…" spellCheck={false} />
          </div>
          <div className="btn-row"><button className="btn small quiet" disabled={isBusy(refAct.status) || !isAddress(newRef)} onClick={() => refAct.run(() => direct("proposeReferee", [lease.id, newRef], me))}>Propose</button></div>
          <Busy s={refAct.status} />
        </div>
      )}
    </details>
  );
}
