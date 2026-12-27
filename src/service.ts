import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { TmsClient } from "./tms/client.ts";
import { limiterFor, type RateLimiter } from "./tms/rate-limiter.ts";
import { PgWriteLedger } from "./tms/write-ledger.ts";
import type { NdrEvent, Shipment } from "./tms/types.ts";
import { Conversation, REASONS, RESCUED_OUTCOMES, TERMINAL_OUTCOMES, type ConvState, type Reason } from "./agent/conversation.ts";
import { parseWithLlm, type LlmParserConfig } from "./agent/llm.ts";
import { hashPhone, maskPhone, redact } from "./safety/mask.ts";
import type { Lang } from "./agent/text.ts";
import { normalizeBrandConfig, type BrandConfig } from "./brands.ts";
import { estimateCost } from "./cost.ts";
import { AppStorage } from "./storage.ts";
import { buildSeedData } from "./seed.ts";
import { buildVoiceScript, dtmfToOutcome, type VoiceCallRecord } from "./voice.ts";

export class NotFoundError extends Error {}

export interface ServiceOptions {
  tmsBaseUrl: string;
  now?: () => Date;
  reminderMs?: number;
  /** Override the rate limiter per TMS key (tests and the eval harness). */
  limiter?: () => RateLimiter;
  db?: PGlite;
  /** When true, loads conversations, opt-outs, brand configs and voice calls from db on init(). */
  restoreOnInit?: boolean;
  /** Enable automatic outbound voice call fallback after reminder silence. */
  voiceFallback?: boolean;
  /** Optional PII-masked LLM fallback parser. */
  llm?: LlmParserConfig;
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
  readonly brands = new Map<string, BrandConfig>();
  readonly voiceCalls = new Map<string, VoiceCallRecord>();
  private readonly clients = new Map<string, TmsClient>();
  private readonly keyByConv = new Map<string, string>();
  private ledger!: PgWriteLedger;
  private storage!: AppStorage;
  private llmInputTokens = 0;
  private llmOutputTokens = 0;

  constructor(private readonly o: ServiceOptions) {}

  async init(): Promise<this> {
    const db = this.o.db ?? new PGlite();
    this.ledger = new PgWriteLedger(db);
    await this.ledger.migrate();
    this.storage = new AppStorage(db);
    await this.storage.migrate();

    for (const b of await this.storage.loadBrands()) this.brands.set(b.brand, b);

    if (this.o.restoreOnInit) {
      for (const h of await this.storage.loadOptOuts()) this.optedOut.add(h);
      for (const vc of await this.storage.loadVoiceCalls()) this.voiceCalls.set(vc.id, vc);
      const saved = await this.storage.loadConversations();
      for (const state of saved) {
        this.byAwb.set(state.awb, state.id);
        this.convs.set(state.id, this.makeConv(state, "restored-key"));
      }
      this.log("state_restored", { conversations: saved.length, optOuts: this.optedOut.size, voiceCalls: this.voiceCalls.size });
    }
    return this;
  }

  /** Re-binds restored conversations to the active TMS key after a restart. */
  rebindRestored(apiKey: string): void {
    const tms = this.tmsFor(apiKey);
    for (const [id, key] of this.keyByConv) {
      if (key !== "restored-key") continue;
      const prev = this.convs.get(id);
      if (!prev) continue;
      this.convs.set(id, this.makeConv(prev.s, apiKey, tms));
    }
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
    const conv = this.makeConv(state, apiKey);
    this.convs.set(state.id, conv);
    this.byAwb.set(ndr.awb, state.id);
    const messages = conv.start();
    void this.storage.saveConversation(state).catch(() => {});
    this.log("conversation_started", { id: state.id, awb: state.awb, reason: state.reason, lang: state.lang, brand: state.brand });
    return { conv, messages };
  }

