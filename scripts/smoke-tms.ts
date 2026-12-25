// Runs the client against the real sandbox with a fresh throwaway tenant.
import { PGlite } from "@electric-sql/pglite";
import { TmsClient } from "../src/tms/client.ts";
import { PgWriteLedger } from "../src/tms/write-ledger.ts";

const baseUrl = process.env.TMS_BASE_URL ?? "https://d2fx6o52qv8n2b.cloudfront.net";

async function post(path: string, body: unknown, key?: string): Promise<any> {
  for (let i = 0; i < 6; i++) {
    const res = await fetch(baseUrl + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) },
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();
    if (res.status < 500) throw new Error(`${path}: ${res.status}`);
  }
  throw new Error(`${path}: still failing`);
}

const { api_key } = await post("/v1/sandbox/tenants", { name: "smoke" });
const db = new PGlite();
const ledger = new PgWriteLedger(db);
await ledger.migrate();
const outcomes: Record<string, number> = {};
const tms = new TmsClient({
  baseUrl,
  apiKey: api_key,
  ledger,
  log: (e) => (outcomes[e.outcome] = (outcomes[e.outcome] ?? 0) + 1),
});

// Tomorrow in India, or Monday if that is a Sunday.
const day = new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000);
if (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
const date = day.toISOString().slice(0, 10);

let failed = false;
for (let i = 0; i < 4; i++) {
  const { awb } = await post(
    "/v1/sandbox/ndr",
    { reason_code: "CUSTOMER_NOT_REACHABLE", language: "en", customer_name: "Test" },
    api_key,
  );
  const w = { action: "reattempt", body: { date, slot: "morning" } } as const;
  await Promise.all([
    tms.write(awb, w, { intentId: "1" }),
    tms.write(awb, w, { intentId: "1" }),
  ]);
  const n = (await tms.getShipment(awb)).timeline.filter((t) => t.event === "REATTEMPT_SCHEDULED").length;
  console.log(`${awb}: ${n} booking(s)`);
  failed ||= n !== 1;
}

let listed = 0;
for await (const _ of tms.listNdrs()) if (++listed >= 200) break;
console.log(`listed ${listed} NDRs`, "responses:", outcomes);
await db.close();
if (failed || listed !== 200) process.exit(1);
