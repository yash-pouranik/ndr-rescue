import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TmsClient, type TmsLogEvent } from "../src/tms/client.ts";
import { TmsConflictError, TmsRejectedError, TmsUnavailableError } from "../src/tms/errors.ts";
import { RateLimiter, tenantId, type Clock } from "../src/tms/rate-limiter.ts";
import type { TmsWrite } from "../src/tms/types.ts";
import { PgWriteLedger } from "../src/tms/write-ledger.ts";
import { FakeTms, type Fault } from "./fake-tms.ts";

/** Time moves only when someone sleeps, so waits cost nothing. */
class VirtualClock implements Clock {
  t = 1_000_000;
  now = () => this.t;
  sleep = async (ms: number) => {
    // Let work released at the current time run before moving on.
    await new Promise((r) => setImmediate(r));
    this.t += ms;
  };
}

const AWB = "DLV1";
const morning: TmsWrite = { action: "reattempt", body: { date: "2026-12-26", slot: "morning" } };
const evening: TmsWrite = { action: "reattempt", body: { date: "2026-12-26", slot: "evening" } };
const address = (pincode: string): TmsWrite => ({
  action: "address",
  body: { line1: "Flat 302, Secret Towers", landmark: "SBI ATM", city: "Mumbai", pincode },
});

let db: PGlite;
let ledger: PgWriteLedger;
let tms: FakeTms;
let clock: VirtualClock;
let logs: TmsLogEvent[];

const makeClient = (o: { maxAttempts?: number } = {}) =>
  new TmsClient({
    baseUrl: tms.url,
    apiKey: "k",
    ledger,
    clock,
    limiter: new RateLimiter({ clock }),
    timeoutMs: 150,
    log: (e) => logs.push(e),
    ...o,
  });
const bookings = () => tms.events(AWB).filter((e) => e === "REATTEMPT_SCHEDULED").length;
const posts = () => tms.requests.filter((r) => r.method === "POST");
/** A re-attempt reads the shipment first, so skip one request to make the faults hit the POST. */
const faultOnPost = (...faults: Fault[]) => {
  tms.faults = [undefined as unknown as Fault, ...faults];
};

beforeAll(async () => {
  db = new PGlite();
  ledger = new PgWriteLedger(db);
  await ledger.migrate();
});
afterAll(() => db.close());
beforeEach(async () => {
  await db.query("DELETE FROM tms_writes");
  tms = await new FakeTms().start();
  tms.addShipment(AWB);
  clock = new VirtualClock();
  logs = [];
});
afterEach(() => tms.stop());

describe("idempotent writes", () => {
  it.each<Fault>(["500-before", "500-after", "drop-after", "hang-after", "429"])(
    "books exactly once through %s",
    async (fault) => {
      faultOnPost(fault, fault);
      const r = await makeClient().write(AWB, morning, { intentId: "c1:1" });
      expect(r.state.next_attempt).toEqual({ date: "2026-12-26", slot: "morning" });
      expect(bookings()).toBe(1);
      expect(posts()).toHaveLength(3);
      expect(new Set(posts().map((p) => p.key)).size).toBe(1);
    },
  );

  it("succeeds when every response is lost but the write landed", async () => {
    faultOnPost("500-after", "500-after");
    const r = await makeClient({ maxAttempts: 2 }).write(AWB, morning, { intentId: "c1:1" });
    expect(r.state.status).toBe("REATTEMPT_SCHEDULED");
    expect(bookings()).toBe(1);
  });

  it("books once when the same decision arrives twice at the same time", async () => {
    const client = makeClient();
    const [a, b] = await Promise.all([
      client.write(AWB, morning, { intentId: "c1:1" }),
      makeClient().write(AWB, morning, { intentId: "c1:1" }),
    ]);
    expect([a.sent, b.sent]).toEqual([true, false]);
    expect(posts()).toHaveLength(1);
  });

  it("does not rebook the same slot under a new intent", async () => {
    const client = makeClient();
    await client.write(AWB, morning, { intentId: "c1:1" });
    expect((await client.write(AWB, morning, { intentId: "c1:2" })).sent).toBe(false);
    expect(bookings()).toBe(1);
  });

  it("refuses a second booking unless the customer asked to move it", async () => {
    const client = makeClient();
    await client.write(AWB, morning, { intentId: "c1:1" });
    await expect(client.write(AWB, evening, { intentId: "c1:2" })).rejects.toMatchObject({
      code: "ALREADY_SCHEDULED",
    });
    const moved = await client.write(AWB, evening, { intentId: "c1:3", replace: true });
    expect(moved.state.next_attempt?.slot).toBe("evening");
  });

  it("refuses a booking after an RTO", async () => {
    const client = makeClient();
    await client.write(AWB, { action: "rto", body: { reason: "refused" } }, { intentId: "c1:1" });
    await expect(client.write(AWB, morning, { intentId: "c1:2" })).rejects.toBeInstanceOf(TmsConflictError);
    expect(bookings()).toBe(0);
  });

  it("refuses one intent used for two different changes", async () => {
    const client = makeClient();
    await client.write(AWB, morning, { intentId: "c1:1" });
    await expect(client.write(AWB, evening, { intentId: "c1:1" })).rejects.toMatchObject({
      code: "INTENT_REUSED",
    });
  });

  it("does not retry a rejected write, and remembers why", async () => {
    const client = makeClient();
    for (let i = 0; i < 2; i++) {
      await expect(client.write(AWB, address("999999"), { intentId: "c1:1" })).rejects.toMatchObject({
        code: "NOT_SERVICEABLE",
      });
    }
    expect(posts()).toHaveLength(1);
  });

  it("applies address, prepaid and opt-out, then blocks writes after opt-out", async () => {
    const client = makeClient();
    await client.write(AWB, address("400021"), { intentId: "c1:1" });
    await client.write(AWB, { action: "payment-mode", body: { mode: "prepaid" } }, { intentId: "c1:2" });
    await client.write(AWB, { action: "opt-out", body: {} }, { intentId: "c1:3" });
    expect(tms.events(AWB)).toEqual([
      "DELIVERY_FAILED",
      "ADDRESS_UPDATED",
      "PAYMENT_LINK_SENT",
      "CUSTOMER_OPTED_OUT",
    ]);
    await expect(client.write(AWB, morning, { intentId: "c1:4" })).rejects.toBeInstanceOf(TmsRejectedError);
  });

  it("spots a 200 that changed nothing", async () => {
    tms.addShipment("DLV2");
    const key = "11111111-1111-4111-8111-111111111111";
    await fetch(`${tms.url}/v1/shipments/DLV2/opt-out`, {
      method: "POST",
      headers: { "idempotency-key": key },
      body: "{}",
    });
    await ledger.begin({
      tenant: tenantId("k"), key, awb: AWB, intentId: "c1:1", write: morning,
      replace: false, status: "pending", errorCode: null,
    });
    await expect(makeClient().write(AWB, morning, { intentId: "c1:1" })).rejects.toMatchObject({
      name: "TmsNotAppliedError",
    });
  });
});

