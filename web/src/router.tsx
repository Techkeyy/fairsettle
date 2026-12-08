import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from "react";

// A tiny pushState router. Routes: /, /app, /lease/:id, /proof
export type Loc = { name: "landing" | "app" | "lease" | "proof" | "notfound"; id?: string; params: URLSearchParams };

const EVT = "fairsettle:nav";

function read(): Loc {
  const raw = window.location.pathname.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(window.location.search);
  if (raw === "/") return { name: "landing", params };
  if (raw === "/app") return { name: "app", params };
  if (raw === "/proof") return { name: "proof", params };
  const m = /^\/lease\/(\d{1,18})$/.exec(raw);
  if (m) return { name: "lease", id: m[1], params };
  return { name: "notfound", params };
}

export function navigate(to: string, opts: { replace?: boolean; keepScroll?: boolean } = {}) {
  if (opts.replace) window.history.replaceState({}, "", to);
  else window.history.pushState({}, "", to);
  window.dispatchEvent(new Event(EVT));
  if (!opts.keepScroll) window.scrollTo({ top: 0 });
}

export function useLocation(): Loc {
  const [loc, setLoc] = useState<Loc>(read);
  useEffect(() => {
    const on = () => setLoc(read());
    window.addEventListener("popstate", on);
    window.addEventListener(EVT, on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener(EVT, on);
    };
  }, []);
  return loc;
}

export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={click} {...rest} />;
}
