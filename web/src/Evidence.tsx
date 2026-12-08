import { useEffect, useState } from "react";
import { keccak256, toBytes, type Hex } from "viem";
import { isZero, type Lease } from "../shared/lease";
import type { SetManifest } from "../shared/fingerprint";
import type { ClaimDoc, Decision, NoteDoc } from "../shared/protocol";
import type { Ev } from "./chain";
import { fetchStored, verifySet, type Check } from "./photos";
import { Notice } from "./ui";
import { usd } from "./util";

type Loaded<T> = { state: "loading" } | { state: "missing" } | { state: "error"; message: string } | { state: "ok"; value: T; text: string };

function useStored<T>(kind: "set" | "doc" | "decision", key?: string, deps: unknown[] = []): Loaded<T> {
  const [s, setS] = useState<Loaded<T>>({ state: "loading" });
  useEffect(() => {
    if (!key) return;
    let dead = false;
    setS({ state: "loading" });
    fetchStored<T>(kind, key)
      .then((r) => !dead && setS(r ? { state: "ok", value: r.value, text: r.text } : { state: "missing" }))
      .catch((e) => !dead && setS({ state: "error", message: e instanceof Error ? e.message : "Could not load." }));
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, key, ...deps]);
  return s;
}

// ---------- one photo set ----------

