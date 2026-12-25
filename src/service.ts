import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { TmsClient } from "./tms/client.ts";
import { limiterFor, type RateLimiter } from "./tms/rate-limiter.ts";
import { PgWriteLedger } from "./tms/write-ledger.ts";
import type { NdrEvent, Shipment } from "./tms/types.ts";
import { Conversation, REASONS, RESCUED_OUTCOMES, TERMINAL_OUTCOMES, type ConvState, type Reason } from "./agent/conversation.ts";
import { hashPhone, maskPhone, redact } from "./safety/mask.ts";
import type { Lang } from "./agent/text.ts";

export class NotFoundError extends Error {}

export interface ServiceOptions {
  tmsBaseUrl: string;
  now?: () => Date;
  reminderMs?: number;
  /** Override the rate limiter per TMS key (tests and the eval harness). */
  limiter?: () => RateLimiter;
  db?: PGlite;
  log?: (line: string) => void;
}

export interface StartResult {
  conv: Conversation;
  messages: string[];
}

export class Service {
  readonly convs = new Map<string, Conversation>();
  private readonly byAwb = new Map<string, string>();
  /** Hashed phone numbers that said STOP. Checked before every new conversation. */
  readonly optedOut = new Set<string>();
  private readonly clients = new Map<string, TmsClient>();
  private ledger!: PgWriteLedger;

  constructor(private readonly o: ServiceOptions) {}

  async init(): Promise<this> {
    this.ledger = new PgWriteLedger(this.o.db ?? new PGlite());
    await this.ledger.migrate();
    return this;
  }

  /** Starts (or returns the existing) conversation for one shipment's NDR. */
  async startFromAwb(awb: string, apiKey: string): Promise<StartResult | null> {
    const ndr = await this.tmsFor(apiKey).getNdr(awb);
    if (!ndr) throw new NotFoundError("no NDR for this shipment");
    return this.startFromNdr(ndr, apiKey);
  }

  startFromNdr(ndr: NdrEvent, apiKey: string): StartResult | null {
    const existing = this.byAwb.get(ndr.awb);
    if (existing) {
      const conv = this.convs.get(existing)!;
      return { conv, messages: conv.s.messages.filter((m) => m.from === "bot").slice(0, 1).map((m) => m.text) };
    }
    const phoneHash = hashPhone(ndr.customer.phone);
    if (this.optedOut.has(phoneHash)) return null;

    const state: ConvState = {
      id: randomUUID().slice(0, 12),
      awb: ndr.awb,
      brand: ndr.brand,
      city: ndr.address.city,
      reason: (REASONS as readonly string[]).includes(ndr.reason_code) ? (ndr.reason_code as Reason) : "CUSTOMER_NOT_REACHABLE",
      name: ndr.customer.name.split(/\s+/)[0] ?? "customer",
      phoneHash,
      phoneMasked: maskPhone(ndr.customer.phone),
      lang: langFor(ndr.customer.preferred_language),
      stage: "ask_when",
      when: {},
      addr: {},
      discounted: false,
      escalated: false,
      unknown: 0,
      reminders: 0,
      optedOut: false,
      optOutPending: false,
      messages: [],
      events: [],
      startedAt: this.now().toISOString(),
      lastBotAt: this.now().toISOString(),
    };
    const conv = new Conversation(
      { tms: this.tmsFor(apiKey), now: () => this.now(), reminderMs: this.o.reminderMs ?? 30 * 60_000, onOptOut: (h) => this.optedOut.add(h) },
      state,
    );
    this.convs.set(state.id, conv);
    this.byAwb.set(ndr.awb, state.id);
    const messages = conv.start();
    this.log("conversation_started", { id: state.id, awb: state.awb, reason: state.reason, lang: state.lang });
    return { conv, messages };
  }

  /** Customer message in. Returns the replies. */
  async handle(id: string, text: string): Promise<string[]> {
    const conv = this.get(id);
    const replies = await conv.receive(text);
    if (conv.s.optedOut) this.log("opted_out", { id, awb: conv.s.awb });
    return replies;
  }

  /** Runs the reminder and silence checks for one conversation, or for all of them. */
  async tick(id?: string): Promise<number> {
    const list = id ? [this.get(id)] : [...this.convs.values()];
    let sent = 0;
    for (const c of list) {
      const replies = await c.tick().catch(() => []);
      sent += replies.length;
    }
    return sent;
  }

  /** Re-sends writes that were left unknown by an outage. Call on boot. */
  async resumePending(apiKey: string): Promise<number> {
    const done = await this.tmsFor(apiKey).resumePending();
    this.log("resumed_pending_writes", { count: done.length, ok: done.filter((d) => d.ok).length });
    return done.length;
  }

  /** Pulls open NDRs and starts a conversation for each one not yet seen. */
  async pollOnce(apiKey: string): Promise<{ seen: number; started: number }> {
    let seen = 0;
    let started = 0;
    for await (const ndr of this.tmsFor(apiKey).listNdrs("open")) {
      seen++;
      if (!this.byAwb.has(ndr.awb) && this.startFromNdr(ndr, apiKey)) started++;
    }
    this.log("poll_done", { seen, started });
    return { seen, started };
  }

