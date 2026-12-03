import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import path from "node:path";
import { hasLaunchSecret } from "../src/platform/launch-gate";

type NextApp = {
  prepare(): Promise<void>;
  getRequestHandler(): (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>;
  close?(): Promise<void>;
};
type CreateNextApp = (options: {
  dir: string;
  dev: boolean;
  hostname: string;
  port: number;
  conf: unknown;
  httpServer: http.Server;
}) => NextApp;

/** The app's server, listening: its address (`http://127.0.0.1:<port>`) and how to stop it. */
export type RunningServer = { origin: string; close(): Promise<void> };

/**
 * Start the Next.js standalone build in `dir` in this process, on 127.0.0.1 and a free port chosen by the system.
 * Every request without this launch's `secret` in the launch cookie is refused with 403 before Next sees it.
 * This mirrors the `server.js` Next generates, with our own HTTP server in front for the check.
 */
export async function startNextServer({ dir, secret }: { dir: string; secret: string }): Promise<RunningServer> {
  const { config } = JSON.parse(fs.readFileSync(path.join(dir, ".next", "required-server-files.json"), "utf8")) as { config: unknown };
  // Read by Next at start-up, as in the generated server.js; it must be set before `next` is loaded.
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(config);
  process.chdir(dir);

  /** Next's handler, once it is ready. */
  const next: { handle?: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> } = {};
  const server = http.createServer((req, res) => {
    if (!hasLaunchSecret(req.headers.cookie, secret)) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end("Forbidden: this server only answers the Job Hunt window.");
      return;
    }
    if (!next.handle) {
      res.writeHead(503, { "content-type": "text/plain; charset=utf-8", "retry-after": "1" });
      res.end("Starting…");
      return;
    }
    next.handle(req, res).catch((error: unknown) => {
      console.error("Request failed", req.url, error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  server.on("upgrade", (req, socket) => {
    if (!hasLaunchSecret(req.headers.cookie, secret)) socket.destroy();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;

  const requireFromServer = createRequire(path.join(dir, "server.js"));
  const loaded = requireFromServer("next") as CreateNextApp | { default: CreateNextApp };
  const createNextApp = typeof loaded === "function" ? loaded : loaded.default;
  const app = createNextApp({ dir, dev: false, hostname: "127.0.0.1", port, conf: config, httpServer: server });
  await app.prepare();
  next.handle = app.getRequestHandler();

  return {
    origin: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
