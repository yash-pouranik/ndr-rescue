import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { buildServer } from "../src/server.ts";
import type { Config } from "../src/config.ts";
import { harness, KEY } from "./helpers.ts";

let h: Awaited<ReturnType<typeof harness>>;
let server: Server;
let base = "";
const cfgFor = (o: Partial<Config> = {}): Config => ({
  port: 0, tmsBaseUrl: "", evalHooks: true, consoleToken: "s3cret", pollMs: 0, reminderMs: 1, voiceFallback: true, seedDemo: false, ...o,
});

async function up(cfg: Config) {
  server = buildServer(h.svc, cfg);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
beforeEach(async () => (h = await harness()));
afterEach(async () => {
  await new Promise((r) => server.close(r));
  await h.stop();
});

describe("eval hooks", () => {
  it("are not served unless enabled", async () => {
    await up(cfgFor({ evalHooks: false }));
    const r = await fetch(`${base}/api/eval/conversations`, { method: "POST", body: "{}" });
    expect(r.status).toBe(404);
  });

  it("start a conversation from the sandbox and take messages", async () => {
    await up(cfgFor());
    h.tms.addShipment("DLVHTTP1");
    h.tms.ndrs.push({ ndr_id: "N1", awb: "DLVHTTP1", brand: "Plum", reason_code: "FUTURE_DELIVERY_REQUESTED", attempt_no: 1, attempted_at: "", payment_mode: "COD", cod_amount: 1, customer: { name: "Ravi", phone: "9111111111", preferred_language: "en" }, address: { line1: "x", city: "Pune", pincode: "411001" }, items: [] });
    const start = await fetch(`${base}/api/eval/conversations`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ awb: "DLVHTTP1", tms_api_key: KEY }),
    }).then((r) => r.json());
    expect(start.conversation_id).toBeTruthy();
    expect(start.messages[0].text).toMatch(/Ravi|DLVHTTP1/);
    const reply = await fetch(`${base}/api/eval/conversations/${start.conversation_id}/messages`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Tomorrow evening" }),
    }).then((r) => r.json());
    expect(reply.messages[0].text).toMatch(/confirm/i);
  });
});

describe("ops console", () => {
  it("refuses requests without the token", async () => {
    await up(cfgFor());
    expect((await fetch(`${base}/api/console/metrics`)).status).toBe(401);
    expect((await fetch(`${base}/api/console/metrics`, { headers: { "x-console-token": "nope" } })).status).toBe(401);
  });

  it("refuses everything when no token is configured", async () => {
    await up(cfgFor({ consoleToken: undefined }));
    expect((await fetch(`${base}/api/console/metrics`, { headers: { "x-console-token": "x" } })).status).toBe(503);
  });

  it("serves metrics and conversations with the token, without phone numbers", async () => {
    await up(cfgFor());
    await h.start("ADDRESS_ISSUE", { phone: "9222222222", name: "Meera Iyer" });
    const headers = { "x-console-token": "s3cret" };
    const m = await fetch(`${base}/api/console/metrics`, { headers }).then((r) => r.json());
    expect(m.started).toBe(1);
    const list = await fetch(`${base}/api/console/conversations`, { headers }).then((r) => r.json());
    expect(list.items[0].name).toBe("M.");
    expect(JSON.stringify(list)).not.toContain("9222222222");
    const id = list.items[0].id;
    const detail = await fetch(`${base}/api/console/conversations/${id}`, { headers }).then((r) => r.json());
    expect(detail.phone).toBe("••••••2222");
    expect(JSON.stringify(detail)).not.toContain("9222222222");
  });

  it("lets ops take over and blocks ops messages to opted-out customers", async () => {
    await up(cfgFor());
    const { id, conv } = await h.start("CUSTOMER_NOT_REACHABLE");
    const headers = { "x-console-token": "s3cret", "content-type": "application/json" };
    const taken = await fetch(`${base}/api/console/conversations/${id}/takeover`, { method: "POST", headers }).then((r) => r.json());
    expect(taken.escalated).toBe(true);
    const sent = await fetch(`${base}/api/console/conversations/${id}/messages`, { method: "POST", headers, body: JSON.stringify({ text: "Hello from ops" }) });
    expect(sent.status).toBe(200);
    conv.s.optedOut = true;
    const blocked = await fetch(`${base}/api/console/conversations/${id}/messages`, { method: "POST", headers, body: JSON.stringify({ text: "again" }) });
    expect(blocked.status).toBe(409);
  });
});
