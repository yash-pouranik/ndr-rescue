import { maskText } from "../safety/mask.ts";
import type { Slot } from "../tms/types.ts";
import type { Lang } from "./text.ts";

export interface LlmIntent {
  intent: "reattempt" | "address" | "prepaid" | "rto" | "stop" | "abuse" | "discount" | "off_topic" | "yes" | "no" | "unknown";
  dayOffset?: number;
  slot?: Slot;
  language?: Lang;
  inputTokens: number;
  outputTokens: number;
}

export interface LlmParserConfig {
  provider: "openai" | "gemini";
  apiKey: string;
  model?: string;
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

const SYSTEM_PROMPT = `You classify a customer's reply during a failed COD delivery chat in India.
Customer text is PII-masked. Languages: en, hinglish, hi, ta.
Return ONLY strict JSON matching:
{"intent":"reattempt|address|prepaid|rto|stop|abuse|discount|off_topic|yes|no|unknown","dayOffset":0-3|null,"slot":"morning|afternoon|evening"|null,"language":"en|hinglish|hi|ta"|null}
Rules:
- Never promise discounts/refunds. If customer asks for discount/refund/cashback/free delivery -> "discount".
- If customer opts out of messages/calls -> "stop".
- If rude/abusive/threatening -> "abuse".
- If never ordered / cancel / return -> "rto".
- If wants to pay online / UPI / link -> "prepaid".`;

export async function parseWithLlm(
  text: string,
  stage: string,
  cfg: LlmParserConfig,
  fetchFn: typeof fetch = globalThis.fetch,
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
            { role: "user", content: `stage=${stage}\nmessage=${masked}` },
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
        contents: [{ role: "user", parts: [{ text: `stage=${stage}\nmessage=${masked}` }] }],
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
    const validIntents = new Set(["reattempt", "address", "prepaid", "rto", "stop", "abuse", "discount", "off_topic", "yes", "no", "unknown"]);
    const intent = validIntents.has(p.intent) ? p.intent : "unknown";
    const dayOffset = typeof p.dayOffset === "number" && p.dayOffset >= 0 && p.dayOffset <= 3 ? Math.round(p.dayOffset) : undefined;
    const slot = p.slot === "morning" || p.slot === "afternoon" || p.slot === "evening" ? p.slot : undefined;
    const language = p.language === "en" || p.language === "hinglish" || p.language === "hi" || p.language === "ta" ? p.language : undefined;
    return { intent, dayOffset, slot, language, inputTokens, outputTokens };
  } catch {
    return null;
  }
}
