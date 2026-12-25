import { PGlite } from "@electric-sql/pglite";
import { buildServer } from "./server.ts";
import { loadConfig } from "./config.ts";
import { Service } from "./service.ts";

const cfg = loadConfig(process.env);
const svc = await new Service({
  tmsBaseUrl: cfg.tmsBaseUrl,
  reminderMs: cfg.reminderMs,
  db: new PGlite(cfg.dataDir),
}).init();

buildServer(svc, cfg).listen(cfg.port, () => svc.log("listening", { port: cfg.port, eval_hooks: cfg.evalHooks }));

setInterval(() => void svc.tick().catch(() => {}), 60_000).unref();
if (cfg.defaultTmsKey) {
  void svc.resumePending(cfg.defaultTmsKey).catch(() => {});
  if (cfg.pollMs > 0) {
    setInterval(() => void svc.pollOnce(cfg.defaultTmsKey!).catch((e) => svc.log("poll_failed", { kind: (e as Error).name })), cfg.pollMs).unref();
  }
}