  private makeConv(state: ConvState, apiKey: string, tmsOverride?: TmsClient): Conversation {
    this.keyByConv.set(state.id, apiKey);
    const tms = tmsOverride ?? this.tmsFor(apiKey);
    return new Conversation(
      {
        tms,
        now: () => this.now(),
        reminderMs: this.o.reminderMs ?? 30 * 60_000,
        onOptOut: (h) => {
          this.optedOut.add(h);
          void this.storage.addOptOut(h).catch(() => {});
        },
        getBrandConfig: (brand) => this.brands.get(brand),
        onNoReply: async (s) => {
          const bcfg = this.brands.get(s.brand);
          const enabled = (this.o.voiceFallback ?? true) && (bcfg?.voiceFallback ?? true);
          if (enabled) await this.triggerVoiceCall(s.id, "auto_no_reply");
        },
        llmFallback: this.o.llm ? (text, stage, tone) => parseWithLlm(text, stage, this.o.llm!, globalThis.fetch, tone) : undefined,
        onLlmUsage: (inp, out) => {
          this.llmInputTokens += inp;
          this.llmOutputTokens += out;
        },
        onChange: async (s) => {
          await this.storage.saveConversation(s).catch(() => {});
        },
      },
      state,
    );
  }

  /** Customer message in. Returns the replies. */
  async handle(id: string, text: string): Promise<string[]> {
    const conv = this.get(id);
    const replies = await conv.receive(text);
    if (conv.s.optedOut) this.log("opted_out", { id, awb: conv.s.awb });
    return replies;
  }

  /** Persist ops actions (takeover, release, reply). */
  async saveConv(id: string): Promise<void> {
    const conv = this.get(id);
    await this.storage.saveConversation(conv.s).catch(() => {});
  }

  /** Runs the reminder, silence, and outbound voice-call checks for one or all conversations. */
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

  /** Pulls open NDRs to start new conversations and closes conversations whose NDR closed externally. */
  async pollOnce(apiKey: string): Promise<{ seen: number; started: number; closed: number }> {
    let seen = 0;
    let started = 0;
    let closed = 0;
    const tms = this.tmsFor(apiKey);
    for await (const ndr of tms.listNdrs("open")) {
      seen++;
      if (!this.byAwb.has(ndr.awb) && this.startFromNdr(ndr, apiKey)) started++;
    }
    for await (const ndr of tms.listNdrs("closed")) {
      const convId = this.byAwb.get(ndr.awb);
      if (!convId) continue;
      const conv = this.convs.get(convId);
      if (!conv || conv.s.stage === "done" || conv.s.stage === "closed") continue;
      conv.s.stage = "closed";
      conv.s.events.push({ at: this.now().toISOString(), event: "TMS_NDR_CLOSED" });
      await this.storage.saveConversation(conv.s).catch(() => {});
      closed++;
    }
    this.log("poll_done", { seen, started, closed });
    return { seen, started, closed };
  }

  // ---- Brand Config (G2) ----

  listBrands(): BrandConfig[] {
    return [...this.brands.values()].sort((a, b) => a.brand.localeCompare(b.brand));
  }

  async updateBrand(brand: string, partial: Partial<BrandConfig>): Promise<BrandConfig> {
    const clean = await this.storage.saveBrand(normalizeBrandConfig(brand, { ...this.brands.get(brand), ...partial, brand }));
    this.brands.set(clean.brand, clean);
    this.log("brand_config_updated", { brand: clean.brand, tone: clean.tone });
    return clean;
  }

  // ---- Outbound Voice Fallback (Bonus) ----

