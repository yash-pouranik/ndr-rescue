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

## Honest Remaining Limits
- **Single-process architecture:** Rate limiters and per-AWB locks live in process memory; scale-out needs shared Redis/Postgres locks.
- **Channel adapters:** Web chat stands in for WhatsApp Business BSP, and mock IVR queue stands in for Twilio/Exotel PSTN (both pluggable with minimal adapter code).
