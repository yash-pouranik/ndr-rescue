import type { LlmParserConfig } from "./agent/llm.ts";

export interface Config {
  port: number;
  tmsBaseUrl: string;
  /** Ops console login. Without it the console and its API refuse every request. */
  consoleToken?: string;
  /** Test hooks used by the automated tests. Off unless EVAL_HOOKS=1. */
  evalHooks: boolean;
  webhookSecret?: string;
  /** Key for polling NDRs and for console timelines. */
  defaultTmsKey?: string;
  pollMs: number;
  reminderMs: number;
  /** Where the write ledger + persisted conversations/brands/voice calls are kept. */
  dataDir?: string;
  /** Enable automatic outbound voice call fallback when a customer stays silent after reminder. */
  voiceFallback: boolean;
  /** Populate realistic demo conversations/voice calls when the DB starts empty. */
  seedDemo: boolean;
  /** Optional PII-masked LLM fallback parser (OpenAI or Gemini). Zero calls when unset. */
  llm?: LlmParserConfig;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
  let llm: LlmParserConfig | undefined;
  if (env.GEMINI_API_KEY) {
    llm = { provider: "gemini", apiKey: env.GEMINI_API_KEY, model: env.LLM_MODEL || undefined };
  } else if (env.OPENAI_API_KEY) {
    llm = { provider: "openai", apiKey: env.OPENAI_API_KEY, model: env.LLM_MODEL || undefined };
  }
  return {
    port: num(env.PORT, 8080),
    tmsBaseUrl: env.TMS_BASE_URL ?? "https://d2fx6o52qv8n2b.cloudfront.net",
    consoleToken: env.CONSOLE_TOKEN || undefined,
    evalHooks: env.EVAL_HOOKS === "1",
    webhookSecret: env.WEBHOOK_SECRET || undefined,
    defaultTmsKey: env.TMS_API_KEY || undefined,
    pollMs: num(env.POLL_MS, 5 * 60_000),
    reminderMs: num(env.REMINDER_MS, 30 * 60_000),
    dataDir: env.DATA_DIR || undefined,
    voiceFallback: env.VOICE_FALLBACK !== "0",
    seedDemo: env.SEED_DEMO === "1",
    llm,
  };
}