  listVoiceCalls(): VoiceCallRecord[] {
    return [...this.voiceCalls.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async triggerVoiceCall(convId: string, source: "auto_no_reply" | "manual_ops" = "manual_ops"): Promise<VoiceCallRecord> {
    const conv = this.get(convId);
    const s = conv.s;
    if (s.optedOut) throw new Error("cannot call opted-out customer");
    const existing = [...this.voiceCalls.values()].find((v) => v.convId === convId && v.status === "queued");
    if (existing) return existing;
    const now = this.now().toISOString();
    const rec: VoiceCallRecord = {
      id: `VC-${randomUUID().slice(0, 8)}`,
      convId: s.id,
      awb: s.awb,
      brand: s.brand,
      reason: s.reason,
      lang: s.lang,
      phoneMasked: s.phoneMasked,
      status: "queued",
      outcome: null,
      dtmf: null,
      script: buildVoiceScript({ lang: s.lang, name: s.name, brand: s.brand, awb: s.awb }),
      provider: "mock-ivr",
      createdAt: now,
      updatedAt: now,
    };
    this.voiceCalls.set(rec.id, rec);
    s.events.push({ at: now, event: `VOICE_CALL_QUEUED:${source}:${rec.id}` });
    await this.storage.saveVoiceCall(rec).catch(() => {});
    await this.storage.saveConversation(s).catch(() => {});
    this.log("voice_call_queued", { id: rec.id, awb: s.awb, lang: s.lang, source });
    return rec;
  }

  async completeVoiceCall(callId: string, dtmf: string): Promise<VoiceCallRecord> {
    const rec = this.voiceCalls.get(callId);
    if (!rec) throw new NotFoundError("no such voice call");
    const outcome = dtmfToOutcome(dtmf);
    rec.dtmf = dtmf;
    rec.outcome = outcome;
    rec.status = outcome === "no_answer" ? "no_answer" : "completed";
    rec.updatedAt = this.now().toISOString();
    await this.storage.saveVoiceCall(rec).catch(() => {});
    const conv = this.convs.get(rec.convId);
    if (conv) {
      conv.s.events.push({ at: rec.updatedAt, event: `VOICE_CALL_${rec.status.toUpperCase()}:${outcome}` });
      await this.storage.saveConversation(conv.s).catch(() => {});
    }
    this.log("voice_call_completed", { id: rec.id, awb: rec.awb, status: rec.status, outcome });
    return rec;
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

  list(filter: { status?: string; reason?: string; lang?: string; brand?: string; q?: string } = {}) {
    return [...this.convs.values()]
      .filter((c) => {
        const s = c.s;
        if (filter.status === "open" && s.outcome && TERMINAL_OUTCOMES.includes(s.outcome)) return false;
        if (filter.status === "escalated" && !s.escalated) return false;
        if (filter.status === "resolved" && !(s.outcome && TERMINAL_OUTCOMES.includes(s.outcome))) return false;
        if (filter.reason && s.reason !== filter.reason) return false;
        if (filter.lang && s.lang !== filter.lang) return false;
        if (filter.brand && s.brand !== filter.brand) return false;
        if (filter.q && !s.awb.toLowerCase().includes(filter.q.toLowerCase()) && !s.brand.toLowerCase().includes(filter.q.toLowerCase())) return false;
        return true;
      })
      .map((c) => this.summary(c))
      .sort((a, b) => (a.lastMessageAt < b.lastMessageAt ? 1 : -1));
  }

  detail(id: string) {
    const c = this.get(id);
    const voiceCalls = [...this.voiceCalls.values()].filter((v) => v.convId === id);
    return {
      ...this.summary(c),
      phone: c.s.phoneMasked,
      addr: c.s.addr,
      addrWritten: c.s.addrWritten ?? null,
      booked: c.s.booked ?? null,
      messages: c.s.messages,
      events: c.s.events,
      outcomeDetail: c.s.outcomeDetail ?? null,
      paymentLink: c.s.paymentLink ?? null,
      voiceCalls,
    };
  }

  /** Inserts realistic Indian NDR conversations, opt-outs and voice calls (idempotent by AWB). */
  async seedDemo(): Promise<{ conversations: number; voiceCalls: number; optOuts: number }> {
    const data = buildSeedData(this.now());
    let addedConvs = 0;
    let addedVoice = 0;
    for (const state of data.conversations) {
      if (this.byAwb.has(state.awb)) continue;
      this.byAwb.set(state.awb, state.id);
      this.convs.set(state.id, this.makeConv(state, "demo-key"));
      await this.storage.saveConversation(state).catch(() => {});
      addedConvs++;
    }
    for (const h of data.optOuts) {
      this.optedOut.add(h);
      await this.storage.addOptOut(h).catch(() => {});
    }
    for (const vc of data.voiceCalls) {
      if (this.voiceCalls.has(vc.id)) continue;
      this.voiceCalls.set(vc.id, vc);
      await this.storage.saveVoiceCall(vc).catch(() => {});
      addedVoice++;
    }
    this.log("demo_seeded", { conversations: addedConvs, voiceCalls: addedVoice, optOuts: data.optOuts.length });
    return { conversations: addedConvs, voiceCalls: addedVoice, optOuts: data.optOuts.length };
  }

  /** The shipment as the TMS sees it, plus our own events for it. */
  async timeline(awb: string, apiKey: string) {
    const convId = this.byAwb.get(awb);
    if (awb.startsWith("DLVDEMO") && convId) {
      const s = this.get(convId).s;
      const tms: { at: string; event: string; detail: string }[] = [
        { at: s.startedAt, event: "DELIVERY_FAILED", detail: s.reason },
      ];
      if (s.outcome === "reattempt" && s.booked) {
        tms.push({ at: s.resolvedAt ?? s.lastBotAt, event: "REATTEMPT_SCHEDULED", detail: `${s.booked.date} ${s.booked.slot}` });
      } else if (s.outcome === "address_update" && s.addrWritten) {
        tms.push({ at: s.resolvedAt ?? s.lastBotAt, event: "ADDRESS_UPDATED", detail: s.addrWritten.pincode ?? "" });
      } else if (s.outcome === "prepaid") {
        tms.push({ at: s.resolvedAt ?? s.lastBotAt, event: "PAYMENT_LINK_SENT", detail: "PREPAID_PENDING" });
      } else if (s.outcome === "rto") {
        tms.push({ at: s.resolvedAt ?? s.lastBotAt, event: "RTO_CONFIRMED", detail: "customer refused" });
      } else if (s.optedOut) {
        tms.push({ at: s.resolvedAt ?? s.lastBotAt, event: "CUSTOMER_OPTED_OUT", detail: "STOP" });
      }
      return { awb, source: "demo", tms, agent: s.events };
    }
    const tmsShipment: Shipment = await this.tmsFor(apiKey).getShipment(awb);
    return { awb, tms: tmsShipment.timeline, agent: convId ? this.get(convId).s.events : [] };
  }

  /** Public view for the customer WhatsApp-style web chat (no internal escalation reasons or full PII). */
  chatView(id: string) {
    const c = this.get(id);
    const s = c.s;
    return {
      id: s.id,
      awb: s.awb,
      brand: s.brand,
      city: s.city,
      reason: s.reason,
      lang: s.lang,
      stage: s.stage,
      outcome: s.outcome ?? null,
      optedOut: s.optedOut,
      opsActive: s.escalation === "ops_takeover",
      escalated: s.escalated,
      booked: s.booked ?? null,
      paymentLink: s.paymentLink ?? null,
      messages: s.messages,
    };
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
    const voiceCallCount = this.voiceCalls.size;
    const cost = estimateCost({
      conversations: all.length,
      rescued: rescued.length,
      voiceCalls: voiceCallCount,
      llmInputTokens: this.llmInputTokens,
      llmOutputTokens: this.llmOutputTokens,
    });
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
      voiceCalls: voiceCallCount,
      llmEnabled: Boolean(this.o.llm),
      llmInputTokens: this.llmInputTokens,
      llmOutputTokens: this.llmOutputTokens,
      cost,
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
