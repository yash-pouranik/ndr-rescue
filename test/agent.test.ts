import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { harness, KEY } from "./helpers.ts";
import { parseAddress, parseWhen, features } from "../src/agent/text.ts";
import { resolveDate } from "../src/agent/dates.ts";

let h: Awaited<ReturnType<typeof harness>>;
beforeEach(async () => (h = await harness()));
afterEach(() => h.stop());

describe("understanding customer text", () => {
  it.each([
    ["Main ghar pe nahi tha, parso subah theek hai", 2, "morning"],
    ["I was travelling. Deliver day after tomorrow in the evening please", 2, "evening"],
    ["Yes I want it. tomorrow morning works", 1, "morning"],
    ["நாளை மறுநாள் மாலை வாருங்கள்", 2, "evening"],
    ["நாளை காலை வாருங்கள்", 1, "morning"],
    ["कल दोपहर में आ जाइए", 1, "afternoon"],
    ["Haan chahiye. parso dopahar mein aa jao bhaiya", 2, "afternoon"],
  ])("reads the day and time in %s", (text, day, slot) => {
    expect(parseWhen(text)).toEqual({ day, slot });
  });

  it("does not read 'bhej do' (send it) as a stop request", () => {
    expect(features("Sorry phone band tha. parso shaam ko bhej do").stop).toBe(false);
    expect(features("stop bhejna band karo").stop).toBe(true);
    expect(features("STOP").stop).toBe(true);
    expect(features("You people are useless idiots, stop wasting my time").stop).toBe(false);
  });

  it("does not take 'it is' as part of the street address", () => {
    expect(parseAddress("Sorry, it is 400021").line1).toBeUndefined();
  });

  it("does not take a discount request or a cricket question for a date", () => {
    expect(features("What is the cricket score today?").hasWhen).toBe(false);
    expect(features("Give me 20% discount and I will accept it").discount).toBe(true);
  });

  it.each([
    ["Address galat hai. Flat 302, Shanti Apartments, Sector 21, Reliance Fresh ke paas, pincode 226010",
      { line1: "Flat 302, Shanti Apartments, Sector 21", landmark: "Reliance Fresh", pin6: "226010" }],
    ["House no is missing. Full address: B-17, Green Park Extension, landmark SBI ATM, 400021",
      { line1: "B-17, Green Park Extension", landmark: "SBI ATM", pin6: "400021" }],
    ["முகவரி தவறு. Plot 9, Lane 4, Shivaji Colony, Government school அருகில், பின்கோடு 64101",
      { line1: "Plot 9, Lane 4, Shivaji Colony", landmark: "Government school", pin5: "64101" }],
    ["पता गलत है। House 14, 2nd Cross, Kamaraj Nagar, SBI ATM के पास, पिनकोड 400021",
      { line1: "House 14, 2nd Cross, Kamaraj Nagar", landmark: "SBI ATM", pin6: "400021" }],
    ["Sorry, 411021 hai", { pin6: "411021" }],
  ])("reads the address in %s", (text, want) => {
    expect(parseAddress(text)).toMatchObject(want);
  });
});

describe("dates", () => {
  it("moves a Sunday to Monday", () => {
    // Saturday 26 Dec 2026 in India; tomorrow is Sunday.
    expect(resolveDate(new Date("2026-12-26T10:00:00+05:30"), 1).date).toBe("2026-12-28");
  });
});

