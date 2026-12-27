[Delivery index](README.md) · Proposal for review · Check current head before implementing

# Where did my time go, and did it matter to me?

**Capture · C13–C18 · Proposed extension · 27 December 2026**

Imagine a creator looking back on Friday. They spent 90 minutes designing a launch, 40 helping a collaborator and 20 learning how to light a scene. They bought a light after seeing a countdown. A week later they remember that a friend had offered to lend them one. The most useful questions are “What was I hoping to change?” and “Did it help?” The product should also tell them what it could not see.

[Time and alignment example](Examples.md) · [Purchase walkthrough](Examples.md) · [Other useful mirrors](12-Mirror-Research.md) · [Private reflection](08-Capture-Patterns.md)

**First deliverable.** Let a person open a day without a goal or any tagging work. Show time by activity and an honest unknown bucket. Offer a second view through their goals, domains, relationships, projects, Spaces and passions. Let them confirm or repair a group in one gesture. Offer a separate purchase journal that can connect a confirmed outcome to selected earlier moments. A separately authorized client may interpret chosen intervals. Keep measurement outside Capture.

| Person | Question that matters | Where to look for evidence |
|---|---|---|
| Founder | “I spent most of the day on customer work. Did I learn whether Mia could complete the import?” | Separate time preparing a test from a completed test and a customer-confirmed outcome. |
| Operator | “I keep paying for express delivery. What happened before those orders?” | Compare occasions with a real supplier deadline against otherwise similar standard orders. Invite the person to name the constraint. |
| Creator | “Do I enjoy looking at gear, or do I need it for a shot?” | Compare a saved reference, a purchase, a borrowing decision, actual use and the person's assessment. Both curiosity and a chosen break can be valuable. |

## Research translated into product choices

