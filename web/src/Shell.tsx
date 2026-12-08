import { useEffect, useState, type ReactNode } from "react";
import { erc20Abi, formatUnits, formatEther, type Address } from "viem";
import { eth } from "./chain";
import { connect, hasWallet, useAccount } from "./wallet";
import { FAIRSETTLE, IS_TESTNET, REFEREE, REPO } from "./config";
import { Link, navigate, useLocation } from "./router";
import { Mark } from "./ui";
import { addrUrl, short, sourceUrl } from "./util";
import { TUSD8 } from "../shared/chain";

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** A link to a section of the landing page, from anywhere. */
export function SectionLink({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const { name } = useLocation();
  return (
    <a
      className={className}
      href={`/#${id}`}
      onClick={(e) => {
        e.preventDefault();
        if (name === "landing") {
          history.replaceState({}, "", `/#${id}`);
          scrollToId(id);
        } else {
          navigate("/");
          setTimeout(() => scrollToId(id), 80);
        }
      }}
    >
      {children}
    </a>
  );
}

/** The connected wallet's tUSD8 and gas balances, refreshed every 10 s and when the tab regains focus. */
function useBalances(account?: Address) {
  const [bal, setBal] = useState<{ usd: bigint; gas: bigint } | null>(null);
  useEffect(() => {
    if (!account) { setBal(null); return; }
    let live = true;
    const read = () =>
      Promise.all([
        eth.readContract({ address: TUSD8, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
        eth.getBalance({ address: account }),
      ]).then(([usd, gas]) => live && setBal({ usd, gas })).catch(() => {});
    read();
    const t = setInterval(read, 10_000);
    window.addEventListener("focus", read);
    return () => { live = false; clearInterval(t); window.removeEventListener("focus", read); };
  }, [account]);
  return bal;
}

const money = (v: bigint) => Number(formatUnits(v, 6)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const gasFmt = (v: bigint) => { const n = Number(formatEther(v)); return n === 0 ? "0" : n < 0.001 ? "<0.001" : n.toFixed(3); };
const LOW_GAS = 2_000_000_000_000_000n; // 0.002 tQDAY, about a handful of landlord transactions

export function WalletChip() {
  const account = useAccount();
  const bal = useBalances(account as Address | undefined);
  if (account)
    return (
      <span className="wallet-box">
        {bal && (
          <span className="wallet-bal" title="Your balances on Aevum testnet. Paying a deposit and responding need no gas; landlord actions do.">
            <b className="num">{money(bal.usd)}</b> tUSD8
            <span className={bal.gas < LOW_GAS ? "wallet-gas low" : "wallet-gas"}>{gasFmt(bal.gas)} tQDAY gas</span>
          </span>
        )}
        <span className="wallet-chip" title={account}>{short(account, 6, 4)}</span>
      </span>
    );
  if (!hasWallet()) return <span className="muted small" title="No wallet found in this browser. Install a wallet to act; you can still browse.">Browse only</span>;
  return (
    <button className="btn small quiet" onClick={() => connect().catch(() => {})}>
      Connect wallet
    </button>
  );
}

export function Header() {
  const { name } = useLocation();
  const inApp = name === "app" || name === "lease" || name === "proof";
  return (
    <header className="top">
      <div className="wrap bar">
        <Link to="/" className="brand" aria-label="Fair Settle, home">
          <Mark />
          <span>Fair Settle</span>
        </Link>
        <nav className="nav" aria-label="Main">
          {inApp ? (
            <>
              <Link to="/" className="nav-opt">Overview</Link>
              <Link to="/proof" className="nav-opt">Proof</Link>
              <a className="nav-opt" href={REPO} target="_blank" rel="noreferrer">GitHub</a>
              <WalletChip />
            </>
          ) : (
            <>
              <SectionLink id="how" className="nav-opt">How it works</SectionLink>
              <SectionLink id="rules" className="nav-opt">Rules</SectionLink>
              <SectionLink id="safety" className="nav-opt">Safety</SectionLink>
              <Link to="/proof" className="nav-opt">Proof</Link>
              <a className="nav-opt" href={REPO} target="_blank" rel="noreferrer">GitHub</a>
              <Link to="/app" className="btn primary small">Open the app</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  const { name } = useLocation();
  return (
    <footer className="site-foot">
      <div className="wrap">
        <div className="foot-cta">
          <h2>Get your deposit back by rule.</h2>
          {name === "landing" ? <Link to="/app" className="btn primary">Open the app</Link> : <Link to="/" className="btn primary">How it works</Link>}
        </div>
        <div className="foot-grid">
          <div>
            <p className="eyebrow">Contract</p>
            <ul className="addrs">
              <li>
                <span>FairSettle</span>
                {FAIRSETTLE ? (addrUrl(FAIRSETTLE) ? <a href={addrUrl(FAIRSETTLE)} target="_blank" rel="noreferrer"><code>{FAIRSETTLE}</code></a> : <code>{FAIRSETTLE}</code>) : <span>Not deployed yet</span>}
              </li>
              <li>
                <span>Source</span>
                <a href={sourceUrl} target="_blank" rel="noreferrer">contracts/src/FairSettle.sol</a>
              </li>
            </ul>
          </div>
          <div>
            <p className="eyebrow">Token and referee</p>
            <ul className="addrs">
              <li>
                <span>tUSD8, the deposit token</span>
                {addrUrl(TUSD8) ? <a href={addrUrl(TUSD8)} target="_blank" rel="noreferrer"><code>{TUSD8}</code></a> : <code>{TUSD8}</code>}
              </li>
              <li>
                <span>Referee service key</span>
                {REFEREE ? (addrUrl(REFEREE) ? <a href={addrUrl(REFEREE)} target="_blank" rel="noreferrer"><code>{REFEREE}</code></a> : <code>{REFEREE}</code>) : <span>Not set yet</span>}
              </li>
            </ul>
          </div>
          <div>
            <p className="eyebrow">Source</p>
            <ul className="addrs">
              <li>
                <span>Code and tests</span>
                <a href={REPO} target="_blank" rel="noreferrer">github.com/Techkeyy/fairsettle</a>
              </li>
              <li>
                <span>Status</span>
                <span>{IS_TESTNET ? "Testnet only. Nothing here touches real money." : "Local test network. Nothing here touches real money."}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
