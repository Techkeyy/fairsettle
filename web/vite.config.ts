import { Readable } from "node:stream";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// In development, serve api/*.ts through Vite so `pnpm dev` runs the site and the API together.
// On Vercel the same files run as functions. Handlers are Web-standard: export async function GET/POST(req: Request).
function devApi(): Plugin {
  return {
    name: "fairsettle-dev-api",
    apply: "serve",
    configureServer(server) {
      Object.assign(process.env, { ...loadEnv("development", process.cwd(), ""), ...process.env });
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const m = /^\/api\/([a-z]+)$/.exec(url.pathname);
        if (!m) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${m[1]}.ts`);
          const handler = mod[req.method ?? "GET"];
          if (typeof handler !== "function") {
            res.statusCode = 405;
            return res.end("Method not allowed");
          }
          const hasBody = req.method !== "GET" && req.method !== "HEAD";
          const request = new Request(url, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            body: hasBody ? (Readable.toWeb(req) as unknown as BodyInit) : undefined,
            // @ts-expect-error Node needs this for a streamed body
            duplex: "half",
          });
          const out: Response = await handler(request);
          res.statusCode = out.status;
          out.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await out.arrayBuffer()));
        } catch (e) {
          res.statusCode = 500;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ error: e instanceof Error ? e.message : "Server error" }));
        }
      });
    },
  };
}

export default defineConfig({ plugins: [react(), devApi()] });
