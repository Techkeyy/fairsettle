import { useEffect } from "react";
import { lazy, Suspense } from "react";
import Landing from "./Landing";
import { Footer, Header } from "./Shell";
import { Link, useLocation } from "./router";

const AppPage = lazy(() => import("./AppPage"));
const LeasePage = lazy(() => import("./LeasePage"));
const ProofPage = lazy(() => import("./Proof"));

export default function App() {
  const loc = useLocation();
  useEffect(() => {
    document.title =
      loc.name === "app" ? "Fair Settle app" : loc.name === "lease" ? `Lease ${loc.id} · Fair Settle` : loc.name === "notfound" ? "Not found · Fair Settle" : "Fair Settle: your deposit, settled fairly";
  }, [loc.name, loc.id]);
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <Header />
      <Suspense fallback={<main id="main" className="page"><div className="wrap"><p className="loading"><span className="spin" aria-hidden="true" /> Loading</p></div></main>}>
      {loc.name === "app" ? <AppPage tab={loc.params.get("tab") === "new" ? "new" : "leases"} /> : loc.name === "lease" ? <LeasePage key={loc.id} id={BigInt(loc.id!)} /> : loc.name === "proof" ? <ProofPage /> : loc.name === "landing" ? <Landing /> : (
        <main id="main" className="page"><div className="wrap"><h1>Page not found</h1><p><Link to="/">Back to Fair Settle</Link></p></div></main>
      )}
      </Suspense>
      <Footer />
    </>
  );
}