  get(id: string): Conversation {
    const c = this.convs.get(id);
    if (!c) throw new NotFoundError("no such conversation");
    return c;
  }

  summary(c: Conversation) {
    const s = c.s;
    const last = s.messages.at(-1);
    return {
      id: s.id,
      awb: s.awb,
      brand: s.brand,
      city: s.city,
      reason: s.reason,
      name: initials(s.name),
      lang: s.lang,
      stage: s.stage,
      outcome: s.outcome ?? null,
      escalated: s.escalated,
      escalation: s.escalation ?? null,
      optedOut: s.optedOut,
      reached: Boolean(s.lastCustomerAt),
      startedAt: s.startedAt,
      lastMessageAt: last?.at ?? s.startedAt,
    };
  }

  list(filter: { status?: string; reason?: string; lang?: string; q?: string } = {}) {
    return [...this.convs.values()]
      .filter((c) => {
        const s = c.s;
        if (filter.status === "open" && (s.outcome && TERMINAL_OUTCOMES.includes(s.outcome))) return false;
        if (filter.status === "escalated" && !s.escalated) return false;
        if (filter.status === "resolved" && !(s.outcome && TERMINAL_OUTCOMES.includes(s.outcome))) return false;
        if (filter.reason && s.reason !== filter.reason) return false;
        if (filter.lang && s.lang !== filter.lang) return false;
        if (filter.q && !s.awb.toLowerCase().includes(filter.q.toLowerCase())) return false;
        return true;
      })
      .map((c) => this.summary(c))
      .sort((a, b) => (a.lastMessageAt < b.lastMessageAt ? 1 : -1));
  }

  detail(id: string) {
    const c = this.get(id);
    return { ...this.summary(c), phone: c.s.phoneMasked, addr: c.s.addr, addrWritten: c.s.addrWritten ?? null, booked: c.s.booked ?? null, messages: c.s.messages, events: c.s.events, outcomeDetail: c.s.outcomeDetail ?? null };
  }

  /** The shipment as the TMS sees it, plus our own events for it. */
  async timeline(awb: string, apiKey: string) {
    const tmsShipment: Shipment = await this.tmsFor(apiKey).getShipment(awb);
    const convId = this.byAwb.get(awb);
    return { awb, tms: tmsShipment.timeline, agent: convId ? this.get(convId).s.events : [] };
  }

  metrics() {
    const all = [...this.convs.values()].map((c) => c.s);
    const resolved = all.filter((s) => s.outcome && TERMINAL_OUTCOMES.includes(s.outcome));
    const rescued = all.filter((s) => s.outcome && RESCUED_OUTCOMES.includes(s.outcome));
    const mins = resolved
      .filter((s) => s.resolvedAt)
      .map((s) => (Date.parse(s.resolvedAt!) - Date.parse(s.startedAt)) / 60_000)
      .sort((a, b) => a - b);
    const median = mins.length ? mins[Math.floor(mins.length / 2)]! : null;
    const byReason: Record<string, { started: number; rescued: number }> = {};
    for (const s of all) {
      const r = (byReason[s.reason] ??= { started: 0, rescued: 0 });
      r.started++;
      if (s.outcome && RESCUED_OUTCOMES.includes(s.outcome)) r.rescued++;
    }
    const byOutcome: Record<string, number> = {};
    for (const s of all) byOutcome[s.outcome ?? "open"] = (byOutcome[s.outcome ?? "open"] ?? 0) + 1;
    return {
      started: all.length,
      contacted: all.filter((s) => s.messages.some((m) => m.from === "bot")).length,
      reached: all.filter((s) => s.lastCustomerAt).length,
      resolved: resolved.length,
      rescued: rescued.length,
      rescuedPct: all.length ? Math.round((1000 * rescued.length) / all.length) / 10 : 0,
      medianMinutesToResolve: median === null ? null : Math.round(median * 10) / 10,
      escalated: all.filter((s) => s.escalated).length,
      optedOut: all.filter((s) => s.optedOut).length,
      byReason,
      byOutcome,
    };
  }

  private tmsFor(apiKey: string): TmsClient {
    const id = apiKey.slice(-6) + apiKey.length; // cache key only; the full key never leaves this map
    let c = this.clients.get(id);
    if (!c) {
      c = new TmsClient({
        baseUrl: this.o.tmsBaseUrl,
        apiKey,
        ledger: this.ledger,
        limiter: this.o.limiter?.() ?? limiterFor(apiKey),
      });
      this.clients.set(id, c);
    }
    return c;
  }

  private now(): Date {
    return this.o.now?.() ?? new Date();
  }

  log(event: string, fields: Record<string, unknown> = {}): void {
    const line = JSON.stringify({ ts: this.now().toISOString(), event, ...redact(fields) });
    (this.o.log ?? console.log)(line);
  }
}

function langFor(pref: "en" | "hi" | "ta" | null | undefined): Lang {
  return pref === "hi" || pref === "ta" ? pref : "en";
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((w) => `${w[0]}.`).join(" ");
}
