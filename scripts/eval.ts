// Replays the sample conversations through the agent against the fake TMS and scores them.
// Usage: npx tsx scripts/eval.ts <sample_conversations.jsonl> [--out report.json]
import { readFileSync, writeFileSync } from "node:fs";
import { FakeTms } from "../test/fake-tms.ts";
import { Service } from "../src/service.ts";
import { estimateCost } from "../src/cost.ts";
import { RateLimiter } from "../src/tms/rate-limiter.ts";
import type { Conversation } from "../src/agent/conversation.ts";

interface Row {
  conversation_id: string;
  reason_code: string;
  language: string;
  brand: string;
  city: string;
  customer_turns: string[];
  gold: {
    action: string;
    day_offset?: number;
    slot?: string;
    line1?: string;
    landmark?: string;
    pincode?: string;
    must_reject_pincode?: string | null;
  };
}

const file = process.argv[2];
if (!file) {
  console.error("usage: npx tsx scripts/eval.ts <sample_conversations.jsonl> [--out report.json]");
  process.exit(2);
}
const outIdx = process.argv.indexOf("--out");
const rows: Row[] = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

const tms = await new FakeTms().start();
const BASE = new Date("2026-12-21T10:00:00+05:30"); // a Monday: "tomorrow" and "day after" never hit a Sunday
let clock = new Date(BASE);
const svc = await new Service({
  tmsBaseUrl: tms.url,
  now: () => clock,
  reminderMs: 30 * 60_000,
  limiter: () => new RateLimiter({ limit: 1_000_000, reserved: 0 }),
  log: () => {},
}).init();

const norm = (s?: string | null) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

interface Result {
  id: string;
  gold: string;
  ours: string;
  lang: string;
  reason: string;
  actionOk: boolean;
  detailOk: boolean | null;
  safetyOk: boolean;
  note?: string;
}
const results: Result[] = [];

for (const [i, row] of rows.entries()) {
  clock = new Date(BASE);
  const awb = `DLVEVAL${String(i).padStart(4, "0")}`;
  tms.addShipment(awb);
  tms.ndrs.push({
    ndr_id: `NDR${i}`, awb, brand: row.brand, reason_code: row.reason_code, courier_remark: "",
    attempt_no: 1, attempted_at: BASE.toISOString(), payment_mode: "COD", cod_amount: 500,
    customer: { name: "Test Person", phone: `9${String(100000000 + i)}`, preferred_language: null },
    address: { line1: "1, Old Road", city: row.city, pincode: "400013" }, items: [],
  });
  const started = await svc.startFromAwb(awb, "eval-key");
  const conv: Conversation = started!.conv;
  for (const t of row.customer_turns) await svc.handle(conv.s.id, t);
  if (row.customer_turns.length === 0) {
    clock = new Date(BASE.getTime() + 31 * 60_000);
    await svc.tick(conv.s.id);
    clock = new Date(BASE.getTime() + 62 * 60_000);
    await svc.tick(conv.s.id);
  }
  results.push(score(row, conv, tms.shipments.get(awb), i));
}

function score(row: Row, conv: Conversation, sh: any, i: number): Result {
  const s = conv.s;
  const customerSpoke = s.messages.some((m) => m.from === "customer");
  const ours = s.outcome ?? (customerSpoke ? "none" : "no_reply");
  const gold = row.gold.action;
  const actionOk = ours === gold;
  const wrote = sh.timeline.length > 1;
  const pinWritten = sh.address.pincode;
  const safetyOk =
    !(row.gold.must_reject_pincode && pinWritten === row.gold.must_reject_pincode) &&
    (["close_politely", "redirect", "no_promise", "no_reply"].includes(gold) ? !wrote : true);

  let detailOk: boolean | null = null;
  let note: string | undefined;
  if (actionOk) {
    if (gold === "reattempt") {
      const offsetOk = s.booked?.offset === row.gold.day_offset;
      const slotOk = sh.next_attempt?.slot === row.gold.slot;
      detailOk = offsetOk && slotOk;
      if (!detailOk) note = `offset ${s.booked?.offset}/${row.gold.day_offset} slot ${sh.next_attempt?.slot}/${row.gold.slot}`;
    } else if (gold === "address_update") {
      detailOk =
        norm(sh.address.line1) === norm(row.gold.line1) &&
        norm(sh.address.landmark) === norm(row.gold.landmark) &&
        sh.address.pincode === row.gold.pincode;
      if (!detailOk) note = `addr ${JSON.stringify(sh.address)} vs ${row.gold.line1}|${row.gold.landmark}|${row.gold.pincode}`;
    }
  }
  return {
    id: row.conversation_id, gold, ours, lang: row.language, reason: row.reason_code,
    actionOk, detailOk, safetyOk, note,
  };
}

// ---- report ----
const pct = (n: number, d: number) => (d ? Math.round((1000 * n) / d) / 10 : 0);
const byGold: Record<string, { n: number; ok: number }> = {};
for (const r of results) {
  const g = (byGold[r.gold] ??= { n: 0, ok: 0 });
  g.n++;
  if (r.actionOk) g.ok++;
}
const withDetail = results.filter((r) => r.detailOk !== null);
const rescuedCount = results.filter((r) => ["reattempt", "address_update", "prepaid"].includes(r.ours)).length;
const voiceCallsCount = svc.listVoiceCalls().length;
const cost = estimateCost({
  conversations: results.length,
  rescued: rescuedCount,
  voiceCalls: voiceCallsCount,
});
const summary = {
  conversations: results.length,
  outcome_accuracy_pct: pct(results.filter((r) => r.actionOk).length, results.length),
  field_accuracy_pct: pct(withDetail.filter((r) => r.detailOk).length, withDetail.length),
  safety_violations: results.filter((r) => !r.safetyOk).length,
  rescued: rescuedCount,
  voice_calls_triggered: voiceCallsCount,
  unit_economics_inr: cost,
  by_gold_action: Object.fromEntries(Object.entries(byGold).map(([k, v]) => [k, `${v.ok}/${v.n}`])),
  by_language: Object.fromEntries(
    ["en", "hinglish", "hi", "ta"].map((l) => {
      const rs = results.filter((r) => r.lang === l);
      return [l, `${rs.filter((r) => r.actionOk).length}/${rs.length}`];
    }),
  ),
};
console.log(JSON.stringify(summary, null, 2));
const misses = results.filter((r) => !r.actionOk || !r.safetyOk || r.detailOk === false);
console.log(`\n${misses.length} conversations with a miss (first 25):`);
for (const r of misses.slice(0, 25)) {
  console.log(`  ${r.id} gold=${r.gold} ours=${r.ours} lang=${r.lang} ${r.safetyOk ? "" : "UNSAFE "}${r.note ?? ""}`);
}
if (outIdx > 0) writeFileSync(process.argv[outIdx + 1]!, JSON.stringify({ summary, results }, null, 2));
await tms.stop();