export function PhotoSetView({ root, title, who }: { root: Hex; title: string; who: string }) {
  const set = useStored<SetManifest>("set", root.toLowerCase());
  const [check, setCheck] = useState<Check>();
  useEffect(() => {
    if (set.state !== "ok") return;
    let dead = false;
    verifySet(set.value, root).then((c) => !dead && setCheck(c));
    return () => {
      dead = true;
    };
  }, [set.state, root]);

  return (
    <div className="set">
      <h4>{title}</h4>
      <p className="hint">{who}</p>
      {set.state === "loading" && <p className="loading"><span className="spin" aria-hidden="true" /> Loading photos</p>}
      {set.state === "missing" && <Notice kind="wait">The photos for this fingerprint are not in storage, so they cannot be shown or checked.</Notice>}
      {set.state === "error" && <Notice kind="bad">{set.message}</Notice>}
      {set.state === "ok" && (
        <>
          <p className="root">
            Set fingerprint <code>{root.slice(0, 10)}…{root.slice(-6)}</code>:{" "}
            {!check ? <span className="fp-wait">checking</span> : check.root === "match" ? <span className="fp-ok">matches the chain</span> : <span className="fp-bad">does not match the chain</span>}
          </p>
          <div className="set-photos">
            {set.value.photos.map((p) => {
              const ok = check?.photos[p.sha256];
              return (
                <figure key={p.sha256}>
                  <a href={p.url} target="_blank" rel="noreferrer">
                    <img src={p.url} alt={`${title}: ${p.name || p.sha256.slice(2, 8)}`} loading="lazy" />
                  </a>
                  <figcaption>
                    {ok === undefined ? <span className="fp-wait">checking</span> : ok === null ? <span className="fp-wait">could not load</span> : ok ? <span className="fp-ok">matches fingerprint</span> : <span className="fp-bad">doesn't match</span>}
                    <br />
                    <span className="fp-wait">{p.capturedAt ? `${new Date(p.capturedAt).toLocaleDateString("en-GB")}, as reported by the device` : "no capture time"}</span>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export function PhotoSets({ lease, me }: { lease: Lease; me: "landlord" | "tenant" | "referee" | "anyone" }) {
  const sets: { root: Hex; title: string; who: string }[] = [{ root: lease.moveInRoot, title: "Move-in", who: "Set by the landlord. The tenant accepts it when signing the deposit." }];
  if (!isZero(lease.landlordMoveOut)) sets.push({ root: lease.landlordMoveOut, title: "Landlord's move-out", who: me === "landlord" ? "Your photos. Self-asserted." : "Added by the landlord. Self-asserted." });
  if (!isZero(lease.tenantMoveOut)) sets.push({ root: lease.tenantMoveOut, title: "Tenant's move-out", who: me === "tenant" ? "Your photos. Self-asserted." : "Added by the tenant. Self-asserted." });
  return (
    <div className={`sets n${Math.min(3, sets.length)}`}>
      {sets.map((s) => (
        <PhotoSetView key={s.root} {...s} />
      ))}
    </div>
  );
}

// ---------- the claim, item by item ----------

export function useClaimDoc(lease: Lease) {
  const doc = useStored<ClaimDoc>("doc", isZero(lease.claimDocHash) ? undefined : lease.claimDocHash.toLowerCase());
  const valid = doc.state === "ok" && keccak256(toBytes(doc.text)) === lease.claimDocHash.toLowerCase();
  return { doc, valid };
}

export function useNoteDoc(lease: Lease) {
  const doc = useStored<NoteDoc>("doc", isZero(lease.noteHash) ? undefined : lease.noteHash.toLowerCase());
  const valid = doc.state === "ok" && keccak256(toBytes(doc.text)) === lease.noteHash.toLowerCase();
  return { doc, valid };
}

export const evidenceName = (l: Lease, root: Hex) =>
  root.toLowerCase() === l.moveInRoot.toLowerCase() ? "Move-in photos" : root.toLowerCase() === l.landlordMoveOut.toLowerCase() ? "Landlord's move-out photos" : root.toLowerCase() === l.tenantMoveOut.toLowerCase() ? "Tenant's move-out photos" : "Unknown photo set";

export function ClaimView({ lease, events, responded }: { lease: Lease; events: Ev[]; responded: boolean }) {
  const { doc, valid } = useClaimDoc(lease);
  const note = useNoteDoc(lease);
  const decided = events.find((e) => e.name === "Decided");
  const decision = useStored<Decision>("decision", decided ? lease.id.toString() : undefined);
  const awards = decided ? (decided.args.awards as bigint[]) : undefined;
  const reasons = decision.state === "ok" ? decision.value.items : undefined;
  return (
    <div>
      {doc.state === "loading" && <p className="loading"><span className="spin" aria-hidden="true" /> Loading claim details</p>}
      {(doc.state === "missing" || doc.state === "error") && <Notice kind="wait">The item descriptions are not in storage. The amounts below come from the chain.</Notice>}
      {doc.state === "ok" && !valid && <Notice kind="bad">The stored claim text does not match the hash on chain, so its descriptions are hidden.</Notice>}
      <div className="items">
        {lease.amounts.map((amt, i) => {
          const acc = responded && ((lease.acceptMask >> BigInt(i)) & 1n) === 1n;
          const disputed = (lease.state === "Disputed" || lease.state === "Settled") && !acc;
          const award = awards?.[i];
          const reason = reasons?.find((r) => r.index === i)?.reason;
          return (
            <div key={i} className={`item ${acc ? "accepted" : disputed ? "disputed" : ""}`}>
              <div className="item-top">
                <b>Item {i + 1}{doc.state === "ok" && valid ? `: ${doc.value.items[i]?.description ?? ""}` : ""}</b>
                <span className="amt num">{usd(amt)}</span>
              </div>
              <span className="tag">Cites {evidenceName(lease, lease.evidenceRoots[i])}</span>
              {lease.state !== "Claimed" && (
                <span className={`tag ${acc ? "back" : ""}`}>{acc ? "Accepted by the tenant. Paid to the landlord at once." : lease.state === "Disputed" || lease.state === "Settled" ? "Disputed" : ""}</span>
              )}
              {award !== undefined && !acc && (
                <p style={{ margin: 0 }}>
                  Referee awarded <b className="num">{usd(award)}</b> to the landlord{award < amt ? ` and ${usd(amt - award)} to the tenant` : ""}.
                </p>
              )}
              {reason && !acc && <p className="reason">{reason}</p>}
            </div>
          );
        })}
      </div>
      {note.doc.state === "ok" && (
        <div className="panel">
          <h4>Tenant's statement</h4>
          {note.valid ? <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{note.doc.value.statement}</p> : <Notice kind="bad">The stored statement does not match its hash on chain.</Notice>}
        </div>
      )}
    </div>
  );
}

export function DecisionView({ lease, events }: { lease: Lease; events: Ev[] }) {
  const decided = events.find((e) => e.name === "Decided");
  const decision = useStored<Decision>("decision", decided ? lease.id.toString() : undefined);
  if (!decided) return null;
  const hash = decided.args.reasonHash as Hex;
  return (
    <div className="panel">
      <h4>The referee's decision</h4>
      {decision.state === "loading" && <p className="loading"><span className="spin" aria-hidden="true" /> Loading the reasons</p>}
      {decision.state === "missing" && <Notice kind="wait">The written reasons are not in storage. The awards above come from the chain.</Notice>}
      {decision.state === "ok" && (
        <>
          <p style={{ marginTop: 0 }}>{decision.value.summary}</p>
          {decision.value.unverified.length > 0 && (
            <Notice kind="wait">Evidence the referee excluded because it did not match its fingerprint: {decision.value.unverified.join(" ")}</Notice>
          )}
          <p className="hint">
            Reasons hash{" "}
            {keccak256(toBytes(decision.text)) === hash.toLowerCase() ? <b className="fp-ok">matches the hash the referee wrote on chain</b> : <b className="fp-bad">does not match the hash on chain</b>} (<code>{hash.slice(0, 10)}…{hash.slice(-6)}</code>). Model: {decision.value.model}.
          </p>
        </>
      )}
    </div>
  );
}
