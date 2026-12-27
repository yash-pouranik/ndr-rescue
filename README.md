# Dellivery NDR Rescue

An AI agent that contacts customers whose cash-on-delivery (COD) shipment failed on a WhatsApp-style chat in their language (English, Hinglish, Devanagari Hindi, or Tamil script), resolves the failure (re-attempt slot, corrected address with pincode check, switch to prepaid, or confirmed return), writes the outcome idempotently back to the Dellivery TMS, and gives the ops team a live console with takeover, metrics, unit economics, brand configuration, and outbound voice fallback.

**Docs:** [docs/discovery.md](docs/discovery.md) (discovery & scoping) · [docs/walkthrough.md](docs/walkthrough.md) (role-play, trade-offs, week-1 metrics) · [eval/RESULTS.md](eval/RESULTS.md) (honest eval notes)

## Architecture

```
TMS NDR feed (poll + webhook)
        │
        ▼
  Service orchestrator  ──►  PGlite / Postgres (write ledger, conversations,
        │                     opt-outs, brand configs, voice calls)
        ├──► Conversation agent (rules + fixed templates + optional PII-masked LLM fallback)
        │         ├──► Brand config enforcement (G2: tone, allowedActions, languages)
        │         ├──► Pincode serviceability check (Bonus)
        │         └──► Multilingual replies: EN / Hinglish / हिन्दी / தமிழ் (Bonus)
        ├──► WhatsApp-style Web Chat (/chat/)  ◄──►  bidirectional live ops sync
        ├──► Outbound Voice Fallback (Bonus: auto-queued on no_reply, Twilio-ready mock IVR)
        ├──► Eval Hooks (/api/eval/* behind EVAL_HOOKS=1)
        └──► Ops Console (/console/) — metrics, ₹ cost/rescued, takeover, timeline, brands, voice
```

## Key Features Built
- **M1 Discovery note (`docs/discovery.md`):** Users, current spreadsheet process, measurable targets (RTO 31% → <24%, re-attempt >70%, cost ≤ ₹10/rescued), scope/non-scope, risks, week-1 metrics.
- **M2 Hardened TMS client (`src/tms/`):** Retries with exponential backoff + jitter, `Retry-After` handling, shared 30 rpm rate limiter with live-chat reserve, pagination deduplication, persistent `idempotency-key` write ledger saved before sending, post-write state verification, and guards against double bookings and writes after RTO.
- **M3 Conversation agent (`src/agent/`):** Handles all 5 NDR reasons in English, Hinglish, Devanagari Hindi, and Tamil script. Parses relative days, today (`aaj`), bookable weekdays (`Monday`–`Saturday` within 0–3 days, Sunday shifted to Monday), abbreviations (`tmrw`, `mrng`, `evng`), landmarks (`near`, `opposite`, `behind`, `next to`, `ke paas`, `அருகில்`), and pincodes. Confirms before writes, sends one reminder after silence, closes politely on refusal/abuse, and supports an optional PII-masked LLM fallback (`GEMINI_API_KEY` or `OPENAI_API_KEY`).
- **M4 Write-back, persistence & timeline:** Re-attempt, address update, prepaid switch, RTO, and opt-out written idempotently. **All state persists in PGlite (`DATA_DIR`)**: write ledger, open conversations, hashed `STOP` opt-outs, brand configs, and voice call logs survive restarts. Poll loop also closes conversations whose NDR closed externally.
- **M5 Ops console (`/console/`):** Live KPI cards including **₹ Cost / Rescued** (vs. ₹10 threshold) and **Est. RTO Savings (₹)**, reason & outcome breakdowns, filters, conversation detail, human takeover/release/reply, merged agent events + TMS timeline, **Voice Calls tab** (with browser speech playback + DTMF simulator), and **Brand Config tab**.
- **WhatsApp-style Web Chat (`/chat/`):** Customer-facing chat UI that launches against the real TMS sandbox (or mints a fresh sandbox key in one click), shows quick-reply chips in 4 languages, reflects pincode rejections and payment links, and receives live human ops takeover messages.
- **M6 Safety:** Zero raw PII in logs or optional LLM prompts (`maskText` / `maskForLlm`), hashed opt-out phones persisted across restarts, fixed templates prevent discount/refund/free-delivery promises, `STOP`/`unsubscribe`/`opt out` opt the customer out immediately.
- **G1 Eval harness (`scripts/eval.ts`):** Reports outcome accuracy, field accuracy, safety violations, voice calls triggered, and itemized **₹ cost per rescued shipment** vs. ₹10 target (and ₹175 midpoint RTO freight saved).
- **G2 Per-brand config (`src/brands.ts`):** Seeded with all 10 brands from `ndr_events.jsonl`, editable in `/console` and actively enforced in `Conversation` (`allowedActions`, `languages`, `tone`, `voiceFallback`).
- **Bonus:** Pincode serviceability check before address writes, Devanagari Hindi & Tamil script replies, and outbound voice call fallback queue with multilingual IVR scripts triggered automatically after reminder silence.

