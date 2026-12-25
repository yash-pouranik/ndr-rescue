# Discovery note: NDR rescue on WhatsApp-style chat

## Users
- **NDR desk (40 people, Gurugram).** Calls customers from a spreadsheet, reaches about 35%, and
  usually after the courier has already marked the shipment for return. Main user of the console.
- **Ops head (Ritu Malhotra).** Wants to see rescues, time to resolve, and cost per rescued
  shipment. Wants to step in on any conversation.
- **Customers.** Mostly Hindi, Hinglish, Tamil and English. Some are angry, some abusive, some
  don't reply at all.
- **TMS team.** Owns the courier system, the rate limit and the write-back rules.
- **Brands (2,000 D2C).** Want fewer returns and no promises of discounts or refunds.

## Today's process
Failed delivery → courier NDR → desk calls from a spreadsheet, usually after the courier has
already started returning the shipment. Each return costs the brand ₹150–200 in freight. Address
fixes need a house number, a landmark and a pincode the courier serves. Customers who say "I never
ordered this" are marked return.

## Success metrics (from the brief, 4 weeks)
| Metric | Today | Target |
|---|---|---|
| RTO rate on pilot brands | 31% | below 24% |
| Re-attempt success | not measured | above 70% |
| Median time to resolve | not measured | under 2 hours |
| Contacted within 30 min of failure | low | 90% of NDRs |
| Cost per rescued shipment | not measured | at most ₹10 (the ops head's threshold) |

Guardrails that must stay at zero: double bookings, bookings made after a customer said STOP, and
discount or refund promises.

## Scope
- The five NDR reasons: not reachable, address issue, future delivery requested, refused,
  cash not ready.
- Actions: re-attempt (today to 3 days ahead, not Sunday, morning/afternoon/evening), address
  update with a pincode check, switch to prepaid (payment link from the TMS), return after
  confirmation, opt-out on STOP.
- One reminder after silence, then the case goes to ops.
- Languages: English, Hinglish, Hindi and Tamil.
- Ops console: live list, filters, conversation view, takeover, shipment timeline, metrics.

## Non-scope
- Refunds, discounts or free delivery. The agent never offers them.
- Voice calls to customers who don't reply (bonus; not built).
- The WhatsApp Business channel. A web chat stands in; the eval endpoints are its test interface.
- Payment processing. We only request the link from the TMS.
- Courier routing or the courier's own app.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Double re-attempt when the TMS loses a response | Keys saved before sending, reused on retry, checked against shipment state; ledger on disk (`DATA_DIR`) |
| Wrong reschedule | Customer confirms before any write; ops can take over; the shipment timeline shows every change |
| Customer data in logs | Logs carry IDs and event names only; messages and phones are never logged; phones kept as hashes |
| STOP not honoured | Opt-out sent to the TMS and applied to every new conversation with the same phone |
| Promise of a discount | Replies come from fixed templates; discount requests get a fixed "cannot offer" reply |
| Misreading a customer | Rules-based reading, measured on samples; unclear replies go to ops after two tries |
| Conversation state lost on restart | Open conversations are in memory. Ledger is persistent; conversation state is not yet (next step) |
| Brand-specific tone or rules | Not built; templates are shared across brands |

## What we would measure in week 1
1. Contact rate: NDRs with a first message sent within 30 minutes.
2. Reply rate, and how many customers reply in each language.
3. Confirmation rate: how many proposed bookings the customer confirms.
4. Ops handoff rate and the reasons for it. A high rate means the rules are missing phrasings.
5. Write-back errors and double bookings. Target zero.
6. STOP rate, and whether any customer was messaged after STOP. Target zero.
7. Cost per rescued shipment, once an LLM is in the loop.
