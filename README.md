# Dellivery NDR rescue

An agent that contacts customers whose cash-on-delivery shipment failed, on a chat in their
language, fixes the problem (re-attempt slot, corrected address, switch to prepaid, or return),
and writes the outcome to the Dellivery TMS. An ops console shows every conversation and lets a
person take over.

**Read first:** [docs/discovery.md](docs/discovery.md) (users, metrics, scope, risks) and
[eval/RESULTS.md](eval/RESULTS.md) (what the numbers do and do not mean).

## How it works

```
NDR (poll or webhook) → Service → Conversation (rules) → TMS client → TMS
                                      ↑ customer messages        ↓ outcome
                              web chat / eval hooks        ops console + timeline
```

- **`src/tms/`** TMS client. Retries with backoff, honours Retry-After, shares one rate limit per
  key and keeps room for live chats. Each write is saved with its idempotency key before it is
  sent, reused on every retry, and checked against the shipment state. Refuses a second re-attempt
  unless the customer asked to move it, and refuses any booking after an RTO.
- **`src/agent/`** Conversation logic. Reads the message (STOP, abuse, refusal, discount,
  off-topic, payment, date and slot, address parts, yes/no), works out the stage, and only writes
  after the customer confirms. Replies come from fixed templates in four languages, so nothing can
  promise a discount.
- **`src/safety/`** Masking. Logs never contain message text, names, phones or addresses. Phones
  are stored as hashes for the opt-out list.
- **`src/console/`** Ops console (one page): live list with filters, conversation view, takeover,
  reply, agent events, TMS timeline, and metrics.
- **`scripts/eval.ts`** Replays the sample conversations through the real agent and fake TMS.

## Run it

```bash
npm ci
npm test                       # 64 tests: TMS client, agent, safety, server
npm run eval -- /path/to/sample_conversations.jsonl
npm run eval -- eval/fresh-set.jsonl
npm run smoke:tms              # runs the client against the live sandbox
npm start                      # needs the env vars below
```

Docker:

```bash
docker build -t ndr-rescue .
docker run -p 8080:8080 --env-file .env -v ndr-data:/app/data -e DATA_DIR=/app/data ndr-rescue
```

Open `http://localhost:8080/console/` and enter `CONSOLE_TOKEN`.

## Environment

| Variable | Purpose |
|---|---|
| `TMS_BASE_URL` | TMS sandbox or production URL |
| `TMS_API_KEY` | Key for polling and console timelines |
| `CONSOLE_TOKEN` | Console login. Without it, the console refuses every request |
| `EVAL_HOOKS=1` | Enables `POST /api/eval/conversations` and `.../messages` (test hooks). Off by default |
| `WEBHOOK_SECRET` | Enables `POST /webhooks/ndr` (header `x-webhook-secret`) |
| `POLL_MS` | How often to poll open NDRs (default 5 min) |
| `REMINDER_MS` | Silence before the one reminder (default 30 min) |
| `DATA_DIR` | Where the write ledger is kept. **Set this on a persistent volume** |

## Endpoints

- `POST /api/eval/conversations` `{awb, tms_api_key}` → `{conversation_id, messages:[{text}]}`
- `POST /api/eval/conversations/{id}/messages` `{text}` → `{messages:[{text}]}`
- `GET /api/console/metrics`, `GET /api/console/conversations?status&reason&lang&q`
- `GET /api/console/conversations/{id}`, `POST …/takeover`, `POST …/release`, `POST …/messages`
- `GET /api/console/shipments/{awb}/timeline`
- `GET /healthz`

Console endpoints need the `x-console-token` header.

## Known gaps (be upfront about these)

- **No LLM yet.** Reading the message is rule-based. The OpenAI key was not saved, so no model
  is called. The rules were tuned on the samples, so the samples overstate accuracy. See
  [eval/RESULTS.md](eval/RESULTS.md).
- **No real customer channel.** The eval endpoints stand in for WhatsApp. The web chat UI is not
  built.
- **Conversation state is in memory.** Restarting loses open conversations. The write ledger is
  on disk when `DATA_DIR` is set, so retries still cannot double-book.
- **One server only.** Rate limits and per-shipment locks are in process memory.
- **Not built:** voice calls, brand-specific tone and rules, weekday names ("Thursday"), Odia and
  other languages, Tamil/Hindi script replies beyond the templates, outbound reminders on a timer
  beyond the in-process check.
- The polling loop does not yet close conversations when their NDR closes.
