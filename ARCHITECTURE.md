# Architecture — Dellivery NDR Rescue

## System Diagram

```mermaid
flowchart LR
  subgraph TMS["Dellivery TMS Sandbox (Flaky, 30 rpm)"]
    NDR["GET /v1/ndr (paginated)"]
    PIN["GET /v1/pincodes/{pin}"]
    SHP["GET /v1/shipments/{awb}"]
    WRT["POST /reattempt | /address | /payment-mode | /rto | /opt-out"]
  end

  subgraph App["NDR Rescue Server (Node 22 + TypeScript)"]
    HTTP["HTTP Server (src/server.ts)<br/>/chat · /console · /api/eval · /webhooks/ndr"]
    SVC["Service Orchestrator (src/service.ts)<br/>Poll + Webhook + Tick + Brand Policy + Voice"]
    AGENT["Conversation Agent (src/agent/)<br/>Rules + Multilingual Templates + Optional PII-Masked LLM"]
    SAFE["Safety Layer (src/safety/mask.ts)<br/>Log Redaction + Phone Hashing + No-Promise Guard"]
    CLIENT["TMS Client (src/tms/)<br/>RateLimiter (28 rpm) + Backoff + Retry-After + Per-AWB Lock"]
    DB[("PGlite / Postgres<br/>(DATA_DIR persistent volume)")]
  end

  subgraph Users["Channels & Operators"]
    CHAT["WhatsApp-style Web Chat (/chat/)"]
    OPS["Ops Console (/console/)<br/>3-Col Inbox · ROI · Voice · Brands"]
    EVAL["Automated Eval Runner<br/>(/api/eval/*)"]
  end

  NDR -->|"poll every 5 min (background quota)"| CLIENT
  CLIENT -->|"live calls (reserved interactive quota)"| PIN
  CLIENT --> SHP
  CLIENT -->|"Idempotency-Key saved before send"| WRT
  CLIENT <--> DB

  CHAT <-->|"bidirectional sync (3s poll)"| HTTP
  OPS <-->|"x-console-token auth"| HTTP
  EVAL <-->|"EVAL_HOOKS=1"| HTTP
  HTTP <--> SVC
  SVC <--> AGENT
  SVC --> SAFE
  SVC <--> DB
```

## Request & Idempotent Write-Back Flow

```mermaid
sequenceDiagram
  participant C as Customer / Eval Hook
  participant S as Service & Agent
  participant T as TMS Client + WriteLedger
  participant X as Flaky TMS Sandbox

  C->>S: "Tomorrow evening"
  S-->>C: "We will re-attempt on 28 Dec, evening. Confirm?"
  C->>S: "Yes, correct"
  S->>T: write(awb, reattempt, intentId)
  T->>T: Persist row with unique Idempotency-Key (status=pending)
  T->>X: GET /v1/shipments/{awb} (guard: not RTO, not already booked)
  T->>X: POST /reattempt + Idempotency-Key
  X--xT: 500 / timeout / dropped connection
  T->>X: GET /v1/shipments/{awb} (check if write actually landed)
  alt Already landed
    T->>T: Mark status=applied
    T-->>S: { state, sent: true }
  else Not landed
    T->>X: Retry POST with SAME Idempotency-Key (backoff + jitter)
    X-->>T: 200 OK
    T->>T: Verify state == expected, mark status=applied
    T-->>S: { state, sent: true }
  end
  S-->>C: "Done. Your delivery is booked for 28 Dec, evening."
```

## Data Model (PGlite / PostgreSQL)

All tables live inside the embedded PGlite database at `DATA_DIR` (using the `Queryable` interface so managed PostgreSQL is a drop-in swap).

| Table | Primary Key | Purpose |
|---|---|---|
| `tms_writes` | `key` (UUID) | Write-ahead idempotency ledger (`tenant`, `awb`, `intent_id`, `action`, `body`, `replace`, `status`: `pending` / `applied` / `rejected`, `error_code`). Unique on `(tenant, awb, intent_id, action)`. Supersedes older pending writes on the same AWB + action so crash recovery can never undo a newer customer decision. |
| `conversations` | `id` (`UNIQUE awb`) | Full `ConvState` JSONB (stage, lang, masked phone, `phoneHash`, booked slot, address draft/written, outcome, escalation, messages, agent events, timestamps). Restored on boot. |
| `opt_outs` | `phone_hash` | SHA-256 (last 10 digits, 24-hex prefix) of phones that sent `STOP` / `unsubscribe` / `opt out`. Checked before starting any new conversation, even after restart. |
| `brand_configs` | `brand` | Per-brand G2 policy JSONB (`tone`, `allowedActions`, `languages`, `voiceFallback`). Seeded with all 10 brands from `ndr_events.jsonl` and enforced live in `Conversation`. |
| `voice_calls` | `id` | Outbound IVR fallback queue (`conv_id`, `awb`, `record` JSONB with multilingual script, status, DTMF input, outcome). Auto-queued on `no_reply` after one unanswered WhatsApp reminder. |

