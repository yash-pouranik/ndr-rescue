import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { Service } from "../src/service.ts";
import { RateLimiter } from "../src/tms/rate-limiter.ts";
import { estimateCost } from "../src/cost.ts";
import { maskForLlm, isSafeLlmReply } from "../src/agent/llm.ts";
import { features } from "../src/agent/text.ts";
import { FakeTms } from "./fake-tms.ts";
import { KEY } from "./helpers.ts";

describe("persistence across restarts", () => {
  it("restores conversations, opt-outs, brand configs and voice calls from PGlite", async () => {
    const tms = await new FakeTms().start();
    try {
      const db = new PGlite();
      let clock = new Date("2026-12-21T10:00:00+05:30"); // Monday
      const makeSvc = () =>
        new Service({
          db,
          tmsBaseUrl: tms.url,
          now: () => clock,
          reminderMs: 30 * 60_000,
          restoreOnInit: true,
          voiceFallback: true,
          limiter: () => new RateLimiter({ limit: 1_000_000, reserved: 0 }),
          log: () => {},
        }).init();

      const svc1 = await makeSvc();
      tms.addShipment("DLVPERS1");
      tms.ndrs.push({
        ndr_id: "NP1", awb: "DLVPERS1", brand: "boAt", reason_code: "CUSTOMER_NOT_REACHABLE",
        courier_remark: "", attempt_no: 1, attempted_at: clock.toISOString(), payment_mode: "COD", cod_amount: 500,
        customer: { name: "Riya Sen", phone: "9876543210", preferred_language: "en" },
        address: { line1: "1 Old Rd", city: "Mumbai", pincode: "400013" }, items: [],
      });
      const r1 = await svc1.startFromAwb("DLVPERS1", KEY);
      await svc1.handle(r1!.conv.s.id, "STOP");
      await svc1.updateBrand("boAt", { tone: "concise", allowedActions: ["reattempt", "rto"] });

      // Simulate another NDR that hits silence -> voice call queued
      tms.addShipment("DLVPERS2");
      tms.ndrs.push({
        ndr_id: "NP2", awb: "DLVPERS2", brand: "Plum", reason_code: "CUSTOMER_NOT_REACHABLE",
        courier_remark: "", attempt_no: 1, attempted_at: clock.toISOString(), payment_mode: "COD", cod_amount: 500,
        customer: { name: "Arjun Nair", phone: "9123456789", preferred_language: "en" },
        address: { line1: "2 Old Rd", city: "Pune", pincode: "411001" }, items: [],
      });
      const r2 = await svc1.startFromAwb("DLVPERS2", KEY);
      clock = new Date("2026-12-21T10:35:00+05:30");
      await svc1.tick(r2!.conv.s.id);
      clock = new Date("2026-12-21T11:10:00+05:30");
      await svc1.tick(r2!.conv.s.id);

      // Restart with a fresh Service instance over the same db
      const svc2 = await makeSvc();
      svc2.rebindRestored(KEY);
      expect(svc2.convs.size).toBe(2);
      expect(svc2.optedOut.size).toBe(1);
      expect(svc2.brands.get("boAt")?.tone).toBe("concise");
      expect(svc2.brands.get("boAt")?.allowedActions).toEqual(["reattempt", "rto"]);
      expect(svc2.listVoiceCalls().length).toBe(1);

      // Opted-out phone stays blocked even after restart
      tms.addShipment("DLVPERS3");
      tms.ndrs.push({
        ndr_id: "NP3", awb: "DLVPERS3", brand: "Plum", reason_code: "CUSTOMER_NOT_REACHABLE",
        courier_remark: "", attempt_no: 1, attempted_at: clock.toISOString(), payment_mode: "COD", cod_amount: 500,
        customer: { name: "Riya Sen", phone: "9876543210", preferred_language: "en" },
        address: { line1: "1 Old Rd", city: "Mumbai", pincode: "400013" }, items: [],
      });
      const blocked = await svc2.startFromAwb("DLVPERS3", KEY);
      expect(blocked).toBeNull();
      await db.close();
    } finally {
      await tms.stop();
    }
  }, 20000);
});