describe("recovery after an outage or crash", () => {
  it("finishes an unknown write with its original key", async () => {
    tms.faults = Array(4).fill("500-before");
    const down = makeClient({ maxAttempts: 2 });
    tms.faults.unshift(undefined as unknown as Fault);
    await expect(down.write(AWB, morning, { intentId: "c1:1" })).rejects.toBeInstanceOf(TmsUnavailableError);
    const firstKey = posts()[0]!.key;

    expect(await makeClient().resumePending()).toEqual([{ awb: AWB, intentId: "c1:1", ok: true }]);
    expect(posts().at(-1)!.key).toBe(firstKey);
    expect(bookings()).toBe(1);
    expect(await makeClient().resumePending()).toEqual([]);
  });

  it("never lets an old pending write undo a newer decision", async () => {
    const client = makeClient({ maxAttempts: 2 });
    tms.faults = [undefined as unknown as Fault, ...Array(4).fill("500-before")];
    await expect(client.write(AWB, morning, { intentId: "c1:1", replace: true })).rejects.toThrow();
    await client.write(AWB, evening, { intentId: "c1:2", replace: true });
    await client.resumePending();
    expect(tms.shipments.get(AWB).next_attempt.slot).toBe("evening");
    expect(bookings()).toBe(1);
  });
});

describe("reads", () => {
  it("walks every page through failures and drops repeats", async () => {
    tms.ndrs = Array.from({ length: 120 }, (_, i) => ({ ndr_id: `N${i}` }));
    tms.ndrs.splice(60, 0, { ndr_id: "N3" });
    tms.faults = ["500-before", "429", "drop-after"];
    const ids: string[] = [];
    for await (const n of makeClient().listNdrs()) ids.push(n.ndr_id);
    expect(ids).toEqual(Array.from({ length: 120 }, (_, i) => `N${i}`));
  });

  it("rejects malformed pincodes locally and caches real lookups", async () => {
    const client = makeClient();
    expect(await client.checkPincode("40002")).toMatchObject({ valid: false });
    expect(tms.requests).toHaveLength(0);
    await client.checkPincode("999999");
    expect(await client.checkPincode("999999")).toMatchObject({ valid: true, serviceable: false });
    expect(tms.requests).toHaveLength(1);
  });

  it("waits out Retry-After", async () => {
    tms.faults = ["429"];
    const before = clock.t;
    await makeClient().getShipment(AWB);
    expect(clock.t - before).toBeGreaterThanOrEqual(2_000);
  });
});

describe("rate limiter", () => {
  it("never exceeds the limit in any window", async () => {
    const l = new RateLimiter({ clock, limit: 28, reserved: 10 });
    const at: number[] = [];
    await Promise.all(Array.from({ length: 100 }, () => l.acquire().then(() => at.push(clock.t))));
    for (const t of at) expect(at.filter((x) => x >= t && x < t + 60_000).length).toBeLessThanOrEqual(28);
  });

  it("keeps room for live chats while polling waits", async () => {
    const l = new RateLimiter({ clock, limit: 28, reserved: 10 });
    const start = clock.t;
    let polled = 0;
    const polling = Array.from({ length: 30 }, () => l.acquire("background").then(() => {
      if (clock.t - start < 60_000) polled++;
    }));
    await new Promise((r) => setImmediate(r));
    await l.acquire("interactive");
    expect(clock.t - start).toBeLessThan(1_000);
    await Promise.all(polling);
    expect(polled).toBeLessThanOrEqual(18);
  });
});

it("keeps customer data out of logs and errors", async () => {
  const client = makeClient({ maxAttempts: 1 });
  const seen: string[] = [];
  await client.write(AWB, address("999999"), { intentId: "a" }).catch((e) => seen.push(String(e.stack)));
  tms.faults = ["500-before", "500-before"];
  await client.write(AWB, address("400021"), { intentId: "b" }).catch((e) => seen.push(String(e.stack)));
  expect(seen).toHaveLength(2);
  expect(JSON.stringify([seen, logs])).not.toMatch(/Secret Towers|SBI ATM|Bearer/);
});