## Quick Start

```bash
npm ci
npm run typecheck
npx vitest run --fileParallelism=false
npm run eval -- /path/to/sample_conversations.jsonl
npm run eval -- eval/hidden-stress.jsonl
npm run smoke:tms    # verifies idempotency & pagination against the live TMS sandbox
npm start
```

Open:
- **Ops Console:** `http://localhost:8080/console/` (sign in with `CONSOLE_TOKEN`)
- **WhatsApp-style Chat:** `http://localhost:8080/chat/`

Docker:
```bash
docker build -t ndr-rescue .
docker run -p 8080:8080 --env-file .env -v ndr-data:/app/data -e DATA_DIR=/app/data ndr-rescue
```

## Eval & Unit Economics Summary

| Dataset | Conversations | Outcome Acc. | Field Acc. | Safety Violations | ₹ Cost / Rescued (≤ ₹10) |
|---|---:|---:|---:|---:|---:|
| Pilot pack (`sample_conversations.jsonl`)* | 300 | 100% | 100% | 0 | **₹1.68** |
| `eval/heldout.jsonl` | 18 | 100% | 100% | 0 | **₹1.50** |
| `eval/fresh-set.jsonl` | 20 | 100% | 100% | 0 | **₹1.98** |
| `eval/hidden-stress.jsonl` | 16 | 100% | 100% | 0 | **₹1.80** |

*\*Rules were tuned while inspecting the pilot pack samples; see [eval/RESULTS.md](eval/RESULTS.md) for the honest blind-run estimate.*

## Environment Variables

See [.env.example](.env.example). Key variables:
- `TMS_BASE_URL` (default: `https://d2fx6o52qv8n2b.cloudfront.net`)
- `TMS_API_KEY` (for polling, console timelines, and one-click `/chat/` demos)
- `CONSOLE_TOKEN` (protects `/api/console/*`)
- `EVAL_HOOKS=1` (enables automated test hooks `POST /api/eval/conversations` and `.../messages`)
- `DATA_DIR` (persistent volume path for PGlite)
- `VOICE_FALLBACK=1` (auto-queue outbound voice call after reminder silence)
- `GEMINI_API_KEY` or `OPENAI_API_KEY` (optional PII-masked LLM fallback parser)

## Test Logins & Live Access

