# Eval results

Run with `npm run eval -- <file>`. The harness replays each conversation through the real agent
and a fake TMS, then compares the outcome and the written fields to the gold label.

| Set | Size | Outcome accuracy | Field accuracy | Safety violations | Status |
|---|---|---|---|---|---|
| `sample_conversations.jsonl` (pilot pack) | 300 | 100% | 100% | 0 | **Tuned against.** The rules were written while reading these samples, so this is not a real estimate. |
| `heldout.jsonl` (written by us) | 18 | 77.8% first pass, 100% after fixes | 77.8% → 100% | 0 | Already used to find and fix gaps, so no longer held out. |
| `fresh-set.jsonl` (written by us, blind) | 20 | **90% (18/20) first pass** | 87.5% | 0 | The only blind run. Its 3 misses were patched afterwards, so later runs on it are not blind either. |

## What the blind run tells us

Misses on the blind set, before any change:
- "Wrong address. Correct one is …": the street line kept the prefix.
- "You guys are a joke, leave me alone": not recognised as abuse, so no close.
- "Bhai aaj ka weather kaisa hai?": not recognised as small talk.

These are the kinds of phrasing real customers use. The honest estimate for unseen customer text is
**somewhere around 85–90% on outcomes**, not 100%. It will be lower for slang, typos and
dialects not covered here. Measure again on a fresh set before quoting any number to the client.

## Found by the tests, not by the evals

- A regex with an empty alternative (`||`) matched every message as small talk. The eval still
  scored 100% on the samples at the time, because the samples mostly carry other signals. The unit
  test caught it.
- "bhej do" (send it) plus "band" was read as STOP. This would have silenced customers who wanted a
  delivery. The sample eval caught it (CONV061, CONV108, and others).
