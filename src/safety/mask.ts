import { createHash } from "node:crypto";

/** Fields that never go into logs, whatever their value. */
const SENSITIVE = /phone|mobile|name|address|line1|landmark|pincode|text|body|key|token|secret|message|customer|password/i;

/** Stable, non-reversible id for a phone number. Used for opt-out lists. */
export function hashPhone(phone: string): string {
  return createHash("sha256").update(phone.replace(/\D/g, "").slice(-10)).digest("hex").slice(0, 24);
}

export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return "•".repeat(Math.max(0, d.length - 4)) + d.slice(-4);
}

/** For any free text that must be shown or stored: masks phone numbers and pincodes. */
export function maskText(text: string): string {
  return text.replace(/(?<!\d)\d{10}(?!\d)/g, (m) => maskPhone(m)).replace(/(?<!\d)\d{5,6}(?!\d)/g, "[pin]");
}

export function redact(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [k, SENSITIVE.test(k) ? "[redacted]" : v]),
  );
}
