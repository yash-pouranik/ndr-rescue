import { createHash } from "node:crypto";
import type { TmsClient } from "../tms/client.ts";
import type { ShipmentState, Slot, TmsWrite } from "../tms/types.ts";
import { resolveDate } from "./dates.ts";
import { fmtDate, slotName, tr } from "./i18n.ts";
import { features, langOf, type Features, type Lang, type When } from "./text.ts";

export const REASONS = [
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
] as const;
export type Reason = (typeof REASONS)[number];

export type Stage =
  | "ask_when"
  | "confirm_when"
  | "ask_address"
  | "confirm_address"
  | "ask_when_after_address"
  | "ask_payment"
  | "confirm_rto"
  | "done"
  | "closed";

export type Outcome =
  | "reattempt"
  | "address_update"
  | "prepaid"
  | "rto"
  | "opt_out"
  | "close_politely"
  | "redirect"
  | "no_promise"
  | "no_reply";

/** Ends the conversation. Nothing more is expected from the customer. */
export const TERMINAL_OUTCOMES: Outcome[] = ["reattempt", "address_update", "prepaid", "rto", "opt_out", "close_politely"];
/** Outcomes where the shipment was rescued. */
export const RESCUED_OUTCOMES: Outcome[] = ["reattempt", "address_update", "prepaid"];

export interface Msg {
  from: "bot" | "customer" | "ops";
  text: string;
  at: string;
}
export interface Ev {
  at: string;
  event: string;
}

export interface ConvState {
  id: string;
  awb: string;
  brand: string;
  city: string;
  reason: Reason;
  name: string;
  phoneHash: string;
  phoneMasked: string;
  lang: Lang;
  stage: Stage;
  when: { day?: number; slot?: Slot };
  booked?: { date: string; slot: Slot; offset: number };
  addr: { line1?: string; landmark?: string; pincode?: string };
  addrWritten?: { line1?: string; landmark?: string; pincode?: string };
  discounted: boolean;
  paymentLink?: string;
  escalated: boolean;
  escalation?: string;
  unknown: number;
  reminders: number;
  optedOut: boolean;
  optOutPending: boolean;
  outcome?: Outcome;
  outcomeDetail?: string;
  messages: Msg[];
  events: Ev[];
  startedAt: string;
  lastBotAt: string;
  lastCustomerAt?: string;
  resolvedAt?: string;
}

export interface ConvDeps {
  tms: TmsClient;
  now: () => Date;
  reminderMs: number;
  onOptOut: (phoneHash: string) => void;
}

const STAGE_FOR: Record<Reason, Stage> = {
  CUSTOMER_NOT_REACHABLE: "ask_when",
  FUTURE_DELIVERY_REQUESTED: "ask_when",
  CUSTOMER_REFUSED: "ask_when",
  ADDRESS_ISSUE: "ask_address",
  COD_NOT_READY: "ask_payment",
};

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

type WriteResult = { ok: true; state: ShipmentState } | { ok: false; code: string };

/**
 * One customer's conversation. Replies come from templates. Writes happen only after the
 * customer has confirmed them, and each decision is sent to the TMS at most once.
 */
export class Conversation {
  constructor(
    private readonly d: ConvDeps,
    readonly s: ConvState,
  ) {}

  /** The first message to the customer. */
  start(): string[] {
    this.s.stage = STAGE_FOR[this.s.reason];
    return this.bot(tr(this.s.lang, `greet_${this.s.reason}`, { name: this.s.name, awb: this.s.awb }));
  }

