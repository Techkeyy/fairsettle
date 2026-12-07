import { formatUnits, parseUnits, type Hex } from "viem";
import { EXPLORER, FAIRSETTLE, REPO } from "./config";
import { TUSD8_DECIMALS } from "../shared/chain";

export const short = (s: string, a = 6, b = 4) => (s.length > a + b + 2 ? `${s.slice(0, a)}…${s.slice(-b)}` : s);
export const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const txUrl = (h: Hex | string) => (EXPLORER ? `${EXPLORER}/tx/${h}` : undefined);
export const addrUrl = (a: string) => (EXPLORER ? `${EXPLORER}/address/${a}` : undefined);
export const contractSource = FAIRSETTLE ? addrUrl(FAIRSETTLE) : undefined;
export const sourceUrl = `${REPO}/blob/main/contracts/src/FairSettle.sol`;

/** 1234567 -> "1.23", always two decimals at least, trimmed to six. */
export function usd(v: bigint): string {
  const s = formatUnits(v, TUSD8_DECIMALS);
  const [i, f = ""] = s.split(".");
  const frac = f.replace(/0+$/, "").padEnd(2, "0");
  return `${Number(i).toLocaleString("en-US")}.${frac}`;
}
export function parseUsd(text: string): bigint | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,6})?$/.test(t)) return null;
  try {
    return parseUnits(t, TUSD8_DECIMALS);
  } catch {
    return null;
  }
}

export function fmtDate(unix: number): string {
  return new Date(unix * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** "2d 4h", "3h 12m", "4m 05s", "12s". */
export function span(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${s}s`;
}

export const nowSec = () => Math.floor(Date.now() / 1000);

export function windowText(sec: number): string {
  if (sec % 86400 === 0) return `${sec / 86400} day${sec === 86400 ? "" : "s"}`;
  if (sec % 3600 === 0) return `${sec / 3600} hour${sec === 3600 ? "" : "s"}`;
  if (sec % 60 === 0) return `${sec / 60} minute${sec === 60 ? "" : "s"}`;
  return `${sec} seconds`;
}
