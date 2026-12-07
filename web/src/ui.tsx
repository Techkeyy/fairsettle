import type { ReactNode } from "react";
import type { Hex } from "viem";
import { addrUrl, same, short, txUrl } from "./util";

export const Ext = ({ href, children, className }: { href?: string; children: ReactNode; className?: string }) =>
  href ? (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  ) : (
    <span className={className}>{children}</span>
  );

export const Addr = ({ a, me, label }: { a: string; me?: string; label?: string }) => (
  <span className="addr">
    {label && <span className="addr-label">{label}</span>}
    <Ext href={addrUrl(a)}>
      <code>{short(a, 6, 4)}</code>
    </Ext>
    {same(a, me) && <span className="you">you</span>}
  </span>
);

export const Tx = ({ hash, label = "View transaction" }: { hash: Hex | string; label?: string }) =>
  txUrl(hash) ? (
    <a className="txlink" href={txUrl(hash)} target="_blank" rel="noreferrer">
      {label} <code>{short(hash, 6, 4)}</code>
    </a>
  ) : (
    <span className="txlink">
      {label} <code>{short(hash, 6, 4)}</code>
    </span>
  );

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" className="lm-bg" />
      <path d="M8 11h16" className="lm-line" />
      <path d="M16 11v11" className="lm-line" />
      <path d="M9 22h14" className="lm-line" />
      <circle cx="16" cy="9" r="2.4" className="lm-dot" />
    </svg>
  );
}

export function Notice({ kind = "info", children }: { kind?: "info" | "bad" | "wait" | "good"; children: ReactNode }) {
  return (
    <p className={`notice ${kind}`} role={kind === "bad" ? "alert" : "status"}>
      {children}
    </p>
  );
}
