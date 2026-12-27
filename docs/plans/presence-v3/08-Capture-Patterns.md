[Delivery index](README.md) · Proposal for review · Check current head before implementing

# 08 · Capture patterns and private reflection

**What keeps drawing me back? · Proposed extension C07–C12 · December 27, 2026**

**Further private work.** [C13–C18](09-Capture-Alignment.md) add a time breakdown and a separately authorized receipt or manual journal. Checkout stays excluded from passive capture. [C19–C20](12-Mirror-Research.md) reuse this review, consent and prompt budget.

[Capture foundation](02-Capture.md) · [Local review examples](Examples.md)

A founder making a launch film keeps returning to a shop that sells old cameras. They are collecting references for the light in the photographs. They love cutting the opening sequence, lose track of time choosing music and keep moving the sponsor email. Two delays came from waiting for approval. On the third occasion they had everything they needed but felt unsure how to ask for more time.

**The product should help this person discover what they want more of, where they get stuck and what they want to leave alone.** The shop, the editing app and the sent folder cannot answer those questions by themselves. Start with a particular moment. Let the person supply the meaning, compare it with another moment and decide whether anything should change. A favorite way to zone out can be worth protecting.

### What research changes about the design

| Primary research | Product decision |
|---|---|
| [Epstein and colleagues studied how people start, lapse and resume tracking](https://courses.cs.washington.edu/courses/cse440/20wi/assets/readings/PersonalInformatics-Epstein2015.pdf). | Let people follow one question for a week, leave and start again without a backlog. Curiosity alone is sufficient. |
| [Mark and colleagues paired activity logs with reports from 32 information workers over five days](https://www.microsoft.com/en-us/research/publication/bored-tuesdays-and-focused-afternoons-the-rhythm-of-attention-and-online-activity-in-the-workplace/). They found that focus could coexist with stress. | Ask about absorption, enjoyment, difficulty and the experience afterward separately. Never rank favorite tasks by uninterrupted minutes. |
| [Two online shopping studies examined both experiential and practical motivations](https://www.sciencedirect.com/science/article/pii/S0022435901000562). | Offer inspiration, recreation, comparing options and doing a job as possible reasons. Ask about a purchase only if the person chose that question. |
| [An experience-sampling study of academic delay](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2021.695927/full) followed intentions and later task appraisals. | Collect the intended opportunity and the person's later account before exploring a postponement. Check changed priorities and external blockers first. |
| [The one sec experiments](https://doi.org/10.1073/pnas.2213114120) tested a choice to disengage. [A randomized field experiment with 112 phone users](https://doi.org/10.1089/cyber.2022.0027) found no immediate well-being or academic benefit from reduced screen time. | Give the person a genuine option to continue. Measure whether the break restored them or the chosen task got easier. Screen minutes cannot establish benefit. |

These studies motivate tests. They do not establish which activities help a particular founder, operator or creator. The thresholds below are proposed engineering and research decisions. No interviews, measured effects or behavioral classifications are claimed.

<a name="work-c07"></a>

## C07 · Let the owner choose one private question

[Track C07 on GitHub](https://github.com/futurepitcher/presence-capture/issues/53) · 4 acceptance checks

**Capture privacy and storage · After C02, C03 and C05 · First implementation week.** Design and test refusal, expiry and removal on invented data immediately. Preserve the open-source app’s offline operation without an account, paid model or a separate runtime.

Open **Explore my week** from the local history. Show an invented session before asking for access. Offer **What caught my eye?**, **What work do I enjoy?**, **Where did I get stuck?**, **How do I unwind?**, a blank question and **Leave this off**. Explain the minimum detail each choice needs. App names allow app-level counts. A personally named marker can describe an activity without any screen text. Leave topics, browsing and longer retention off by default.

**Choose the scope.** Select two allowed sources or manual markers, a start and end, the level of detail and a deletion date. Require a separate choice to use earlier eligible observations. Permission to search for a document never enrolls it in reflection. Exclude private browsing, credentials, checkout, personal messages, meeting windows and sensitive contexts. Where an adapter cannot establish that a browser surface is allowed, use a manual category marker. Collect no payment, cart, keystroke, cursor, gaze, raw URL, audio or browsing-history feed for this feature.

**Keep two clocks visible.** C01 proposes eight days of local content, with shorter options. End a review grant at the earlier of scope expiry and seven days unless renewed. By default derived content expires with its earliest dependency. For comparisons across weeks, offer a separate, prospective, local-only choice to retain a reviewed summary for up to 42 days. Preview each field, expiry and purpose. Keep only coarse activity, week, coverage, counts and selected labels, with opaque dependency references for deletion. Never extend raw retention. Explain that the original may disappear first. An expired original cannot support a fresh detailed claim. Treat a separately retained summary as evidence only of what the person reviewed. Withdrawal of its original authorization invalidates it.

Extend [the grant-aware read path](https://github.com/futurepitcher/presence-capture/blob/208b75c979ed2ba59cec87902a09511370d7974f/packages/daemon/Sources/CaptureStore/ReadPath.swift#L159-L310) and [withdrawal handling](https://github.com/futurepitcher/presence-capture/blob/208b75c979ed2ba59cec87902a09511370d7974f/docs/revocation.md#L13-L75). Keep this purpose outside generic search tools and application connectors. No employer or administrator dashboard, remote enablement, telemetry, team aggregate, ad targeting, agent selection, project ranking or training feed. Exclude even the existence of a label from shared counts and diagnostics.

- **C07.1** Decline on first use, refuse an expansion and repeat after upgrade. Ordinary bookmarks and permitted search still work. Zero behavioral rows, prompts or derived indexes appear without opt-in.
- **C07.2** Put distinct fictional markers in two browser profiles, a private window, a checkout and a blocked tab. Switch foreground and account during capture. Require zero prohibited data in samples, summaries, caches, logs, network traffic or connector responses.
- **C07.3** Advance a controlled clock through each retention boundary. Test explicit Forget, source withdrawal and shorter retention separately. Invalidate dependent summaries immediately even when raw content has already expired. Restore an older backup and verify no resurrection. Show pending physical cleanup and any backup limits honestly.
- **C07.4** **Pause** ends collection. **Stop exploring** ends this use and cancels pending work. **Forget this topic** removes the selected history of reflections. **Exclude source** controls future admission. Preview each effect and offer combined removal. Verify all four with keyboard and VoiceOver.

<a name="work-c08"></a>

## C08 · Reconstruct episodes without guessing intent

[Track C08 on GitHub](https://github.com/futurepitcher/presence-capture/issues/54) · 4 acceptance checks

**Capture data and native runtime · After C07 · Weeks 2–3.** Reuse C02 paging and C03’s deterministic transforms. Extend [the proposed work format](https://github.com/futurepitcher/presence-capture/blob/b681a3dd70ce2356f9bdc863896490f7a73e5ecf/packages/work/FORMAT.md#L25-L118) inside Capture. Keep the existing reference runner and native bundle on identical fictional inputs. Evaluate [topic generation](https://github.com/futurepitcher/presence-capture/pull/36) independently against owner-named topics. The first release needs no model.

**Build one timeline.** Order authorized observations by occurrence time and stable sequence. Deduplicate source ID and revision. Group adjacent evidence for the same account, document or chosen activity. Preserve the source, scope generation, local offset, sample type, first and last supported points, gaps and rule version. Bound every read to the authorized week. Recompute affected groups after correction, keeping the prior revision out of totals.

For the first fixture, count elapsed time only between eligible foreground observations no more than 60 seconds apart with continuous coverage. A single point earns no duration. Split on focus change, pause, lock, idle, account change, source replacement or permission loss. Missing samples leave an unknown interval. Aggregate the union of intervals across labels. An unchanged window, render queue or autoplay stream can be visible while nobody attends to it. Describe visibility precisely.

**Distinguish a return from a reload.** Require a new eligible interaction, such as a reviewed marker or explicit selection, after intervening activity or a separate session. Deduplicate refreshes, repeated frames and restored tabs. Show a sequence such as “Compared lenses → edited opening → returned to lenses.” Label unknown transitions. A selected passage can support a topic suggestion. Only a person can say what drew their eye.

- **C08.1** Replay 120 fictional sequences, 20 each for sustained work, quick switching, intentional returns, autoplay or idle, missing data and revoked or excluded sources. Require identical IDs, boundaries, omissions and totals in both runners. Publish expected results and the rule version.
- **C08.2** Replay the same 20-minute edit with a second project tag, a refresh burst, a hidden video and a five-minute lock. Count no overlap twice, no lock time and zero deliberate video returns. Show the interruption and the two supported spans.
- **C08.3** On a held-out set of 60 owner-marked intervals across visual, text and bilingual work, target at least 90% precision and 80% recall for observed returns. Match each reference once within one minute. Report raw counts, missed returns and abstentions. Compare 30-, 60- and 120-second gaps on development data only.
- **C08.4** Recheck C02’s seven-day resource and exclusion limits with reflection enabled. On incomplete paging, inconsistent identity or revocation, suppress unreliable totals and show the valid remaining history or an explicit gap.

<a name="work-c09"></a>

## C09 · Let people describe the moments that mattered

[Track C09 on GitHub](https://github.com/futurepitcher/presence-capture/issues/56) · 4 acceptance checks

**Capture design and research · After C08 · Weeks 3–4.** Add a local **Review** action beside any eligible episode. Use one optional question at a time. Start with “What was happening here?” Accept free wording, multiple labels, **Something else**, **Unsure** and **Skip**. Ask about a specific part of work, such as shaping the first ten seconds of a film, before grouping it under editing.

Offer a second question only when requested. “How absorbed were you?” and “Did you enjoy it?” have separate five-point scales and a skip option. For a break ask “How did you feel afterward?” Allow restored, unchanged, drained or mixed. A person can love a short exchange, dislike a long focused session and want more time for a hobby they rarely open. Never fill an unanswered field from similar episodes.

### Questions the weekly review can answer

| Question | Evidence shown in standalone Capture | Counterexample or correction |
|---|---|---|
| What catches my attention? | List chosen highlights, repeated selections and the next activity. Ask which detail mattered, such as lighting, pricing or an unusual phrase. | A recommendation appeared automatically. A person looked once and remembered it for days. Preserve a single marked moment. |
| What keeps me curious? | Group reviewed examples by the person’s topic across media. Show “three visits, two saved references, one sketch” when each is evidenced. | Repeated client research can feel like a chore. Only the owner can name an interest or passion. No automatic escalation from frequency. |
| What do I browse without buying? | Show entries the person explicitly marked **Just looking, no purchase**. Distinguish collecting ideas, comparing, buying later, buying elsewhere and unknown outcome. | Absence of checkout supplies no purchase evidence. One session may inspire a design and lead to a later purchase. Allow updating the outcome without erasing the inspiration. |
| Where do I like to zone out? | Compare breaks the person marked as chosen, accidental or mixed. Show their own recovery labels and favorites, including manual offline breaks. | Autoplay, background music and a shared device can inflate duration. Keep wanted rest separate from staying longer than intended. |
| What work do I love or get absorbed in? | Compare the person's labels by subtask, such as interviewing customers, editing voices, subtitling or sending invoices. Show counts alongside ratings and exceptions. | A deadline can hold attention through an unpleasant task. A short brainstorm can be the best part of a day. |
| Where do I get caught up or put something off? | Show recurring transitions, attempts and explicit “I postponed this” labels. Ask whether the next step was unclear, blocked, deprioritized or deliberately delayed. | Waiting for a signature, doing work offline, delegation and a changed deadline invalidate an avoidance story. Missing activity alone proves nothing. |

**Weekly page.** Start with one owner-selected question. Present a seven-day strip with visible gaps, one example, an exception where available and **See all eligible moments**. The detail view shows **Observed**, **You said**, **Missing context** and **Correct**. Include unlabelled moments in the denominator. Show “Of five lighting references, you marked two as personal and one as paid research. Two are still unlabelled.” Let the person open just the two they chose for themselves. Use a small, keyboard-navigable sequence of moments with a text alternative. Show first appearance, later return and any deliberately linked creation. A gap in the sequence stays visible. Avoid connecting a later sketch to a camera photograph until the person confirms the link. Keep labels private and local. A person can choose **Just this time**, split a topic, combine selected examples, reverse a match or suppress a question. Never infer personality, addiction, diagnosis, financial circumstances or sensitive identity.

- **C09.1** A single episode supports inspection. Require three distinct qualifying episodes over two dates before surfacing an unsolicited grouping within the opened review. Count at most one return per activity per uninterrupted session. Show raw counts and date range. With fewer examples allow manual browsing only.
- **C09.2** To compare two subtasks require at least three answered episodes per subtask across two days each and disclose unanswered counts. Always show conflicting ratings. No comparison with other users. No ranking of unreviewed activities.
- **C09.3** Test every row with supportive, contradictory and absent evidence. Require zero invented purchases, non-purchases, passions, favorites, procrastination or enjoyment. Change one label and verify all totals, exceptions and available suggestions after restart.
- **C09.4** Include review questions within C03’s existing ceiling of three unresolved suggestions per day. No interrupts, badges, streaks or catch-up prompts. Dismiss once and verify silence through rescan and restart.

<a name="work-c10"></a>

## C10 · Offer one activity-specific experiment

[Track C10 on GitHub](https://github.com/futurepitcher/presence-capture/issues/58) · 3 acceptance checks

**Capture experience · After C09 · Week 5.** Keep the default outcome **Leave this as it is**. Where a person asks to try something, let them choose an activity, a local cue, their own action, the sign it helped and an end date within the current grant. Show a preview, then require **Try once**. The action appears only when the person opens the corresponding review or bookmark. Never interrupt another application.

| Their observation | Optional action | What to ask afterward |
|---|---|---|
| “I love the lighting in those camera listings.” | At the next voluntary return, reopen one permitted reference and show “Try one lighting sketch.” | “Did the sketch teach you something?” |
| “I get absorbed polishing the first cut.” | Pin the exact scene and a personally chosen stopping point. Offer **Keep going**, **Mark my place** or **Done**. | “Did you get the part you cared about?” |
| “Short comedy clips help me reset.” | Keep the break untouched or offer a return bookmark when they choose to finish. | “Did you feel restored? Would you choose this break again?” |
| “I put off sponsor emails when the ask is unclear.” | At the next manual review, display the person's own first sentence or one missing question. | “Did this make starting easier? Was the real blocker elsewhere?” |

- **C10.1** Run every example with continue, decline, expired permission and changed source. No app blocking, timed pressure, shopping suggestion, purchase, outbound message, scheduled task or silent grant. A dismissed cue stays dismissed.
- **C10.2** Allow one local experiment at a time. Keep only the selected bookmark, wording, expiry and voluntary response. No background monitoring of compliance. An unanswered outcome stays unknown.
- **C10.3** Prove this case with a fictional receiving tool. Live handoff waits for a separate recipient review and never gates standalone C12. When a linked user wants a durable life experiment, require a separate, reviewed handoff to receiving tool after an independent recipient review. Retire the local cue before enabling the accepted trial. If the owner is unavailable, leave the transition pending without a second active experiment.

<a name="work-c12"></a>

## C12 · Find out whether the reflection helps over time

[Track C12 on GitHub](https://github.com/futurepitcher/presence-capture/issues/60) · 4 acceptance checks

**Independent research and QA · After C04, the consent and study protocol and C10 for standalone · Separate linked study after an independent recipient review.** Recruit 18 consenting adult Gen Z Mac owners, six each primarily founding, operating and creating. Keep these participants separate from existing studies. Include mixed-language, visual and offline work. Pay for study time regardless of use. Never require a sensitive disclosure or an employer’s participation.

**Week 1.** Use sample data to test permission, correction and deletion. Let each person choose one real question. Privately label a random sample of up to ten eligible moments before seeing groupings, including short, long, ungrouped and ambiguous episodes. Record how many could be assessed and what was missing. Repeat weekly. Keep a voluntary end-of-activity response separate from retrospective judgment.

**Weeks 2–3.** Assign nine to plain chronological history then guided review, nine in reverse order, balanced within each role. Keep observation scope, marking tools and voluntary access equal. Use distinct weeks. Before each review ask what they remember. Afterward ask for one specific discovery, a counterexample, what they would keep or change and how confident they are. Compare first-period results separately for learning effects.

**Weeks 4–6.** Offer one optional experiment. Compare the next two comparable, owner-initiated opportunities with and without the cue in randomized order where accepted. Ask about the chosen outcome, unwanted interruption and effort. Leave the final week free of study prompts. At exit verify a concrete consequence, including deliberately protecting rest. Distinguish invited from spontaneous returns.

- **C12.1** All exposed participants must explain scope, stop use and remove a sample unaided before real collection. Any prohibited capture, transfer, inaccessible deletion or pressure to continue stops exposure. Collect only voluntarily reviewed counts and coarse responses with a deletion date.
- **C12.2** Require at least 15 paired reviews. Target 12 of 18 starters identifying a specific accurate discovery and 10 preferring guided review to history. Require at least 90% owner-confirmed factual groupings over 100 reviewed groups. Report coverage, disagreement, abstention, corrections, attrition and burden by condition. Missing data cannot satisfy a threshold.
- **C12.3** Target nine of 18 returning unprompted in the final week and eight describing a concrete benefit. Require at least ten comparable experiment pairs and seven favorable paired outcomes before expanding cues. Report harms and order effects. Preserve history alone if it performs as well.
- **C12.4** For linked Patterns recruit 12 new volunteers for six weeks, with separate longer-retention consent. After eligibility compare two matched topics that independently pass a separate consent and evidence review. Show a plain owner-labelled summary for one topic and a private interpretation for the other. Randomize which topic receives each treatment and balance order. Require ten to distinguish observation from inference and disable it unaided, nine to rate the interpretation useful at least 4/5 and zero unsupported consequential claims. Hold if coverage is insufficient. Repeat with new participants before making broader claims.