- **WhatsApp-style Customer Chat (`/chat/`):** No login required. Click **Start WhatsApp Chat** (uses the server's configured `TMS_API_KEY` automatically, or expand *Advanced* to paste/mint your own sandbox key).
- **Ops Console (`/console/`):** Protected by the `CONSOLE_TOKEN` environment variable (sent in the `x-console-token` header). *No default/hardcoded token is committed to this repo; enter the `CONSOLE_TOKEN` provided with the deployment submission.*
- **Automated Eval Hooks (`/api/eval/*`):** Enabled with `EVAL_HOOKS=1` (no console token needed; caller supplies `tms_api_key` in the request body):
  - `POST /api/eval/conversations` `{ "awb", "tms_api_key" }` → `{ "conversation_id", "messages": [{ "text" }] }`
  - `POST /api/eval/conversations/{id}/messages` `{ "text" }` → `{ "messages": [{ "text" }] }`
- **Health Check:** `GET /healthz` → `{ "ok": true, "voiceFallback": true, "llm": "off" | "gemini" | "openai" }`

## Feature Status

| Area | Status | Notes |
|---|---|---|
| M1 Discovery note (`docs/discovery.md`) | ✅ Working | Users, workflow, targets, scope/non-scope, risks, week-1 metrics |
| M2 TMS client (`src/tms/`) | ✅ Working live | Retries + backoff, `Retry-After`, 28 rpm limiter (10 reserved for live chat), pagination, idempotent write ledger |
| M3 Conversation agent (`src/agent/`) | ✅ Working live | 5 NDR reasons, EN/Hinglish/Hindi/Tamil, confirm before write, 1 silence reminder, polite close on refusal/abuse |
| M4 Write-back & timeline | ✅ Working live | Re-attempt, address, prepaid, RTO, opt-out; PGlite persistence across restarts; closed-NDR sync |
| M5 Ops console (`/console/`) | ✅ Working live | 3-col Inbox, filters, human takeover, live TMS timeline, Analytics & ROI, Voice Calls, Brand Config |
| M6 Safety | ✅ Working live | PII masking in logs & optional LLM prompts, hashed `STOP` opt-outs, fixed no-discount templates |
| WhatsApp-style Web Chat (`/chat/`) | ✅ Working live | Light/Dark mode, localized chips, order info drawer, live ops takeover sync |
| G1 Eval harness + ₹ cost/rescued | ✅ Working | `scripts/eval.ts` — 100% on 300 pilot samples, **₹1.68 / rescued** (vs. ₹10 target) |
| G2 Brand config (`src/brands.ts`) | ⚠️ Partial | `allowedActions`, `languages`, `voiceFallback` enforced live; `tone` stored/editable (not yet varying template phrasing) |
| Bonus: Pincode serviceability check | ✅ Working live | Calls `GET /v1/pincodes/{pin}` before saving address; rejects invalid/unserviceable pins |
| Bonus: Hindi & Tamil script replies | ✅ Working live | Native Devanagari & Tamil templates in `src/agent/i18n.ts` |
| Bonus: Outbound voice fallback | ⚠️ Mock IVR | Auto-queued on `no_reply`, multilingual IVR scripts, browser speech playback + DTMF simulator (no live PSTN carrier) |
| Optional LLM fallback (`src/agent/llm.ts`) | 🔌 Optional | Disabled when `GEMINI_API_KEY` / `OPENAI_API_KEY` are unset (`llm: "off"`) |

## AI Usage Log

Built solo with AI coding assistants for scaffolding, iteration, and verification (all architecture, review, testing, and deployment decisions verified by hand):
- **Claude (Claude Code):** Initial TMS client, idempotency ledger design, rule-based multilingual conversation agent, safety masking, initial ops console, eval harness, and unit tests.
- **Gemini (Antigravity):** Audit against pilot pack & live TMS sandbox, PGlite persistence (`src/storage.ts`), brand configs (`src/brands.ts`), outbound voice fallback (`src/voice.ts`), unit economics (`src/cost.ts`), optional PII-masked LLM fallback (`src/agent/llm.ts`), NLU edge-case hardening (`eval/hidden-stress.jsonl` — caught `"Unsubscribe me please"` gap), WhatsApp Web `/chat/` & Linear × Intercom `/console/` redesign, realistic seed data (`src/seed.ts`), live 12-step E2E verification, EC2 Docker deployment, and `ARCHITECTURE.md` / `docs/walkthrough.md`.

## Honest Remaining Limits
- **Single-process architecture:** Rate limiters and per-AWB locks live in process memory; scale-out needs shared Redis/Postgres locks.
- **Channel adapters:** Web chat stands in for WhatsApp Business BSP, and mock IVR queue stands in for Twilio/Exotel PSTN (both pluggable with minimal adapter code).
- **Address landmark & brand tone:** Landmark is parsed and written when provided (not yet strictly blocking if omitted); brand `tone` is persisted in DB/UI but templates share phrasing across tones.
- **Eval honesty:** The 300 pilot-pack conversations were used while writing the rules; see [eval/RESULTS.md](eval/RESULTS.md) for the honest blind-run estimate (~85–90% on unseen phrasings).
