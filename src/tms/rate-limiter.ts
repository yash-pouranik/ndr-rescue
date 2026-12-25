import { createHash } from "node:crypto";

export type Priority = "interactive" | "background";
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}
export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export interface LimiterOptions {
  limit?: number;
  windowMs?: number;
  /** Slots per window that background work (polling) may not use, kept for live chats. */
  reserved?: number;
  clock?: Clock;
}

/**
 * Sliding-window limiter with two priorities. Live chats go before polling, and
 * polling can never use the whole budget.
 */
export class RateLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly reserved: number;
  private readonly clock: Clock;
  private sent: number[] = [];
  private pausedUntil = 0;
  private queues: Record<Priority, (() => void)[]> = { interactive: [], background: [] };
  private pumping = false;

  constructor(o: LimiterOptions = {}) {
    this.limit = o.limit ?? 28; // the TMS allows 30; leave room for clock skew
    this.windowMs = o.windowMs ?? 60_000;
    this.reserved = o.reserved ?? 10;
    this.clock = o.clock ?? systemClock;
    if (this.reserved >= this.limit) throw new Error("reserved must be below limit");
  }

  acquire(priority: Priority = "interactive"): Promise<void> {
    return new Promise((resolve) => {
      this.queues[priority].push(resolve);
      void this.pump();
    });
  }

  /** Stop everything on this key, e.g. after a 429 with Retry-After. */
  pause(ms: number): void {
    this.pausedUntil = Math.max(this.pausedUntil, this.clock.now() + ms);
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queues.interactive.length || this.queues.background.length) {
        const now = this.clock.now();
        this.sent = this.sent.filter((t) => now - t < this.windowMs);
        const priority: Priority = this.queues.interactive.length ? "interactive" : "background";
        const cap = priority === "interactive" ? this.limit : this.limit - this.reserved;
        const wait =
          now < this.pausedUntil
            ? this.pausedUntil - now
            : this.sent.length >= cap
              ? this.sent[this.sent.length - cap]! + this.windowMs - now
              : 0;
        if (wait > 0) {
          // Wake often enough that a live chat arriving now is not stuck behind polling.
          await this.clock.sleep(Math.min(wait, 250));
          continue;
        }
        this.sent.push(now);
        this.queues[priority].shift()!();
      }
    } finally {
      this.pumping = false;
    }
  }
}

const shared = new Map<string, RateLimiter>();

/** The TMS limits per key, so every client on the same key in this process shares one limiter. */
export function limiterFor(apiKey: string): RateLimiter {
  const id = tenantId(apiKey);
  let l = shared.get(id);
  if (!l) shared.set(id, (l = new RateLimiter()));
  return l;
}

/** A stable id for a key that is safe to store and log. */
export function tenantId(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex").slice(0, 16);
}