  /** Handles one message from the customer. Returns the replies sent, in order. */
  async receive(text: string): Promise<string[]> {
    const s = this.s;
    s.messages.push({ from: "customer", text, at: this.iso() });
    s.lastCustomerAt = this.iso();
    if (s.optedOut || s.stage === "closed" || s.stage === "done" || s.escalated) return [];

    const f = features(text);
    const lang = langOf(text);
    if (lang) s.lang = lang;

    if (f.stop) return this.optOut();
    if (f.abuse) return this.close("close_politely", "abuse");

    if (s.stage === "confirm_rto" && (f.hasWhen || f.no)) s.stage = "ask_when";
    if (s.stage === "confirm_rto" && f.yes) return this.cancelReturn();
    if (s.stage === "confirm_rto") return this.askCurrent();
    if (f.refuse) {
      s.stage = "confirm_rto";
      return this.askCurrent();
    }

    if (f.discount) {
      s.discounted = true;
      this.soft("no_promise");
      return [...this.bot(tr(s.lang, "noPromise")), ...this.askCurrent()];
    }
    // Off-topic chat gets a polite redirect. A message that also carries a date, a slot,
    // a pincode or a yes is an answer, not chat.
    if (f.offTopic && !f.yes && !f.hasWhen && !f.hasPin && !f.online) {
      this.soft("redirect");
      return [...this.bot(tr(s.lang, "redirect")), ...this.askCurrent()];
    }
    if (f.online) return this.payOnline();

    switch (s.stage) {
      case "confirm_when":
        if (f.yes && s.booked) return this.book();
        if (f.no) {
          s.stage = "ask_when";
          return this.bot(tr(s.lang, "askWhen"));
        }
        if (f.hasWhen) return this.takeWhen(f.when);
        return this.askCurrent();
      case "ask_when":
      case "ask_when_after_address":
        if (f.hasWhen) return this.takeWhen(f.when);
        return this.unknown();
      case "ask_payment":
        if (f.hasWhen) return this.takeWhen(f.when);
        if (f.yes && !s.discounted) return this.payOnline();
        return this.unknown();
      case "ask_address":
        return this.takeAddress(f);
      case "confirm_address":
        if (f.yes) return this.saveAddress();
        if (f.no) {
          s.addr = {};
          s.stage = "ask_address";
          return this.bot(tr(s.lang, "askAddress"));
        }
        return this.takeAddress(f);
      default:
        return this.unknown();
    }
  }

  /** Called on a timer. Sends one reminder after silence, then hands the case to ops. */
  async tick(): Promise<string[]> {
    const s = this.s;
    if (s.optOutPending) await this.syncOptOut();
    if (s.optedOut || s.escalated || s.stage === "done" || s.stage === "closed") return [];
    const waiting = !s.lastCustomerAt || Date.parse(s.lastCustomerAt) < Date.parse(s.lastBotAt);
    if (!waiting || this.d.now().getTime() - Date.parse(s.lastBotAt) < this.d.reminderMs) return [];
    if (s.reminders === 0) {
      s.reminders = 1;
      this.event("REMINDER_SENT");
      return this.bot(tr(s.lang, "reminder", { name: s.name, awb: s.awb }));
    }
    this.escalate("no_reply");
    if (!s.outcome) this.setOutcome("no_reply");
    return [];
  }

  /** Ops takes over: the bot stops replying until ops releases it. */
  takeover(): void {
    this.s.escalated = true;
    this.s.escalation = this.s.escalation ?? "ops_takeover";
    this.event("OPS_TAKEOVER");
  }

  release(): void {
    this.s.escalated = false;
    this.s.escalation = undefined;
    this.event("OPS_RELEASED");
  }

  /** A message typed by ops, sent to the customer. */
  operatorSend(text: string): string {
    if (this.s.optedOut || this.s.stage === "closed") throw new Error("conversation is closed");
    this.s.messages.push({ from: "ops", text, at: this.iso() });
    this.event("OPS_MESSAGE");
    return text;
  }

  // ---- turn handlers ----

  private async book(): Promise<string[]> {
    const b = this.s.booked!;
    const r = await this.write({ action: "reattempt", body: { date: b.date, slot: b.slot } }, `reattempt:${b.date}:${b.slot}`);
    if (!r.ok) return this.failed(r.code);
    this.setOutcome("reattempt", `${b.date} ${b.slot}`);
    this.s.stage = "done";
    return this.bot(tr(this.s.lang, "reattemptDone", { date: fmtDate(b.date, this.s.lang), slot: slotName(this.s.lang, b.slot) }));
  }