describe("brand config enforcement (G2)", () => {
  it("blocks prepaid when a brand disables prepaid", async () => {
    const tms = await new FakeTms().start();
    const db = new PGlite();
    try {
      const svc = await new Service({
        db,
        tmsBaseUrl: tms.url,
        limiter: () => new RateLimiter({ limit: 1_000_000, reserved: 0 }),
        log: () => {},
      }).init();
      await svc.updateBrand("Snitch", { allowedActions: ["reattempt", "address", "rto"] });
      tms.addShipment("DLVBR1");
      tms.ndrs.push({
        ndr_id: "NB1", awb: "DLVBR1", brand: "Snitch", reason_code: "COD_NOT_READY",
        courier_remark: "", attempt_no: 1, attempted_at: new Date().toISOString(), payment_mode: "COD", cod_amount: 500,
        customer: { name: "Kabir", phone: "9888877777", preferred_language: "en" },
        address: { line1: "1 Rd", city: "Delhi", pincode: "110001" }, items: [],
      });
      const r = await svc.startFromAwb("DLVBR1", KEY);
      await svc.handle(r!.conv.s.id, "Can I pay online?");
      expect(tms.shipments.get("DLVBR1").payment_mode).toBe("COD");
      expect(r!.conv.s.outcome).toBeUndefined();
      await db.close();
    } finally {
      await tms.stop();
    }
  }, 20000);
});

describe("demo seed data", () => {
  it("seeds 28 realistic conversations, 4 voice calls and 2 opt-outs idempotently", async () => {
    const svc = await new Service({ tmsBaseUrl: "http://127.0.0.1:1", log: () => {} }).init();
    const r1 = await svc.seedDemo();
    expect(r1.conversations).toBe(28);
    expect(r1.voiceCalls).toBe(4);
    expect(r1.optOuts).toBe(2);
    const m = svc.metrics();
    expect(m.started).toBe(28);
    expect(m.rescued).toBe(15);
    expect(m.cost.withinTarget).toBe(true);
    const tl = await svc.timeline("DLVDEMO1001", "any-key");
    expect(tl.tms.some((e) => e.event === "REATTEMPT_SCHEDULED")).toBe(true);
    const r2 = await svc.seedDemo();
    expect(r2.conversations).toBe(0);
    expect(r2.voiceCalls).toBe(0);
  }, 20000);
});

describe("unit economics, LLM masking & extra NLU", () => {
  it("keeps cost per rescued shipment well under INR 10", () => {
    const c = estimateCost({ conversations: 300, rescued: 183, voiceCalls: 21 });
    expect(c.withinTarget).toBe(true);
    expect(c.costPerRescuedInr).toBeLessThan(10);
    expect(c.estimatedRtoSavedInr).toBe(183 * 175);
  });

  it("masks phones, emails, pincodes and house numbers before LLM calls", () => {
    const masked = maskForLlm("Call 9876543210, mail a@b.com, Flat 302, pincode 560038");
    expect(masked).not.toContain("9876543210");
    expect(masked).not.toContain("a@b.com");
    expect(masked).not.toContain("560038");
    expect(masked).not.toContain("302");
  });

  it("parses weekdays, abbreviations and guards against 'not sure'", () => {
    const mon = new Date("2026-12-21T10:00:00+05:30");
    expect(features("Wednesday morning", mon).when).toEqual({ day: 3 - 1, slot: "morning" });
    expect(features("Thursday morning", mon).when).toEqual({ day: 3, slot: "morning" });
    expect(features("Friday morning", mon).when.day).toBeUndefined();
    expect(features("tmrw evng", mon).when).toEqual({ day: 1, slot: "evening" });
    expect(features("not sure yet", mon).yes).toBe(false);
    expect(features("noooooooooo", mon).no).toBe(true);
    expect(features("yessssss", mon).yes).toBe(true);
    expect(features("today", mon).hasWhen).toBe(true);
    expect(isSafeLlmReply("Take your time! Let me know whenever you are ready.")).toBe(true);
    expect(isSafeLlmReply("We can offer 10% discount if you accept.")).toBe(false);
    expect(isSafeLlmReply("Click https://fake.link to pay")).toBe(false);
  });
});