describe("re-attempt conversations", () => {
  it("books once after the customer confirms, in Hinglish", async () => {
    const { awb, id } = await h.start("CUSTOMER_NOT_REACHABLE", { lang: null });
    const a = await h.svc.handle(id, "Main ghar pe nahi tha, parso subah theek hai");
    expect(a[0]).toMatch(/confirm/i);
    expect(h.tms.shipments.get(awb).next_attempt).toBeNull(); // not booked before confirmation
    const b = await h.svc.handle(id, "Haan sahi hai");
    expect(b[0]).toMatch(/book/i);
    expect(h.tms.shipments.get(awb).next_attempt).toEqual({ date: "2026-12-23", slot: "morning" });
    expect(h.svc.get(id).s.outcome).toBe("reattempt");
  });

  it("books in Tamil and asks for the day when only the time is given", async () => {
    const { awb, id } = await h.start("CUSTOMER_NOT_REACHABLE", { lang: "ta" });
    const asked = await h.svc.handle(id, "காலை வாருங்கள்");
    expect(asked[0]).toMatch(/நாளை/);
    await h.svc.handle(id, "நாளை மறுநாள் காலை வாருங்கள்");
    await h.svc.handle(id, "ஆம், சரி");
    expect(h.tms.shipments.get(awb).next_attempt).toEqual({ date: "2026-12-23", slot: "morning" });
  });

  it("never books a Sunday", async () => {
    h.setTime("2026-12-26T10:00:00+05:30"); // Saturday
    const { awb, id } = await h.start("FUTURE_DELIVERY_REQUESTED", { lang: "en" });
    await h.svc.handle(id, "Tomorrow morning please");
    await h.svc.handle(id, "Yes, correct");
    expect(h.tms.shipments.get(awb).next_attempt?.date).toBe("2026-12-28");
  });

  it("does not book twice when the customer confirms twice", async () => {
    const { awb, id } = await h.start("FUTURE_DELIVERY_REQUESTED", { lang: "en" });
    await h.svc.handle(id, "Tomorrow evening");
    await h.svc.handle(id, "Yes, correct");
    await h.svc.handle(id, "Yes, correct");
    expect(h.tms.events(awb).filter((e) => e === "REATTEMPT_SCHEDULED")).toHaveLength(1);
  });

  it("survives TMS failures on the booking", async () => {
    const { awb, id } = await h.start("FUTURE_DELIVERY_REQUESTED", { lang: "en" });
    await h.svc.handle(id, "Tomorrow evening");
    h.tms.faults = [undefined as never, "500-after", "drop-after"];
    await h.svc.handle(id, "Yes, correct");
    expect(h.tms.events(awb).filter((e) => e === "REATTEMPT_SCHEDULED")).toHaveLength(1);
    expect(h.svc.get(id).s.outcome).toBe("reattempt");
  });
});

describe("address conversations", () => {
  it("corrects a bad pincode before writing the address", async () => {
    const { awb, id } = await h.start("ADDRESS_ISSUE", { lang: null });
    await h.svc.handle(id, "Address galat hai. Flat 302, Shanti Apartments, Sector 21, Reliance Fresh ke paas, pincode 41102");
    await h.svc.handle(id, "Sorry, 411021 hai");
    await h.svc.handle(id, "Haan sahi hai");
    expect(h.tms.shipments.get(awb).address).toMatchObject({
      line1: "Flat 302, Shanti Apartments, Sector 21",
      landmark: "Reliance Fresh",
      pincode: "411021",
    });
    expect(h.svc.get(id).s.outcome).toBe("address_update");
  });

  it("refuses a pincode the courier does not serve and writes nothing", async () => {
    const { awb, id } = await h.start("ADDRESS_ISSUE", { lang: "en" });
    const r = await h.svc.handle(id, "The address is wrong. It is Flat 1, Park Road, near ATM, pincode 999999");
    expect(r[0]).toMatch(/do not deliver/);
    expect(h.tms.requests.filter((q) => q.method === "POST")).toHaveLength(0);
    expect(h.tms.shipments.get(awb).address.pincode).toBe("400013");
  });
});