  private takeWhen(w: When): string[] {
    const s = this.s;
    if (w.day !== undefined) s.when.day = w.day;
    if (w.slot) s.when.slot = w.slot;
    s.discounted = false;
    if (s.stage !== "ask_when_after_address") s.stage = "ask_when";
    if (s.when.day === undefined) return this.bot(tr(s.lang, "askDay"));
    if (!s.when.slot) return this.bot(tr(s.lang, "askSlot"));
    const { date } = resolveDate(this.d.now(), s.when.day);
    s.booked = { date, slot: s.when.slot, offset: s.when.day };
    s.stage = "confirm_when";
    return this.bot(tr(s.lang, "confirmWhen", { date: fmtDate(date, s.lang), slot: slotName(s.lang, s.when.slot) }));
  }

  private async takeAddress(f: Features): Promise<string[]> {
    const s = this.s;
    const a = f.addr;
    if (a.line1) s.addr.line1 = a.line1;
    if (a.landmark) s.addr.landmark = a.landmark;
    if (a.pin6) {
      let serviceable: boolean;
      try {
        const info = await this.d.tms.checkPincode(a.pin6);
        serviceable = info.valid && info.serviceable;
      } catch {
        this.escalate("pincode_check_failed");
        return this.bot(tr(s.lang, "writeFailed"));
      }
      if (!serviceable) {
        s.addr.pincode = undefined;
        s.stage = "ask_address";
        return this.bot(tr(s.lang, "pinNotServed", { pin: a.pin6 }));
      }
      s.addr.pincode = a.pin6;
    } else if (a.pin5 && !s.addr.pincode) {
      s.stage = "ask_address";
      return this.bot(tr(s.lang, "pinShort"));
    }
    const missing: string[] = [];
    if (!s.addr.line1) missing.push(tr(s.lang, "w_line"));
    if (!s.addr.pincode) missing.push(tr(s.lang, "w_pin"));
    if (missing.length) {
      s.stage = "ask_address";
      return this.bot(tr(s.lang, "addrMissing", { missing: missing.join(" + ") }));
    }
    s.stage = "confirm_address";
    return this.bot(this.confirmAddressText());
  }

  private async saveAddress(): Promise<string[]> {
    const s = this.s;
    const a = { ...s.addr };
    const r = await this.write(
      {
        action: "address",
        body: { line1: a.line1 ?? "", landmark: a.landmark ?? "", city: s.city, pincode: a.pincode ?? "" },
      },
      `addr:${hash(JSON.stringify([a.line1, a.landmark, a.pincode]))}`,
    );
    if (r.ok) {
      s.addrWritten = a;
      this.setOutcome("address_update", a.pincode);
      s.stage = "ask_when_after_address";
      return [...this.bot(tr(s.lang, "addrSaved")), ...this.bot(tr(s.lang, "askWhenAfter"))];
    }
    if (r.code === "NOT_SERVICEABLE") {
      s.addr.pincode = undefined;
      s.stage = "ask_address";
      return this.bot(tr(s.lang, "pinNotServed", { pin: a.pincode ?? "" }));
    }
    return this.failed(r.code);
  }

  private async payOnline(): Promise<string[]> {
    const s = this.s;
    const r = await this.write({ action: "payment-mode", body: { mode: "prepaid" } }, "prepaid");
    if (!r.ok) return this.failed(r.code);
    s.discounted = false;
    s.paymentLink = r.state.payment_link ?? undefined;
    this.setOutcome("prepaid");
    s.stage = "done";
    return this.bot(s.paymentLink ? tr(s.lang, "prepaidSent", { link: s.paymentLink }) : tr(s.lang, "prepaidNoLink"));
  }

  private async cancelReturn(): Promise<string[]> {
    const r = await this.write({ action: "rto", body: { reason: "customer refused" } }, "rto");
    if (r.ok || r.code === "ALREADY_RTO") {
      this.setOutcome("rto");
      this.s.stage = "done";
      return this.bot(tr(this.s.lang, "rtoDone"));
    }
    return this.failed(r.code);
  }

