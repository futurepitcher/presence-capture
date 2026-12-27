[Delivery index](README.md) · Proposal for review · Check current head before implementing

# 02 · Presence Capture

**Product requirements · 27 December 2026 · Proposed delivery plan**  
**Accountable maintainer** · Capture for Mac, with independent review from QA, research and the receiving product.

**Standalone first.** People retain control of their history, choices and corrections. Sharing a folder cannot give a reader access to its author’s activity.

**Time, choices and alignment.** Continue with [time and spending](09-Capture-Alignment.md) for the untagged day, optional purchase journal and reviewed measurements, and [eight research questions](12-Mirror-Research.md) for the next personal studies.

An adult Gen Z founder returns after a call. Two windows contain files called “Final.” The founder wants the spreadsheet that failed to import, the last relevant change and a way to dismiss the export file. An operator needs the right vendor quote. A creator needs the cut a client actually reviewed. **Success means recovering the right source, understanding the evidence and deciding what to do next.** Allow the person to get there with a manual bookmark. Keep automation only where it improves that outcome.

Build an open-source, local Mac app that works without a Presence account, developer tools, a paid model or a network connection. Start with two chosen sources for twenty minutes. Keep the local record searchable, explain every suggested association and make withdrawal available from every result. The user can always leave a source unclassified.

For private self-observation, continue with [curiosity, absorption and avoidance](08-Capture-Patterns.md). C07–C12 extend the same observations and exclusions. Behavioral review requires a separate choice. [Try the fictional weekly review](Examples.md).

### Delivery boundaries

Capture owns the local observation and its lifecycle. A reader may display only a permitted view. Use a disposable reader to verify refusal, correction and removal. A permitted excerpt cannot prove authorship, intent, completion or delivery. Keep meeting audio out of this workflow.

Design, adapter stubs, correction screens, replay tests and recruitment materials can begin together. Timing below is relative to staffing. A failed gate holds its dependents while work on synthetic data continues. All thresholds are proposed release decisions.

<a name="work-c01"></a>

## C01 · Prove a signed install and a visible stop