| Evidence | Implication and limit |
|---|---|
| [BLS time-use method](https://www.bls.gov/news.release/atus.tn.htm) distinguishes primary activity from overlapping activities. [Parry and colleagues](https://www.nature.com/articles/s41562-021-01117-5) found material differences between logged and reported media use. | Account for every second once in an additive view. Preserve secondary context. A foreground window measures exposure. The user's account supplies purpose and can fill offline gaps. Test both against independent, participant-checked intervals. |
| [Lemon and Verhoef](https://journals.sagepub.com/doi/10.1509/jm.15.0420) describe purchases across channels and multiple moments. [Shopping motivation studies](https://www.sciencedirect.com/science/article/pii/S0022435901000562) distinguish experiential and practical motives. | Include discovery, alternatives, outside advice, decision and later use. An enjoyable visit need never become a transaction. Treat a missing part of the story as a gap. |
| [Iyer and colleagues’ synthesis of 231 samples](https://link.springer.com/article/10.1007/s11747-019-00670-w) examines multiple internal and external factors in impulse buying. [Luguri and Strahilevitz](https://doi.org/10.1093/jla/laaa006) experimentally studied how interface choices can affect purchase decisions. | Compare the same cue on occasions when the person did and did not buy. Ask about the original need before presenting explanations. A countdown near a purchase cannot establish why this individual bought. |
| [Transaction lifecycle documentation](https://plaid.com/docs/transactions/transactions-data/) shows that pending authorizations can vanish or settle with a different amount and ID. | Separate an order, a payment and the thing bought. Model revisions and reversals before any automated import. Payment data alone may not identify a product or buyer. |

These sources motivate product tests. None establishes that Presence can read attention or diagnose a spending trigger. Tell people whether a claim came from a sensor, a seller, their own recollection or a tentative interpretation.

<a name="work-c13"></a>

## C13 · Account for time once and tag it across life

[Track C13 on GitHub](https://github.com/futurepitcher/presence-capture/issues/57) · 4 acceptance checks

**Lead** Capture runtime and design. **Timing** First two staffed weeks after C03 and C08. Build the day view from fictional events now. Keep it usable without a linked profile or behavioral interpretation.

**Day view.** Open with a horizontal timeline, an accessible list and three totals for accounted activity, private time and unknown time. Show the measured window, devices, last update and gaps. Switch between activity, application, project, Space, relationship, goal, domain and passion. Each row shows time, evidence source, suggested links and an edit control. Selecting a total opens its exact contributing intervals. A calendar block is a plan until verified. A call can be confirmed manually without reading its transcript. Walking, caregiving, exercise, sleep or dinner can be entered as a private block with no device feed.

**Reuse the native path.** [ActivityCapturer.swift](https://github.com/futurepitcher/presence-capture/blob/208b75c979ed2ba59cec87902a09511370d7974f/packages/daemon/Sources/PresenceCapture/ActivityCapturer.swift#L4-L64) records changes of state and applies a 120-second idle boundary. [Sessions.swift](https://github.com/futurepitcher/presence-capture/blob/208b75c979ed2ba59cec87902a09511370d7974f/packages/daemon/Sources/CaptureStore/Sessions.swift#L28-L84) groups short interruptions in a session for display. Extend these and C08. For time accounting work from the permitted transitions before grouping, so 20 seconds in another activity still goes to the right place. Do not add a second sampler.

**Resolve the sampling mismatch.** Changes alone cannot distinguish an unchanged active window from a stalled sensor. While an opted-in source is healthy, coalesce the existing ticks into a contiguous coverage interval with a content-free checkpoint at most 60 seconds apart. Drop a checkpoint across pause, reader loss or exclusion. Unverified tails and missed checkpoints are unknown. Do not create screenshots to prove continuity. A locked screen, autoplay and a background process establish no attention. Recheck C02’s performance budget before expanding. For an older client with no coverage evidence, count only supported intervals and label the rest.

**Interval contract.** Use a half-open interval in UTC with original zone and local day, scoped device and account, source and revision, coverage reason, evidence class, owner correction and tag references. Cut at every transition, grant boundary, midnight and applicable direction change. Calculate elapsed seconds before rounding. Union exact duplicates. Prefer a current owner correction. For genuinely simultaneous work ask for the main activity or a split. A laptop and phone do not create two hours in one hour. Where an overlap is unresolved, count the duration once as unknown and explain the overlap. Enable totals only after all C02 pages for the window have been verified. A complete read can still contain known observation gaps. A new manual entry cannot unmask a private source.

| Dimension | Example for the same 40 minutes | Ownership and correction |
|---|---|---|
| Activity | Reviewed captions with Ari | Visible activity and authorized markers from Capture. A detected app name alone cannot establish review. |
| Domain | Creativity, with Work as secondary | Use the owner’s selected domain list. The personal owner resolves semantic disputes. |
| Goal and project | Ship a clear first film, Friday launch, CUT-17 | Use a personal goal ID and a permitted project reference. The project receives no attention data. |
| Relationship | Ari, collaborator on this project | Choose the exact identity. A mention cannot establish that time was spent together. |
| Passion or curiosity | Learning visual storytelling | Show a proposed topic. The person decides if it is a passion, client research, both or neither. |
| Alignment | Supported my chosen creative direction | A separate human judgment linked to the direction that applied then. No tag implies alignment. |

Within each dimension choose one primary link, split by explicit weights summing to 100%, or leave the interval unallocated. These lenses are alternative breakdowns of one timeline. A “related time” filter can include secondary links and must label totals as overlapping. Example, 40 minutes split 75/25 between two projects produce 30 and 10 minutes. The relationship lens can still show 40. The global total stays 40.

Use C03’s stable matching and correction history. Offer **This moment**, **These selected moments**, and **Future matching work**. Preview affected rows and unknowns before bulk changes. A manual “No” wins on rescan. A rule about a folder cannot silently apply to all work with a person. Separate source correction, tag acceptance and alignment review.

- **C13.1** Replay a 90-minute overlapping phone and laptop edit, secondary relationship and two project weights. Every additive lens reconciles to the declared window including unallocated, excluded and unknown. Rounding never changes the underlying seconds. Compare a 23-hour and 25-hour local day.
- **C13.2** Switch sources for 20 seconds and return. Group one session visually while retaining the actual switch in the breakdown. Simulate an unchanged window, sleep, missed heartbeat and locked screen. Recover no unsupported duration.
- **C13.3** Change a namesake, split one block, reject a proposed passion and undo a folder rule. Verify precisely the affected minutes after restart, export, replay and withdrawal. Workspace search, team context and worker input receive zero private links.
- **C13.4** With goals, purchasing and deeper reflection disabled, reach the day, locate a gap, correct the activity and export permitted personal totals using keyboard and screen reader. Allow off-device activity without requiring a connected calendar.

<a name="work-c14"></a>

## C14 · Record purchases without watching checkout

[Track C14 on GitHub](https://github.com/futurepitcher/presence-capture/issues/55) · 4 acceptance checks

**Lead** Capture private records with the existing connector owner. **Timing** Two weeks after C07 and the read and withdrawal contract. Work independently of C13. Use a dedicated, local **Purchases** choice. Searching a file or opting into screen activity does not grant it. Never capture payment credentials, checkout screens, carts, bank sessions, account numbers, addresses, unrelated inbox text or private browser history for this feature.

1. **First release.** “I bought something” or choose a receipt file, order confirmation or selected invoice. Preview extracted merchant, item or plan, date, optional currency and amount, order state, recipient category and uncertainty. Support offline purchases and gifts. Let the owner confirm, split items, correct, discard or leave an unidentified purchase. A payment record can confirm a charge without confirming an item.
2. **Optional automation.** After a separately approved connector, monitor only a chosen receipt folder or a dedicated receipt label using the existing source owner. If that scope cannot be enforced, support selected documents only. Route authorized new receipts or settlement changes to a private review inbox. Produce candidates, coalesce likely duplicates and ask once per order. Keep any financial account connection separate.
3. **Evidence model.** Preserve one purchase ID with scoped order aliases, item lines, event time and currency in integer minor units. Track payment events, corrections, returns, partial refunds, subscription initiation versus renewal, replacement, gift and third-party reimbursement separately. Never add an order total to its line items or add unlike currencies. Keep original and net amounts visible. Shared account, marketplace, cancellation, duplicate statement and unclear vendor require review. A card repayment, transfer or free trial is not evidence of a new item.
4. **Reconciliation.** Exact provider account plus stable external ID or confirmed pending-to-posted reference updates the same event. Partial captures may settle in several parts. Use merchant, time, item and amount only to propose a link. Keep two identical orders possible. On missing pages, removal or unknown status, hold affected totals. Use source revisions, the existing cursor and the read and withdrawal contract invalidation. When the person corrects the match, rebuild the journey and every local comparison.

**Retention.** Parse locally and discard the working receipt bytes after review. Preserve the separate original in its source. Apply the eight-day maximum for derived content unless a shorter policy applies. The user may separately save a minimal reviewed purchase and their own reason locally for up to 42 days for follow-up. Show its expiry. Keep no raw receipt, exact URL or source text in the weekly summary. Renew only on a new choice. An export is a distinct action. On disconnect disable dependent lookups, forget derived entries and explain what independently authored notes remain. No result, merchant, amount, interest, spending inference or existence indicator is available to a team, meeting, generic agent or cloud model.

- **C14.1** Import the same receipt twice, followed by a linked pending and posted charge with a changed amount. Show one reviewed order, one settled amount and a trace of the discrepancy. A disappeared authorization adds no purchase. Same-price unrelated orders stay separate.
- **C14.2** Process a $79 purchase, $20 partial refund and a remaining $59 return in USD. Show original $79, then net $59, then net $0. No extra buying decisions. Keep a renewal, two-line invoice, gift, reimbursement and other currency distinct.
- **C14.3** With permission denied, make no purchase reads. With one label enabled, admit only selected receipts. Test removal while parsing and after restore. No raw receipt fragments, payment details, private titles or financial totals in logs, worker packets, shared views or analytics.
- **C14.4** Correct a mistaken match, disconnect a source and forget the purchase. Recompute examples, aggregates and delayed questions. A separate personal note persists only when expressly authored and kept independently. A missing receipt never creates a “did not buy” event.

<a name="work-c15"></a>

## C15 · Reconstruct the lead-up and the expected value

[Track C15 on GitHub](https://github.com/futurepitcher/presence-capture/issues/59) · 4 acceptance checks

**Lead** Private review and design. **Timing** Weeks 3–4 after C13 and C14. Start with one product decision, one alternative and one follow-up. A local review can combine only sources specifically selected for this purpose. Reusing earlier observed activity requires its own permission and current retention.

| Moment | What to show | What the user can correct |
|---|---|---|
| Before discovery | “I want a more consistent opening shot.” | Attribute only to an authored goal or recollection. Include a real constraint or the choice to do nothing. |
| Encounter | A permitted reference, demonstration, recommendation or prior project problem. | Select related moments, add an offline event or remove a coincidence. Collapse repeated page refreshes. |
| Offer | A $79 lighting kit promises “studio light in ten minutes.” | Save a permitted short excerpt or paraphrase, source and date. Separate the seller’s promise, price and terms from the buyer’s expectation. |
| Decision | A countdown, a friend's advice and the option to borrow. | Ask “What mattered most at that moment?” before revealing candidate explanations. Allow several reasons, none, unknown or private free text. |
| Outcome | Confirmed purchase, passed, postponed, borrowed, returned or unresolved. | Link only the reviewed order. Record whether the person had intended to buy beforehand. Keep auto-renewals out of deliberate choice comparisons. |
| Later value | “I wanted to set up in ten minutes. How did the first shoot go?” | At a chosen next use, day 7 or day 30, record actual use, claimed benefit, effort, downsides, alternative and whether they would choose it again. Unknown stays open. |

Start from the confirmed decision time and look backward only within a chosen, available interval, initially seven days. Match by selected item identity or an explicitly reviewed relationship. Distinguish order time from settlement. A later review cannot cause an earlier purchase. Keep the earlier search, rejected options and confidence in each link. Let the person tell a longer story manually after records expire. Never reconstruct missing observations.

**The value proposition has three authors.** The seller made a claim. The person expected a benefit. Later experience supplied evidence. Preserve each version. Offer practical outcomes like saving setup time, experiential ones like delight or creative freedom, social ones like a recommendation, and the person's own words. Do not assign a motive from product category. A gift can express care. A well-used tool can still disappoint. A return can be the right outcome.

**How to study a possible trigger.** Select a cue and a comparison class in advance, for example deadline language in discretionary purchases of creative gear. Use one reviewed opportunity per distinct choice. Record cue present, explicitly absent or unknown. Compare confirmed purchases divided by reviewed buy-or-pass opportunities with the cue against the same ratio without it. Report the eligible count, missing outcomes, unknown cue status, other reasons and alternative explanations including urgency, price and prior plans. No automatic sample taken only from purchases. The user can include a matched non-purchase during normal browsing with a private marker. Remove refunds from net spend while keeping the initial decision in the choice history.

A descriptive example is “You bought on three of five reviewed occasions with a countdown and two of five without it. Two of those three purchases were already planned.” For this proposed comparison require at least five known opportunities per group on multiple dates and disclose selection bias. With less evidence show individual stories only. It is a question about a small selected set. No causal effect, impulse label, predicted vulnerability or targeting. Do not transfer purchases or infer causes from this comparison. Let the user separately choose a reversible experiment, such as comparing a borrowing option next time, or leave the pattern alone.

- **C15.1** Given three related moments, two unrelated occurrences, a merchant name collision, an offline suggestion and a later review, show only reviewed predecessors in order. A correction removes dependent claims and rebuilds the chronology.
- **C15.2** Retain the offer, expected benefit, chosen reason and actual outcome separately after a product return. A later outcome never retroactively supplies an earlier motive. Dismissing a follow-up survives restart.
- **C15.3** On a ten-choice fixture reproduce 3/5 and 2/5. Add a renewal, a postponed choice, an unknown cue and a missing outcome. They do not enter either denominator. Remove one valid comparison. Suppress the contrast once a group falls below five.
- **C15.4** Reclassify the purchase as a gift or a team expense. Re-evaluate its cohort without revealing the purchase to recipients. Confirm every buy, pass, refund and trigger label leaves both core measurements unchanged unless separately qualifying evidence is reviewed.

<a name="work-c17"></a>

## C17 · Make weekly review useful even when scores are withheld

[Track C17 on GitHub](https://github.com/futurepitcher/presence-capture/issues/61) · 3 acceptance checks

**Lead** Product and Capture. **Timing** Weeks 5–6 after C09, C13 and C15 for the standalone experience. The time-only page ships separately after C13. A live alignment section needs separate approval. Test its frame with fictional inputs first.

Start with “Where did my time go?” Show a seven-day strip and three filters for what, who and why. Summarize the largest unassigned blocks, a planned versus actual example when invited, and one question the owner chose. Show evidence for and against the proposed story. Let the person correct several selected intervals at once. Where receipts are off, the page contains no financial hint or enrollment nudge. Across C09, C15 and C19 reuse the single existing daily suggestion allowance. No additional prompts at checkout, in the middle of a meeting or during a focus session.

Follow with “What did I actually do about it?” Pair a direction with time and concrete outcomes through stable links. A week with little recorded activity may still contain an important offline action. A week of preparation can be appropriate when no outcome is due. Do not turn one into a criticism of the other. Offer a bookmark, a small trial through C10, a revision to an existing receiving tool commitment after separate approval, or no change. A selected receipt review remains in its own private space.

**Lifecycle.** Keep derived totals rebuildable and expire them with their inputs. The ordinary eight-day window and separately consented 42-day reviewed summaries in C07 still apply. For longer comparisons retain only eligible summary counts and original measurement version, coverage and invalidation references. Never average daily percentages. Use disjoint classified seconds and unique qualifying intention IDs, or withhold a roll-up if those cannot be deduplicated. A pending deletion suppresses the affected comparison before the next render.

- **C17.1** In airplane mode with only local activity enabled, inspect yesterday, correct a tag and decline coaching. The app shows permitted totals and gaps without fetching any external data. No purchase or alignment placeholder leaks hidden states.
- **C17.2** Review two days with very different denominators and one task linked to three meetings. A combined report uses unique interval lengths and counts the qualifying intention once. A missing lineage record blocks aggregation.
- **C17.3** A changed project rule, canceled purchase, corrected label and revoked source update only dependent material. Repeated dismissal remains silent. A declined experiment triggers no scheduled work.

<a name="work-c18"></a>

## C18 · Validate accuracy, burden and personal benefit

[Track C18 on GitHub](https://github.com/futurepitcher/presence-capture/issues/62) · 5 acceptance checks

**Lead** Research and independent QA. **Timing** Prepare now. Standalone work needs C17 and the consent and study protocol. Test linked measures separately after separate measurement approval. Keep these cohorts separate from C12, C20 and the founder pilot. All targets below are proposals.

1. **Before people.** Reconcile 120 hand-labelled timelines across three work contexts, crossed time zones, idle states, unchanged activity and multiple devices. Prepare 100 synthetic commerce histories including returns, duplicate receipts, renewals, changed totals and lookalike merchants. Record precision and recall for each automatic association. An explicit match by the user is a correction.
2. **Two-week crossover.** Recruit 18 adult Gen Z leads, six per role. Balance a simple chronological history and the tagged week in opposite orders. Each person checks two brief selected windows on four days against their own contemporaneous markers. Ask “Where did the work go? Which association was wrong? What did it miss?” Measure absolute time disagreement, coverage, correction minutes, unsupported attributions and whether a discovery changed a choice. Include at least one off-device activity. Do not export their source material.
3. **Purchase study.** Twelve separate volunteers, four per role, first use synthetic examples, then optionally review recent low-sensitivity choices already made. Obtain their account before showing candidate explanations. Compare a receipt alone with a receipt plus the reconstructed journey in balanced order. Seek one comparable pass. Invite day-7 reflection and day-30 only with separate retention consent. Never require or reward buying anything. Report refusals, unresolved cases and changed recollections.
4. **Linked comprehension.** After eligibility, twelve separate adults compare an outcome list with a version showing the authorized measures and gaps. Seed one insufficient case, one renegotiation and one deliberately protected break in fictional data. Ask them to predict exactly what changes after a correction. Record usefulness and perceived pressure privately. Keep the simpler view when it works just as well.

- **C18.1** Reconcile 100% of synthetic windows. Target median absolute error at most five minutes per independently checked hour and at least 90% precision on proposed primary links. Report unclassified minutes, recall and worst cases by context. Never drop hard cases to meet the target.
- **C18.2** Require zero false order merges, duplicate settled totals, invented item claims or positive purchase assertions from browsing. Target at least 90% of known matching pairs suggested for review. One unauthorized transfer or failed deletion stops the trial.
- **C18.3** At least 14/18 find and repair a mistaken activity unaided, 12/18 identify a specific useful difference versus plain history, and median review effort stays under five minutes a week. Count all starters and report unpaired outcomes.
- **C18.4** At least 10/12 distinguish a seller’s claim, their own reason and later benefit. At least 8/12 find the reconstructed path useful beyond the receipt. No participant is pressed to disclose spending or act on a cue. Missing examples remain unmeasured.
- **C18.5** For the separate linked study require 10/12 to interpret both denominators correctly and all 12 to recognize a deliberately withheld result. Any hidden scoring, unauthorized sharing or recurring pressure holds expansion. A lower score after a more honest correction can be a successful outcome.

**Rollback.** Disable measures, optional purchase sources, comparisons and suggestions independently. Invalidate affected derivatives and preserve authorized owner entries. Revert to ordinary timeline and manual bookmarks. If ending a study, verify cleanup of temporary summaries and record outstanding device acknowledgments. Other tools have no access to private measurements.
