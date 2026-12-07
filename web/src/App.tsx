import { useEffect } from "react";
import AppPage from "./AppPage";
import LeasePage from "./LeasePage";
import Landing from "./Landing";
import { Footer, Header } from "./Shell";
import { Link, useLocation } from "./router";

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
      {loc.name === "app" ? <AppPage tab={loc.params.get("tab") === "new" ? "new" : "leases"} /> : loc.name === "lease" ? <LeasePage key={loc.id} id={BigInt(loc.id!)} /> : loc.name === "landing" ? <Landing /> : (
        <main id="main" className="page"><div className="wrap"><h1>Page not found</h1><p><Link to="/">Back to Fair Settle</Link></p></div></main>
      )}
      <Footer />
    </>
  );
}
