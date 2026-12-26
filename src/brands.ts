import type { Lang } from "./agent/text.ts";

export type BrandTone = "friendly" | "formal" | "concise";
export type BrandAction = "reattempt" | "address" | "prepaid" | "rto";

export interface BrandConfig {
  brand: string;
  tone: BrandTone;
  allowedActions: BrandAction[];
  languages: Lang[];
  voiceFallback: boolean;
}

export const DEFAULT_BRAND_CONFIG: Omit<BrandConfig, "brand"> = {
  tone: "friendly",
  allowedActions: ["reattempt", "address", "prepaid", "rto"],
  languages: ["en", "hinglish", "hi", "ta"],
  voiceFallback: true,
};

/** Seeded from the 10 brands present in Dellivery's pilot pack (ndr_events.jsonl). */
export const SEED_BRANDS: BrandConfig[] = [
  { brand: "The Souled Store", tone: "friendly", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
  { brand: "Bombay Shaving Co", tone: "concise", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
  { brand: "boAt", tone: "friendly", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
  { brand: "Lenskart Lite", tone: "formal", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
  { brand: "Sugar Cosmetics", tone: "friendly", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
  { brand: "Snitch", tone: "concise", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
  { brand: "Wakefit", tone: "formal", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
  { brand: "Bewakoof", tone: "friendly", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
  { brand: "Plum", tone: "friendly", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
  { brand: "Mamaearth", tone: "friendly", allowedActions: ["reattempt", "address", "prepaid", "rto"], languages: ["en", "hinglish", "hi", "ta"], voiceFallback: true },
];

export function normalizeBrandConfig(brand: string, partial?: Partial<BrandConfig>): BrandConfig {
  const allowedTone: BrandTone[] = ["friendly", "formal", "concise"];
  const allActions: BrandAction[] = ["reattempt", "address", "prepaid", "rto"];
  const allLangs: Lang[] = ["en", "hinglish", "hi", "ta"];
  const tone = partial?.tone && allowedTone.includes(partial.tone) ? partial.tone : DEFAULT_BRAND_CONFIG.tone;
  const allowedActions = Array.isArray(partial?.allowedActions)
    ? partial.allowedActions.filter((a): a is BrandAction => allActions.includes(a))
    : [...DEFAULT_BRAND_CONFIG.allowedActions];
  const languages = Array.isArray(partial?.languages)
    ? partial.languages.filter((l): l is Lang => allLangs.includes(l))
    : [...DEFAULT_BRAND_CONFIG.languages];
  return {
    brand,
    tone,
    allowedActions: allowedActions.length ? allowedActions : ["reattempt", "rto"],
    languages: languages.length ? languages : ["en"],
    voiceFallback: typeof partial?.voiceFallback === "boolean" ? partial.voiceFallback : true,
  };
}
