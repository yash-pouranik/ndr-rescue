# Walkthrough Prep (3 Judge Questions)

## 1. Role-play: Explaining a wrong reschedule to Ritu Malhotra (Ops Head)
> "Ritu, I pulled the shipment timeline for that AWB. First, I checked whether it was a duplicate booking from a retry or a customer misunderstanding. Our write ledger stores an `idempotency-key` before every TMS call and reads shipment state back before writing, so we know *exactly* what payload was sent, when the customer confirmed it, and which message triggered it. In this case, [cite the exact timestamped message + `REATTEMPT_SCHEDULED` event from `/console`].
>
> **Immediate fix (2 min):** I'll take over the chat in the console, apologize cleanly without offering any discount, confirm the slot the customer actually wants, and re-book with `replace: true` so the courier app gets the right run.
>
> **Root-cause fix (same day):** We add the misread phrasing to `eval/hidden-stress.jsonl`, inspect whether the rules parser or optional LLM fallback misclassified it, patch the parser, re-run the full eval suite (verifying 0 safety regressions), and track the misread rate on the console."

## 2. Scoping trade-offs (5-day placement)
- **Built deterministic rules + fixed templates first, optional LLM fallback second.** Why: 0 false discount/refund promises, zero PII sent to third-party APIs by default, sub-10ms responses, and **~₹1.68 per rescued shipment** vs. Ritu's **₹10 threshold** (and **₹150–₹200** saved per avoided RTO).
- **Used PGlite (embedded Postgres) for both the idempotency ledger and app state** (`conversations`, `opt_outs`, `brand_configs`, `voice_calls`). Zero external infra to break during a pilot, clean swap to managed PostgreSQL via the same `Queryable` interface at scale.
- **Deferred real WhatsApp BSP / PSTN carrier wiring.** A web chat with live ops sync (`/chat`) and a Twilio-ready mock IVR queue (`/console` → Voice Calls) validate the full workflow without waiting on Meta template approval or DLT registration.
- **Kept courier routing, payment processing, and refunds strictly out of scope.** We only request payment links from the TMS and explicitly refuse discount/refund requests.

## 3. What we measure in Week 1 of a real rollout
1. **Contacted within 30 min of NDR** (target: ≥ 90%).
2. **Reply rate by language** (en / hinglish / hi / ta) — spots missing scripts or regions (e.g., Odia/Bengali).
3. **Confirmation rate & ops handoff rate** — high handoff on a reason means our parser is missing phrasings.
4. **Re-attempt success rate** (did the courier actually deliver on the rescheduled slot? Target: > 70%).
5. **RTO rate delta** vs. 31% baseline (target: < 24% by week 4).
6. **Zero-tolerance guardrails:** double bookings = `0`, messages after `STOP` = `0`, discount/refund promises = `0`.
7. **₹ cost per rescued shipment** (WhatsApp template + infra + voice fallback + optional LLM tokens; target ≤ ₹10).