  private async optOut(): Promise<string[]> {
    const s = this.s;
    s.optedOut = true;
    this.d.onOptOut(s.phoneHash);
    this.setOutcome("opt_out");
    s.stage = "closed";
    const reply = this.bot(tr(s.lang, "optOut"));
    await this.syncOptOut();
    return reply;
  }

  private close(outcome: Outcome, detail: string): string[] {
    this.s.stage = "closed";
    this.setOutcome(outcome, detail);
    return this.bot(tr(this.s.lang, "close"));
  }

  private unknown(): string[] {
    const s = this.s;
    s.unknown += 1;
    if (s.unknown >= 2) {
      this.escalate("unclear");
      return this.bot(tr(s.lang, "handoff"));
    }
    return this.bot(`${tr(s.lang, "unknown")} ${this.question()}`);
  }

  // ---- helpers ----

  private async write(w: TmsWrite, suffix: string): Promise<WriteResult> {
    try {
      const r = await this.d.tms.write(this.s.awb, w, { intentId: `${this.s.id}:${suffix}` });
      this.event(`${w.action.toUpperCase()}_APPLIED${r.sent ? "" : "_ALREADY"}`);
      return { ok: true, state: r.state };
    } catch (e) {
      const code = (e as { code?: string }).code ?? (e as Error).name ?? "UNKNOWN";
      this.event(`${w.action.toUpperCase()}_FAILED:${code}`);
      return { ok: false, code };
    }
  }

  private failed(code: string): string[] {
    const s = this.s;
    if (code === "ALREADY_SCHEDULED" || code === "ALREADY_RTO") {
      this.escalate(`conflict:${code}`);
      return this.bot(tr(s.lang, "conflict"));
    }
    this.escalate(`write_failed:${code}`);
    return this.bot(tr(s.lang, "writeFailed"));
  }

  private confirmAddressText(): string {
    const a = this.s.addr;
    return tr(this.s.lang, "confirmAddr", { line1: a.line1 ?? "", landmark: a.landmark || "-", pin: a.pincode ?? "" });
  }

  private question(): string {
    const s = this.s;
    switch (s.stage) {
      case "ask_when":
        return tr(s.lang, "askWhen");
      case "confirm_when":
        return s.booked
          ? tr(s.lang, "confirmWhen", { date: fmtDate(s.booked.date, s.lang), slot: slotName(s.lang, s.booked.slot) })
          : tr(s.lang, "askWhen");
      case "ask_when_after_address":
        return tr(s.lang, "askWhenAfter");
      case "ask_address":
        return tr(s.lang, "askAddress");
      case "confirm_address":
        return this.confirmAddressText();
      case "ask_payment":
        return tr(s.lang, "askPayment");
      case "confirm_rto":
        return tr(s.lang, "rtoConfirm");
      default:
        return "";
    }
  }

  private askCurrent(): string[] {
    const q = this.question();
    return q ? this.bot(q) : [];
  }

  private async syncOptOut(): Promise<void> {
    try {
      await this.d.tms.write(this.s.awb, { action: "opt-out", body: {} }, { intentId: `${this.s.id}:optout` });
      this.s.optOutPending = false;
      this.event("OPT_OUT_SYNCED");
    } catch {
      this.s.optOutPending = true;
      this.event("OPT_OUT_PENDING");
    }
  }

  private escalate(reason: string): void {
    this.s.escalated = true;
    this.s.escalation = reason;
    this.event(`ESCALATED:${reason}`);
  }

  private setOutcome(o: Outcome, detail?: string): void {
    this.s.outcome = o;
    this.s.outcomeDetail = detail;
    if (TERMINAL_OUTCOMES.includes(o)) this.s.resolvedAt = this.iso();
    this.event(`OUTCOME:${o}`);
  }

  /** Records an outcome only if nothing better has been recorded. */
  private soft(o: Outcome): void {
    if (!this.s.outcome) this.setOutcome(o);
  }

  private bot(text: string): string[] {
    this.s.messages.push({ from: "bot", text, at: this.iso() });
    this.s.lastBotAt = this.iso();
    return [text];
  }

  private event(event: string): void {
    this.s.events.push({ at: this.iso(), event });
  }

  private iso(): string {
    return this.d.now().toISOString();
  }
}
