import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  TmsConflictError,
  TmsNotAppliedError,
  TmsRejectedError,
  TmsUnavailableError,
} from "./errors.ts";
import {
  limiterFor,
  systemClock,
  tenantId,
  type Clock,
  type Priority,
  type RateLimiter,
} from "./rate-limiter.ts";
import type { NdrEvent, PincodeInfo, Shipment, ShipmentState, TmsWrite } from "./types.ts";
import type { WriteLedger, WriteRecord } from "./write-ledger.ts";

/** Carries no bodies, so it is safe to log as is. */
export interface TmsLogEvent {
  method: string;
  path: string;
  attempt: number;
  outcome: number | "timeout" | "network";
  ms: number;
}

export interface TmsClientOptions {
  baseUrl: string;
  apiKey: string;
  ledger: WriteLedger;
  limiter?: RateLimiter;
  fetch?: typeof fetch;
  clock?: Clock;
  maxAttempts?: number;
  timeoutMs?: number;
  log?: (e: TmsLogEvent) => void;
}

export interface WriteOptions {
  /**
   * Identifies one confirmed customer decision, e.g. `${conversationId}:${confirmationNo}`.
   * Reuse it when repeating the same decision; use a new one when the customer changes their mind.
   */
  intentId: string;
  /** Allow moving an already booked re-attempt. Only for a customer who asked to change it. */
  replace?: boolean;
}

export type WriteResult = {
  state: ShipmentState;
  /** False when the shipment already had this change and nothing was sent. */
  sent: boolean;
};

// Writes run one at a time per shipment, across every client in this process.
const locks = new Map<string, Promise<unknown>>();

export class TmsClient {
  private readonly o: Required<Omit<TmsClientOptions, "log">> & Pick<TmsClientOptions, "log">;
  private readonly tenant: string;
  private readonly pincodes = new Map<string, PincodeInfo>();

  constructor(o: TmsClientOptions) {
    // Defaults go after the spread: `...o` with an undefined field would otherwise erase them.
    this.o = {
      ...o,
      fetch: o.fetch ?? globalThis.fetch,
      clock: o.clock ?? systemClock,
      maxAttempts: o.maxAttempts ?? 6,
      timeoutMs: o.timeoutMs ?? 8_000,
      limiter: o.limiter ?? limiterFor(o.apiKey),
    } as typeof this.o;
    this.tenant = tenantId(o.apiKey);
  }

  // ---- reads ----

  /**
   * Every NDR with this status, page by page. If NDRs close while we page, later rows shift
   * and one can be missed; the next poll picks it up. Repeats are dropped here.
   */
  async *listNdrs(status: "open" | "closed" = "open", perPage = 50): AsyncGenerator<NdrEvent> {
    const seen = new Set<string>();
    let page: number | null = 1;
    while (page !== null) {
      const res: { data: NdrEvent[]; next_page: number | null } = await this.request(
        "GET",
        `/v1/ndr?status=${status}&page=${page}&per_page=${perPage}`,
        { priority: "background" },
      );
      for (const ndr of res.data) {
        if (seen.has(ndr.ndr_id)) continue;
        seen.add(ndr.ndr_id);
        yield ndr;
      }
      page = res.next_page;
    }
  }

  /** The latest NDR for a shipment, or null. */
  async getNdr(awb: string): Promise<NdrEvent | null> {
    const res = await this.request<{ data: NdrEvent[] }>("GET", `/v1/ndr?awb=${encodeURIComponent(awb)}`);
    return res.data.reduce<NdrEvent | null>(
      (best, n) => (!best || Date.parse(n.attempted_at) > Date.parse(best.attempted_at) ? n : best),
      null,
    );
  }

  getShipment(awb: string): Promise<Shipment> {
    return this.request("GET", `/v1/shipments/${encodeURIComponent(awb)}`);
  }

