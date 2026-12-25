import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { Service } from "../src/service.ts";
import { RateLimiter } from "../src/tms/rate-limiter.ts";
import { FakeTms } from "./fake-tms.ts";

export const KEY = "test-key";

// One embedded database for all harnesses in a file. Shipment ids are random per harness, so they never collide.
let sharedDb: PGlite | undefined;
async function db(): Promise<PGlite> {
  return (sharedDb ??= new PGlite());
}

export async function harness() {
  const tms = await new FakeTms().start();
  let clock = new Date("2026-12-21T10:00:00+05:30"); // Monday
  const logs: string[] = [];
  const svc = await new Service({
    db: await db(),
    tmsBaseUrl: tms.url,
    now: () => clock,
    reminderMs: 30 * 60_000,
    limiter: () => new RateLimiter({ limit: 1_000_000, reserved: 0 }),
    log: (l) => logs.push(l),
  }).init();
  let n = 0;
  const run = randomBytes(3).toString("hex").toUpperCase();
  /** Adds a shipment and its NDR, then starts the conversation. */
  async function start(reason: string, opts: { lang?: "en" | "hi" | "ta" | null; name?: string; phone?: string; city?: string } = {}) {
    n++;
    const awb = `DLVT${run}${String(n).padStart(4, "0")}`;
    tms.addShipment(awb);
    tms.ndrs.push({
      ndr_id: `N${n}`, awb, brand: "Plum", reason_code: reason, courier_remark: "", attempt_no: 1,
      attempted_at: clock.toISOString(), payment_mode: "COD", cod_amount: 500,
      customer: { name: opts.name ?? "Asha Verma", phone: opts.phone ?? `9${String(300000000 + n)}`, preferred_language: opts.lang ?? null },
      address: { line1: "1, Old Road", city: opts.city ?? "Mumbai", pincode: "400013" }, items: [],
    });
    const r = await svc.startFromAwb(awb, KEY);
    return { awb, conv: r!.conv, first: r!.messages[0] ?? "", id: r!.conv.s.id };
  }
  return {
    tms, svc, logs,
    start,
    setTime(iso: string) { clock = new Date(iso); },
    now: () => clock,
    async stop() { await tms.stop(); },
  };
}