[Track C01 on GitHub](https://github.com/futurepitcher/presence-capture/issues/48) · 4 acceptance checks

**Capture and QA · Days 1–5 after the build pin.** Pin one isolated Apple silicon test profile, macOS version, source revision, bundle, helper versions, store schema, flags and recovery reader. Start from [public main at 208b75c](https://github.com/futurepitcher/presence-capture/tree/208b75c979ed2ba59cec87902a09511370d7974f). Its README offered downloads while the release list was empty at review. Correct that claim now. Use the signed internal route in `RELEASING.md` before any field session. Leave release publication to C05.

### First use and interruptions

Extend `packages/daemon/Sources/PresenceCapture/Onboarding.swift`, `main.swift` and [ScreenCapturer.swift](https://github.com/futurepitcher/presence-capture/blob/208b75c979ed2ba59cec87902a09511370d7974f/packages/daemon/Sources/PresenceCapture/ScreenCapturer.swift#L65-L149). Show an invented day before asking for system permissions. Offer **Try with sample files**, **Choose apps or windows** and **Save a bookmark**. Let the person choose an app or a particular window, permitted detail and expiry. Explain whether another window in the app can appear. Preview one permitted sample locally, discard it, then ask to start.

The proposed default is app names only. Offer selected text and visible text independently. A failed selection read must never broaden to full-window OCR. Allow transient OCR only for approved visible text. Keep audio, clipboard monitoring, email, messages, visual descriptions and background plugins off. Apply the narrowest scope before reading and again before committing. Reject a changed window identity. Treat a screen as untrusted data throughout.

| Menu state | Behavior |
|---|---|
| Recording | Show source count, detail, remaining time, Pause, Stop and Forget. Make controls available by keyboard and VoiceOver. |
| Paused or access lost | Cancel pending extraction, show a gap and require explicit resume with a current scope. Expiry keeps running. |
| Stopped or expired | Invalidate this session's pending work. A new session requires a new start. Explain that previous history remains until expiry or deletion. |
| Cleanup pending | Block reads immediately and report physical cleanup separately. Give retry and an accessible support path. |

Propose eight days of local content retention for the seven-day test, with a shorter option and immediate Forget. Show exactly which event metadata remains. Omit descriptive URL paths from the trial store until the C05 migration is qualified. Follow [revocation semantics](https://github.com/futurepitcher/presence-capture/blob/208b75c979ed2ba59cec87902a09511370d7974f/docs/revocation.md#L13-L75). Include **Exclude next time** separately from deletion.

- **C01.1** Install, launch offline, deny access, save a bookmark and uninstall on a fresh Mac without a terminal. Repeat with permissions granted and verify the signed helper and release manifest.
- **C01.2** Place distinct sample text in two windows of one app. Select one, switch, close and reopen it, then switch accounts. Find zero disallowed samples in storage, search, previews, exports and diagnostics.
- **C01.3** Interrupt before extraction and before commit using Pause, Stop, sleep, lock, exclusion, permission loss and forced quit. Verify zero late samples and no automatic restart after Stop.
- **C01.4** Simulate a failed cleanup and a restart. The interval disappears from reads immediately, the pending indicator survives, and a successful retry clears it. Verify the same outcome with keyboard navigation alone.

<a name="work-c02"></a>

## C02 · Measure a week of operation and prove complete reads

[Track C02 on GitHub](https://github.com/futurepitcher/presence-capture/issues/49) · 4 acceptance checks

**Capture maintainer · Start after C01, allow seven uninterrupted days per candidate.** Review [PR 37](https://github.com/futurepitcher/presence-capture/pull/37) first for paging and app limits. Review PR 38 for exclusions and PR 39 for recall independently. Use PR 40 at `dae5bb4` as a comparison build, then close the combined trial. Evaluate PR 34's video pause separately. A content heuristic can never replace an explicit exclusion.

### One read path

Preserve `CaptureStore/Gate.swift`, [ReadPath.swift](https://github.com/futurepitcher/presence-capture/blob/208b75c979ed2ba59cec87902a09511370d7974f/packages/daemon/Sources/CaptureStore/ReadPath.swift#L159-L310), `CaptureRecall/Recall.swift` and the reference implementation under `packages/mcp`. All clients read through the existing grant boundary. Fix [the draft reader](https://github.com/futurepitcher/presence-capture/blob/b681a3dd70ce2356f9bdc863896490f7a73e5ecf/packages/work/src/reader.js#L29-L43) before trusting a complete day. A server can cap a page below the requested 100.

Use the existing timeline call with an explicit completion indication and continuation bound to the query, authorized view and initial upper sequence. Preserve ordering across equal timestamps. Deduplicate observation IDs. Recheck permission per page. Stop on a repeated cursor, expired grant or inconsistent revision. Suppress partial answers after withdrawal. Otherwise label unverifiable coverage **Some history is missing** and disable totals and claims of absence. A later read may pick up newer samples.

### Evidence to collect

Adapt `scripts/soak.mjs` from the trial branch. Record app and helper CPU, resident memory, net store growth, actual versus eligible intervals, extraction failures, pause reasons, restart time and battery change with capture off and on under matched activity. Separate active, idle, sleeping and excluded time. Record model, hardware, OS, build and enabled modes. Keep titles and text outside the report.

- **C02.1** Replay 237 eligible observations including over 100 with the same timestamp through native and reference servers at caps of 12 and 100. Both return the same authorized IDs once, retain new arrivals for the next read and detect a legacy short page.
- **C02.2** Revoke during page two, interrupt the process and restore offline. No partial words remain visible. Repeat after a valid reconnect and reconcile every gap with a reason.
- **C02.3** Complete seven days with no unexplained sampling gaps, silent restart or leaked exclusion. Hold expansion above the 250 MiB app memory budget or 1,024 MiB projected monthly growth. Report peaks, the projection method, battery differences and helper costs separately.
- **C02.4** Reproduce the [existing evaluation](https://github.com/futurepitcher/presence-capture/blob/208b75c979ed2ba59cec87902a09511370d7974f/docs/benchmarks.md#L3-L51) with at least 40 of 50 answers in the first five hits and warm search p95 below 300 ms during writes. Preserve cold latency and paraphrase misses. Compare query expansion separately before changing ranking.

<a name="work-c03"></a>

## C03 · Explain and correct multi-project tags

[Track C03 on GitHub](https://github.com/futurepitcher/presence-capture/issues/50) · 4 acceptance checks

**Data and design · Weeks 2–3 after C01 and the shared example agreement, alongside C02.** Review [PR 41 through PR 47](https://github.com/futurepitcher/presence-capture/pull/47) in order. Keep document changes, matching, context, activity suggestions, multiple links, descriptive facts and cross-app projection independently testable. Exclude message analysis and inferred commitments from this release.

### Implementation

Reuse `packages/work/src/changes.js`, `record.js`, `links.js`, `five.js` and `request.js`. The [work package](https://github.com/futurepitcher/presence-capture/blob/b681a3dd70ce2356f9bdc863896490f7a73e5ecf/packages/work/README.md) is a Node prototype. Separate its deterministic transforms from filesystem access, clocks, identifier generation and child processes. Prove a build-time bundle of those transforms in a local JavaScriptCore context, with native host functions for approved operations. Keep the existing command as a reference runner. If parity or cancellation fails, ship manual evidence review only and hold automatic tagging. Reader integrations require separate qualification. Maintain one matcher.

Keep `presence.work` and `presence.map` internal to Capture’s adapter. Derive a record in memory over at most seven authorized days per request. Retain observation IDs and revisions, device origin, extraction type, source range, observed time and gaps. Distinguish when a file appeared from when it was created. Coalesce unchanged views. End an interval at a pause, lock, context change or prolonged silence. Count overlapping minutes once overall.

Rank explicit choices first. Prefer a taught subfolder over its parent. An unambiguous project name can support a direct match. Nearby activity and shared words support tentative suggestions only. Show a person's role as unknown until confirmed. For a task linked to two projects, show both, then traverse the supplied goal, Space or life area on demand. Keep skills and curiosities optional. Limit daily review to three unresolved suggestions. Ask nothing during focused work.

| Question on the result | Required behavior |
|---|---|
| What changed? | Show a short permitted before-and-after excerpt with source and uncertainty. For a design canvas offer a manual marker or approved export name. Never infer successful publication. |
| Why this project? | Display explicit choice, named folder rule, matching name or nearby work as distinct reasons. An ambiguous name earns a suggestion or an abstention. Distinguish OCR confidence from project confidence. |
| How do I fix it? | Default to **Just this item**. Offer **Also belongs to**, **Wrong project**, **Keep general** and **Undo**. Preview examples and exceptions before a future folder rule. Applying it to past work requires separate confirmation. |
| Where do I return? | Open only a verified source in the right account. If moved or ambiguous, ask the person to locate it. Show the owner's last confirmed decision above proposed evidence when available. |

In standalone mode allow local labels and evidence-specific suppression rules. A supplied map is read-only. In linked mode send correction intent to the personal owner once and consume its latest approved revision. Suppress a rejected suggestion immediately while awaiting acknowledgment. Keep a contested edit visible. Resolve a withdrawn rejection to unknown until fresh evidence arrives. Never write a second project tree or address book.

- **C03.1** Against two “Final” files, two accounts, a namesake and an untitled window, show zero automatic identity merges. Flag unstable IDs as temporary. Keep an unknown visible without forcing a tag.
- **C03.2** Reject one association, preserve a second, replay older input, rebuild indexes and restart. The rejection persists. Undo permits a fresh suggestion without restoring an obsolete one. A human choice remains distinct from a rule match.
- **C03.3** On the shared Friday example, a newer export file leaves the founder's import check intact. A corrected mention of Sam invalidates the unsupported interpretation. No task, deadline, person or Space is created.
- **C03.4** Compare native and reference outputs for every supported fixture. Verify equal evidence, omissions and overlap totals. On 120 held-out questions balanced by role, require 102 correct top-five answers including at least 45 of 60 paraphrases. Report visual-only, English, Spanish and mixed-language misses separately.

<a name="work-c04"></a>

## C04 · Test whether people find the right work faster

[Track C04 on GitHub](https://github.com/futurepitcher/presence-capture/issues/51) · 4 acceptance checks

**Research · After C02, C03 and the consent and study protocol.** Activate this study once returning to a decision is valuable and finding the source remains a documented obstacle. Recruit twelve different consenting adult Gen Z Mac users, four founders, four operators and four creators. Each has two active projects and a deadline inside seven days. Include nontechnical participants, bilingual documents and visual work.

### Study protocol

1. Explain the build, retention, research access, withdrawal and manual alternative. Rehearse a refusal and a deletion. Record time from first launch to a useful result using sample files. Ask the participant to explain access, stop and delete an interval.
2. Ask them to work for twenty minutes with two selected sources. Prepare comparable tasks for ordinary tools, an authored decision with a manual bookmark and that same treatment plus Capture. Balance order across the six permutations, two participants each. Use different matched files and record the expected project and next move privately before each attempt.
3. Compare return after one day and one week. Start the timer at the prompt and stop at the independently confirmed right file and next move. Record failures, wrong-project openings, assistance, discomfort and facts restated. Keep prompted visits separate from spontaneous returns. No reminder earns voluntary credit.
4. Privately sample twenty eligible items per person over the week before revealing suggestions, including untagged items. Allow multiple correct labels. Record fewer available items honestly. Collect consented counts, durations and coarse errors only. Delete research notes on the agreed date.

- **C04.1** At least 10 of 12 reach the first useful result unaided in five minutes. All twelve can explain scope, stop and remove the sample. Log refusals separately. Any hidden transfer, prohibited sample or failed Stop ends exposure immediately.
- **C04.2** Require at least 95% correct high-confidence direct links, under 5% later correction among those links and suggestions on at least 70% of assignable items. Report counts, abstentions and secondary-link recall. Exclude inherited parent labels from direct-link credit.
- **C04.3** Against the authored decision with bookmark, target 30% less median time and 50% fewer repeated facts with Capture. Report paired results at both intervals, ordinary-search performance and all unsuccessful attempts. A wrong-project return fails. A zero baseline cannot support a percentage improvement.
- **C04.4** Require at least 8 of 12 to choose another unprompted return by day seven. Hold expansion on missing material evidence, narrow weak guesses and repeat with fresh users. Retain the bookmark if it works as well.

<a name="work-c05"></a>

## C05 · Release a reproducible open-source candidate

[Track C05 on GitHub](https://github.com/futurepitcher/presence-capture/issues/52) · 4 acceptance checks

**Maintainers · After C02 and C03, in parallel with C04.** Prepare release evidence independently of the demand decision. Keep Apache-2.0, contributor sign-off and the [14-day RFC process](https://github.com/futurepitcher/presence-capture/blob/208b75c979ed2ba59cec87902a09511370d7974f/GOVERNANCE.md#L5-L50). Review PR 29's workflow changes separately from PR 33's package version alignment. Publish the supported hardware, source build, dependency licenses, optional models, data boundaries, compatibility matrix and documented limitations.

### Migration and recovery

Extend `packages/schema/migrations` and `CaptureStore/Migrations.swift` together. Move descriptive URL paths out of durable metadata for new observations. Keep permitted paths in erasable content. Explain that older metadata can still contain paths. Offer a reviewed migration into a clean store with exclusions, revision mapping and withdrawal markers preserved. Rebuild derived indexes. Compare authorized results, then switch a single writer. Keep legacy stores inaccessible to readers and give a separate cleanup decision. Never report deletion while copies remain pending.

- **C05.1** An independent contributor runs `npm ci` and `npm test` at the root, `npm test` in `packages/work` and `swift test` in `packages/daemon`. A second contributor replays `packages/schema/fixtures/a-short-day.jsonl` through the grant-aware reference reader and reproduces expected omissions.
- **C05.2** Verify old-to-new migration, failed migration, crash after cutover and recovery with a compatible reader. Preserve subsequent edits and revocations. A restored copy cannot reintroduce withdrawn evidence.
- **C05.3** Verify the signed notarized candidate, provenance, checksums, dependency inventory and build information against `docs/verify.md`. Install, upgrade and remove it on a clean Mac. Publish exact verification steps and tested results. Claim repeatable checks, without promising byte-identical signed builds.
- **C05.4** Keep the download link disabled until its artifact is available and verified. On a release incident, suspend distribution, disable the affected route, issue recovery instructions and rerun the failed scenario plus an unaffected control before independent clearance.
