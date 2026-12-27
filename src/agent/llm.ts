import { maskText } from "../safety/mask.ts";
import type { Slot } from "../tms/types.ts";
import type { Lang } from "./text.ts";

export interface LlmIntent {
  intent: "reattempt" | "address" | "prepaid" | "rto" | "stop" | "abuse" | "discount" | "off_topic" | "wait" | "yes" | "no" | "unknown";
  dayOffset?: number;
  slot?: Slot;
  language?: Lang;
  reply?: string;
  inputTokens: number;
  outputTokens: number;
}

export interface LlmParserConfig {
  provider: "openai" | "gemini";
  apiKey: string;
  model?: string;
}

const UNSAFE_REPLY = /discount|refund|cashback|coupon|promo|free\s*delivery|waive|money\s*back|off\b|छूट|रिफंड|पैसे वापस|தள்ளுபடி|பணம் திரும்ப|\d+\s?%|https?:\/\//i;

/** Hard guardrail: never allow an LLM-generated reply to promise discounts/refunds/freebies or invent links. */
export function isSafeLlmReply(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 360) return false;
  return !UNSAFE_REPLY.test(clean);
}

/**
 * Masks PII (phones, pincodes, email, probable street numbers) before sending customer text
 * to any third-party LLM provider.
 */
export function maskForLlm(text: string): string {
  return maskText(text)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\b(?:flat|house|h\.?\s*no|plot|apt|apartment|sector|block)\s*[-#:]?\s*[\w/]+/gi, "[addr]");
}

const SYSTEM_PROMPT = `You are a warm, empathetic Dellivery NDR support assistant chatting with a customer in India whose COD order failed.
Customer text is PII-masked. Languages: en, hinglish, hi, ta.
Return ONLY strict JSON:
{"intent":"reattempt|address|prepaid|rto|stop|abuse|discount|off_topic|wait|yes|no|unknown","dayOffset":0-3|null,"slot":"morning|afternoon|evening"|null,"language":"en|hinglish|hi|ta"|null,"reply":"short natural 1-2 sentence reply in customer's language and tone"}
Rules:
- NEVER promise discounts, refunds, cashback, coupons, free delivery, or percentages.
- NEVER claim a booking, address update, or cancellation is already completed (the system does that only after confirmation).
- If customer asks to wait/hold on/check or expresses frustration about being ignored -> intent="wait", reply warmly and patiently.
- If customer opts out of messages/calls -> intent="stop".
- If rude/abusive/threatening -> intent="abuse".
- If never ordered / cancel / return -> intent="rto".
- If wants to pay online / UPI / link -> intent="prepaid".
- If rejecting the proposed slot/address (even stretched like "noooo") -> intent="no".
- If confirming -> intent="yes".
- Keep "reply" genuinely conversational, matching the brand tone (friendly, formal, or concise).`;

export async function parseWithLlm(
  text: string,
  stage: string,
  cfg: LlmParserConfig,
  fetchFn: typeof fetch = globalThis.fetch,
  tone = "friendly",
): Promise<LlmIntent | null> {
  const masked = maskForLlm(text);
  try {
    if (cfg.provider === "openai") {
      const model = cfg.model ?? "gpt-6-luna";
      const res = await fetchFn("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          ...(model.startsWith("gpt-6") && { reasoning_effort: "none" }),
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: `stage=${stage}\ntone=${tone}\nmessage=${masked}` },
          ],
        }),
        signal: AbortSignal.timeout(6_000),
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      const raw = data?.choices?.[0]?.message?.content;
      return toIntent(raw, data?.usage?.prompt_tokens ?? 0, data?.usage?.completion_tokens ?? 0);
    }

    const model = cfg.model ?? "gemini-2.0-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: `stage=${stage}\ntone=${tone}\nmessage=${masked}` }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return toIntent(raw, data?.usageMetadata?.promptTokenCount ?? 0, data?.usageMetadata?.candidatesTokenCount ?? 0);
  } catch {
    return null;
  }
}

function toIntent(raw: unknown, inputTokens: number, outputTokens: number): LlmIntent | null {
  if (typeof raw !== "string") return null;
  try {
    const p = JSON.parse(raw);
    const validIntents = new Set(["reattempt", "address", "prepaid", "rto", "stop", "abuse", "discount", "off_topic", "wait", "yes", "no", "unknown"]);
    const intent = validIntents.has(p.intent) ? p.intent : "unknown";
    const dayOffset = typeof p.dayOffset === "number" && p.dayOffset >= 0 && p.dayOffset <= 3 ? Math.round(p.dayOffset) : undefined;
    const slot = p.slot === "morning" || p.slot === "afternoon" || p.slot === "evening" ? p.slot : undefined;
    const language = p.language === "en" || p.language === "hinglish" || p.language === "hi" || p.language === "ta" ? p.language : undefined;
    const reply = typeof p.reply === "string" && isSafeLlmReply(p.reply) ? p.reply.trim() : undefined;
    return { intent, dayOffset, slot, language, reply, inputTokens, outputTokens };
  } catch {
    return null;
  }
}