## Core Modules

| Path | Responsibility |
|---|---|
| `src/tms/client.ts` | Paginated NDR listing, pincode lookup (with local validation + cache), state verification, per-AWB lock, idempotent write state machine, `resumePending()` on boot. |
| `src/tms/rate-limiter.ts` | Sliding-window limiter (`28/min` default for the `30/min` TMS limit), honors `Retry-After`, reserves `10/min` exclusively for interactive chats so background polling never starves live customers. |
| `src/tms/write-ledger.ts` | Write-ahead `PgWriteLedger` (`begin`, `finish`, `pending`). |
| `src/agent/text.ts` | Multilingual NLU (EN, Hinglish, Devanagari Hindi, Tamil): intent signals, STOP/abuse/discount/refuse/off-topic, dates/weekdays/abbreviations, address + landmark + pincode parsing. |
| `src/agent/conversation.ts` | Explicit stage machine (`ask_when` → `confirm_when` → `done`, `ask_address` → `confirm_address` → `ask_when_after_address`, `ask_payment`, `confirm_rto`, `closed`). Confirms before every state-mutating write. Enforces brand policy and emits timeline events. |
| `src/agent/i18n.ts` | Fixed reply templates in English, Hinglish, Hindi script, and Tamil script. Guarantees zero discount/refund promises. |
| `src/agent/llm.ts` | Optional PII-masked LLM fallback (`GEMINI_API_KEY` or `OPENAI_API_KEY`), invoked only when deterministic rules hit `unknown`. Zero external calls when unset. |
| `src/safety/mask.ts` | Key-based log redaction (`phone`, `name`, `address`, `text`, `key`, `token`, etc.), phone masking/hashing, `maskText()`. |
| `src/brands.ts` | Seeded configs + normalizer for all 10 D2C brands. |
| `src/voice.ts` | Multilingual IVR script builder (`en`/`hinglish`/`hi`/`ta`) and DTMF mapper (`1` re-attempt, `2` callback, `3` RTO). |
| `src/cost.ts` | Transparent INR unit-economics model (`₹1.68` per rescued shipment on the 300-sample eval vs. `₹10` target and `₹175` midpoint RTO saving). |
| `src/chat/index.html` | WhatsApp-style customer web chat (Light/Dark mode, verified badge, localized quick-reply chips, order drawer, live sync with ops takeover). |
| `src/console/index.html` | Linear × Intercom 3-column Ops Console (auth gate, live queue, J/K keyboard nav, human takeover, vertical Agent + TMS timelines, Analytics & ROI, Voice IVR Studio, Brand Config matrix). |
| `src/service.ts` | Orchestrates TMS clients, persistence, polling (including closing externally closed NDRs), reminders/voice triggers, brand policies, and metrics. |
| `src/server.ts` | Zero-dependency `node:http` router exposing `/chat/`, `/console/`, `/webhooks/ndr`, `/api/console/*`, `/api/chat/*`, `/healthz`, and the exact `/api/eval/*` test hooks. |

## Key Engineering Trade-Offs

1. **Deterministic rules + fixed templates first, optional LLM fallback second:**
   - *Why:* Ritu explicitly flagged that offering a discount cost Dellivery a brand bill last year, and legal forbids PII in third-party AI logs. Rules + templates guarantee **0 discount/refund promises**, **0 PII leakage**, **<10 ms latency**, and **₹1.68 / rescued shipment** (vs. `₹10` cap). Optional `llm.ts` adds resilience on messy phrasing with `maskForLlm()` when a key is provided.
2. **Idempotency ledger written *before* sending + post-write state verification:**
   - *Why:* The TMS shares keys globally, sometimes returns `200` on a reused key without mutating state, and sometimes drops responses after committing a write. Checking `GET /v1/shipments/{awb}` before/after writes and reusing the same `Idempotency-Key` eliminates double reschedules under `500`, timeout, and dropped-socket faults.
3. **Embedded PGlite on a persistent volume instead of external Postgres:**
   - *Why:* Zero extra operational dependency for a 5-day pilot while keeping full SQL schema parity (`Queryable` interface swaps cleanly to `pg.Pool` for multi-replica production).
4. **Channel & telephony adapters:**
   - *Why:* `/chat/` stands in for WhatsApp Business BSP and the mock IVR queue stands in for Twilio/Exotel PSTN so the full workflow works end-to-end without waiting on Meta template approval or DLT registration.
5. **Single-process locks & rate limiters:**
   - *Trade-off:* In-process `Map` locks and sliding-window limiters are exact for one container. Horizontal scaling would move locks to Postgres advisory locks and rate limiting to Redis.
6. **Zero-build static UIs (`src/chat/index.html`, `src/console/index.html`):**
   - *Trade-off:* No React/Vite bundler means instant startup, tiny Docker image, zero CDN failure risk, and simple XSS-safe escaping (`esc()`).