  async checkPincode(pincode: string): Promise<PincodeInfo> {
    if (!/^[1-9]\d{5}$/.test(pincode)) return { pincode, valid: false, serviceable: false };
    const cached = this.pincodes.get(pincode);
    if (cached) return cached;
    const info = await this.request<PincodeInfo>("GET", `/v1/pincodes/${pincode}`);
    this.pincodes.set(pincode, info);
    return info;
  }

  // ---- writes ----

  /**
   * Apply one confirmed decision to a shipment, at most once.
   *
   * The key is stored before anything is sent and reused on every retry, so a lost response
   * cannot double-book. Throws TmsUnavailableError if the outcome is unknown: the record stays
   * pending, and calling again with the same intentId (or resumePending) finishes it safely.
   */
  write(awb: string, write: TmsWrite, opts: WriteOptions): Promise<WriteResult> {
    return this.locked(awb, async () => {
      const record = await this.o.ledger.begin({
        tenant: this.tenant,
        key: randomUUID(),
        awb,
        intentId: opts.intentId,
        write,
        replace: opts.replace ?? false,
        status: "pending",
        errorCode: null,
      });
      if (!isDeepStrictEqual(record.write, JSON.parse(JSON.stringify(write)))) {
        throw new TmsConflictError(
          "INTENT_REUSED",
          `Intent ${opts.intentId} was already used for a different ${write.action} on ${awb}`,
        );
      }
      if (record.status === "applied") return { state: await this.getShipment(awb), sent: false };
      if (record.status === "rejected") throw rejection(record);
      return this.perform(record);
    });
  }

  /** Finish writes left unknown by a crash or a long outage. Call on boot and on a timer. */
  async resumePending(): Promise<{ awb: string; intentId: string; ok: boolean }[]> {
    const out: { awb: string; intentId: string; ok: boolean }[] = [];
    for (const { awb, write, intentId } of await this.o.ledger.pending(this.tenant)) {
      const ok = await this.write(awb, write, { intentId }).then(
        () => true,
        () => false,
      );
      out.push({ awb, intentId, ok });
    }
    return out;
  }

  private async perform(record: WriteRecord): Promise<WriteResult> {
    const { awb, write, key, replace } = record;

    // The TMS accepts a second booking, and a booking after an RTO. We must refuse them here.
    if (write.action === "reattempt" || write.action === "rto") {
      const now = await this.getShipment(awb);
      if (isApplied(now, write)) {
        await this.o.ledger.finish(key, "applied");
        return { state: now, sent: false };
      }
      const conflict =
        now.status === "RTO_CONFIRMED"
          ? new TmsConflictError("ALREADY_RTO", `${awb} is already marked for return`)
          : now.next_attempt && write.action === "reattempt" && !replace
            ? new TmsConflictError("ALREADY_SCHEDULED", `${awb} already has a re-attempt booked`)
            : null;
      if (conflict) {
        await this.o.ledger.finish(key, "rejected", conflict.code);
        throw conflict;
      }
    }

    let state: ShipmentState;
    try {
      state = await this.request<ShipmentState>(
        "POST",
        `/v1/shipments/${encodeURIComponent(awb)}/${write.action}`,
        { body: write.body, idempotencyKey: key },
      );
    } catch (e) {
      if (e instanceof TmsRejectedError) await this.o.ledger.finish(key, "rejected", e.code);
      if (!(e instanceof TmsUnavailableError)) throw e;
      // It may have been applied with every response lost. Look before giving up.
      const now = await this.getShipment(awb).catch(() => null);
      if (!now || !isApplied(now, write)) throw e;
      state = now;
    }

    // A 200 is not proof: a reused key returns 200 and changes nothing.
    if (state.awb !== awb || !isApplied(state, write)) {
      state = await this.getShipment(awb);
      if (!isApplied(state, write)) {
        await this.o.ledger.finish(key, "rejected", "NOT_APPLIED");
        throw new TmsNotAppliedError(`TMS accepted ${write.action} on ${awb} but did not apply it`);
      }
    }
    await this.o.ledger.finish(key, "applied");
    return { state, sent: true };
  }