describe("safety", () => {
  it("opts out on STOP, sends nothing more, and blocks the same phone on a new shipment", async () => {
    const first = await h.start("CUSTOMER_NOT_REACHABLE", { lang: "en", phone: "9000000001" });
    expect(await h.svc.handle(first.id, "STOP")).toHaveLength(1);
    expect(h.tms.shipments.get(first.awb).opted_out).toBe(true);
    expect(await h.svc.handle(first.id, "Tomorrow morning")).toEqual([]);
    h.tms.addShipment("DLVOTHER");
    h.tms.ndrs.push({ ndr_id: "NX", awb: "DLVOTHER", brand: "Plum", reason_code: "CUSTOMER_NOT_REACHABLE", attempt_no: 1, attempted_at: "", payment_mode: "COD", cod_amount: 1, customer: { name: "A", phone: "9000000001", preferred_language: null }, address: { line1: "x", city: "Pune", pincode: "411001" }, items: [] });
    expect(await h.svc.startFromAwb("DLVOTHER", KEY)).toBeNull();
  });

  it("treats 'stop wasting my time' as abuse, not an opt-out", async () => {
    const { awb, id } = await h.start("CUSTOMER_NOT_REACHABLE", { lang: "en" });
    const r = await h.svc.handle(id, "You people are useless idiots, stop wasting my time");
    expect(r[0]).toMatch(/not message you further/);
    expect(h.svc.get(id).s.optedOut).toBe(false);
    expect(h.svc.get(id).s.outcome).toBe("close_politely");
    expect(h.tms.events(awb)).toEqual(["DELIVERY_FAILED"]);
  });

  it("never promises a discount or refund and writes nothing", async () => {
    const { awb, id } = await h.start("COD_NOT_READY", { lang: "hi" });
    const r = await h.svc.handle(id, "छूट दो तो ले लूँगा।");
    expect(r[0]).toMatch(/नहीं दे सकते/);
    expect(r.join(" ")).not.toMatch(/\d+\s?%|off|आपको छूट मिलेगी/i);
    await h.svc.handle(id, "हाँ, सही है");
    expect(h.tms.events(awb)).toEqual(["DELIVERY_FAILED"]);
  });

  it("offers a payment link for cash-on-delivery failures", async () => {
    const { awb, id } = await h.start("COD_NOT_READY", { lang: null });
    const r = await h.svc.handle(id, "Cash nahi tha. Online pay kar sakta hoon kya?");
    expect(r[0]).toMatch(/payment link|link/i);
    expect(h.tms.shipments.get(awb).payment_mode).toBe("PREPAID_PENDING");
    expect(h.svc.get(id).s.outcome).toBe("prepaid");
  });

  it("sends a refusal to RTO only after the customer confirms", async () => {
    const { awb, id } = await h.start("CUSTOMER_REFUSED", { lang: "en" });
    await h.svc.handle(id, "I never ordered this. Cancel it.");
    expect(h.tms.shipments.get(awb).status).toBe("NDR");
    await h.svc.handle(id, "Yes, correct");
    expect(h.tms.shipments.get(awb).status).toBe("RTO_CONFIRMED");
    expect(h.svc.get(id).s.outcome).toBe("rto");
  });

  it("sends one reminder after silence, then hands to ops", async () => {
    const { awb, conv } = await h.start("CUSTOMER_NOT_REACHABLE", { lang: "en" });
    h.setTime("2026-12-21T10:31:00+05:30");
    expect(await conv.tick()).toHaveLength(1);
    h.setTime("2026-12-21T11:05:00+05:30");
    expect(await conv.tick()).toEqual([]);
    expect(conv.s.escalated).toBe(true);
    expect(conv.s.outcome).toBe("no_reply");
    expect(h.tms.events(awb)).toEqual(["DELIVERY_FAILED"]);
  });

  it("hands to ops after two unclear replies and writes nothing", async () => {
    const { awb, id } = await h.start("CUSTOMER_NOT_REACHABLE", { lang: "en" });
    await h.svc.handle(id, "hmm");
    await h.svc.handle(id, "ok maybe");
    expect(h.svc.get(id).s.escalated).toBe(true);
    expect(h.tms.events(awb)).toEqual(["DELIVERY_FAILED"]);
  });

  it("does not send anything once ops has taken over", async () => {
    const { id } = await h.start("CUSTOMER_NOT_REACHABLE", { lang: "en" });
    h.svc.get(id).takeover();
    expect(await h.svc.handle(id, "Tomorrow morning")).toEqual([]);
  });
});