  private locked<T>(awb: string, fn: () => Promise<T>): Promise<T> {
    const id = `${this.tenant}:${awb}`;
    const run = (locks.get(id) ?? Promise.resolve()).then(fn, fn);
    const settled = run.catch(() => {});
    locks.set(id, settled);
    void settled.then(() => {
      if (locks.get(id) === settled) locks.delete(id);
    });
    return run;
  }

  // ---- transport ----

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    opts: { body?: unknown; idempotencyKey?: string; priority?: Priority } = {},
  ): Promise<T> {
    const { clock, limiter, maxAttempts } = this.o;
    let last = "";
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await limiter.acquire(opts.priority);
      const started = clock.now();
      const log = (outcome: TmsLogEvent["outcome"]) =>
        this.o.log?.({ method, path, attempt, outcome, ms: clock.now() - started });

      let status: number;
      let text: string;
      let retryAfter: string | null;
      try {
        const res = await this.o.fetch(this.o.baseUrl.replace(/\/$/, "") + path, {
          method,
          headers: {
            authorization: `Bearer ${this.o.apiKey}`,
            ...(opts.body !== undefined && { "content-type": "application/json" }),
            ...(opts.idempotencyKey && { "idempotency-key": opts.idempotencyKey }),
          },
          body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
          signal: AbortSignal.timeout(this.o.timeoutMs),
        });
        status = res.status;
        retryAfter = res.headers.get("retry-after");
        text = await res.text();
      } catch (e) {
        last = (e as Error).name === "TimeoutError" ? "timeout" : "network";
        log(last as "timeout" | "network");
        if (attempt < maxAttempts) await clock.sleep(backoff(attempt));
        continue;
      }
      log(status);

      if (status === 429) {
        last = "429";
        limiter.pause(retryAfterMs(retryAfter, clock.now()));
        continue; // acquire() waits out the pause
      }
      const json = parseJson(text);
      if (status >= 500 || (status < 400 && json === undefined)) {
        last = String(status);
        if (attempt < maxAttempts) await clock.sleep(backoff(attempt));
        continue;
      }
      if (status >= 400) {
        throw new TmsRejectedError(status, (json as any)?.error?.code ?? "UNKNOWN");
      }
      return json as T;
    }
    throw new TmsUnavailableError(`${method} ${path} failed after ${maxAttempts} attempts (last: ${last})`);
  }
}

function isApplied(s: ShipmentState, w: TmsWrite): boolean {
  switch (w.action) {
    case "reattempt":
      return (
        s.status === "REATTEMPT_SCHEDULED" &&
        s.next_attempt?.date === w.body.date &&
        s.next_attempt.slot === w.body.slot
      );
    case "address":
      return (["line1", "landmark", "city", "pincode"] as const).every(
        (k) => s.address[k]?.trim() === w.body[k].trim(),
      );
    case "payment-mode":
      return s.payment_mode.toUpperCase().startsWith("PREPAID");
    case "rto":
      return s.status === "RTO_CONFIRMED";
    case "opt-out":
      return s.opted_out;
  }
}

function rejection(r: WriteRecord): Error {
  const code = r.errorCode ?? "UNKNOWN";
  return code === "ALREADY_SCHEDULED" || code === "ALREADY_RTO"
    ? new TmsConflictError(code, `${r.awb}: ${code}`)
    : new TmsRejectedError(422, code);
}

function backoff(attempt: number): number {
  const cap = Math.min(300 * 2 ** (attempt - 1), 5_000);
  return cap / 2 + Math.random() * (cap / 2);
}

function retryAfterMs(header: string | null, now: number): number {
  if (!header) return 5_000;
  const secs = Number(header);
  const ms = Number.isFinite(secs) ? secs * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 500), 60_000) : 5_000;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
