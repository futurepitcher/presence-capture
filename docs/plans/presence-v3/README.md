# Capture for Mac

**Implementation requirements v3 · Proposed · 27 December 2026**

[Standalone cases](Examples.md) · [Contributing](../../../CONTRIBUTING.md) · [RFC process](../../../rfcs/README.md)

Own the local observations, review tools and erasure behavior. This is a standalone proposal for discussion. No account, server or external application is required. Keep the existing conformance, privacy, licensing and RFC requirements. Do not post real capture, receipts or study material on GitHub.

Pin an isolated build for C01. C02 and C03 can proceed in parallel once their prerequisites are met. Other tools may qualify as readers independently.

**Source update** · [Main at 208b75c97](https://github.com/futurepitcher/presence-capture/tree/208b75c979ed2ba59cec87902a09511370d7974f). Evaluate PRs 33 through 39 and 41 through 47 before starting another implementation. PR 40 is a combined trial branch only. Prefer contributions to the existing work where it already addresses part of the requirement.

## Documents

- [02 Capture](02-Capture.md)
- [08 Capture Patterns](08-Capture-Patterns.md)
- [09 Capture Alignment](09-Capture-Alignment.md)
- [12 Mirror Research](12-Mirror-Research.md)

## Delivery order

Track each change under its existing issue. Levels indicate dependency depth at planning time. They do not require waiting for unrelated work. Check the full issue for release, research and permission gates. Review the linked pull requests before starting another implementation.

| Level | GitHub issue | Requirements | Needs | Unlocks here or elsewhere |
|---|---|---|---|---|
| 2 · Now | [C01 · Prove a signed install and a visible stop](https://github.com/futurepitcher/presence-capture/issues/48) | [PRD](02-Capture.md#work-c01) | P02 Pin one isolated build and profile before testing. | [C02](https://github.com/futurepitcher/presence-capture/issues/49) · [C03](https://github.com/futurepitcher/presence-capture/issues/50) |
| 3 · Now | [C02 · Measure a week of operation and prove complete reads](https://github.com/futurepitcher/presence-capture/issues/49) | [PRD](02-Capture.md#work-c02) | [C01](https://github.com/futurepitcher/presence-capture/issues/48) | [C04](https://github.com/futurepitcher/presence-capture/issues/51) · [C05](https://github.com/futurepitcher/presence-capture/issues/52) · [C07](https://github.com/futurepitcher/presence-capture/issues/53) |
| 3 · Next | [C03 · Explain and correct multi-project tags](https://github.com/futurepitcher/presence-capture/issues/50) | [PRD](02-Capture.md#work-c03) | [C01](https://github.com/futurepitcher/presence-capture/issues/48) · P03 Agree on the dated interoperability cases and supported subset. | [C04](https://github.com/futurepitcher/presence-capture/issues/51) · [C05](https://github.com/futurepitcher/presence-capture/issues/52) · [C07](https://github.com/futurepitcher/presence-capture/issues/53) · [C13](https://github.com/futurepitcher/presence-capture/issues/57) |
| 4 · Next | [C04 · Test whether people find the right work faster](https://github.com/futurepitcher/presence-capture/issues/51) | [PRD](02-Capture.md#work-c04) | [C02](https://github.com/futurepitcher/presence-capture/issues/49) · [C03](https://github.com/futurepitcher/presence-capture/issues/50) · P04 Rehearse consent, independent withdrawal and evidence collection before participant work. | [C12](https://github.com/futurepitcher/presence-capture/issues/60) |
| 4 · Next | [C05 · Release a reproducible open-source candidate](https://github.com/futurepitcher/presence-capture/issues/52) | [PRD](02-Capture.md#work-c05) | [C02](https://github.com/futurepitcher/presence-capture/issues/49) · [C03](https://github.com/futurepitcher/presence-capture/issues/50) | [C07](https://github.com/futurepitcher/presence-capture/issues/53) |
| 5 · Next | [C07 · Let the owner choose one private question](https://github.com/futurepitcher/presence-capture/issues/53) | [PRD](08-Capture-Patterns.md#work-c07) | [C02](https://github.com/futurepitcher/presence-capture/issues/49) · [C03](https://github.com/futurepitcher/presence-capture/issues/50) · [C05](https://github.com/futurepitcher/presence-capture/issues/52) | [C08](https://github.com/futurepitcher/presence-capture/issues/54) · [C14](https://github.com/futurepitcher/presence-capture/issues/55) |
| 6 · Next | [C08 · Reconstruct episodes without guessing intent](https://github.com/futurepitcher/presence-capture/issues/54) | [PRD](08-Capture-Patterns.md#work-c08) | [C07](https://github.com/futurepitcher/presence-capture/issues/53) | [C09](https://github.com/futurepitcher/presence-capture/issues/56) · [C13](https://github.com/futurepitcher/presence-capture/issues/57) |
| 6 · Next | [C14 · Record purchases without watching checkout](https://github.com/futurepitcher/presence-capture/issues/55) | [PRD](09-Capture-Alignment.md#work-c14) | [C07](https://github.com/futurepitcher/presence-capture/issues/53) · X02 Qualify scoped reads, expiry, revocation and cleanup receipts. | [C15](https://github.com/futurepitcher/presence-capture/issues/59) |
| 7 · Next | [C09 · Let people describe the moments that mattered](https://github.com/futurepitcher/presence-capture/issues/56) | [PRD](08-Capture-Patterns.md#work-c09) | [C08](https://github.com/futurepitcher/presence-capture/issues/54) | [C10](https://github.com/futurepitcher/presence-capture/issues/58) · [C17](https://github.com/futurepitcher/presence-capture/issues/61) · [C19](https://github.com/futurepitcher/presence-capture/issues/63) |
| 7 · Next | [C13 · Account for time once and tag it across life](https://github.com/futurepitcher/presence-capture/issues/57) | [PRD](09-Capture-Alignment.md#work-c13) | [C03](https://github.com/futurepitcher/presence-capture/issues/50) · [C08](https://github.com/futurepitcher/presence-capture/issues/54) | [C15](https://github.com/futurepitcher/presence-capture/issues/59) · [C17](https://github.com/futurepitcher/presence-capture/issues/61) |
| 8 · Next | [C10 · Offer one activity-specific experiment](https://github.com/futurepitcher/presence-capture/issues/58) | [PRD](08-Capture-Patterns.md#work-c10) | [C09](https://github.com/futurepitcher/presence-capture/issues/56) | [C12](https://github.com/futurepitcher/presence-capture/issues/60) |
| 8 · Next | [C15 · Reconstruct the lead-up and the expected value](https://github.com/futurepitcher/presence-capture/issues/59) | [PRD](09-Capture-Alignment.md#work-c15) | [C13](https://github.com/futurepitcher/presence-capture/issues/57) · [C14](https://github.com/futurepitcher/presence-capture/issues/55) | [C17](https://github.com/futurepitcher/presence-capture/issues/61) |
| 9 · Later | [C12 · Find out whether the reflection helps over time](https://github.com/futurepitcher/presence-capture/issues/60) | [PRD](08-Capture-Patterns.md#work-c12) | [C04](https://github.com/futurepitcher/presence-capture/issues/51) · P04 Rehearse consent, independent withdrawal and evidence collection before participant work. · [C10](https://github.com/futurepitcher/presence-capture/issues/58) | None |
| 9 · Next | [C17 · Make weekly review useful even when scores are withheld](https://github.com/futurepitcher/presence-capture/issues/61) | [PRD](09-Capture-Alignment.md#work-c17) | [C09](https://github.com/futurepitcher/presence-capture/issues/56) · [C13](https://github.com/futurepitcher/presence-capture/issues/57) · [C15](https://github.com/futurepitcher/presence-capture/issues/59) | [C18](https://github.com/futurepitcher/presence-capture/issues/62) · [C19](https://github.com/futurepitcher/presence-capture/issues/63) |
| 10 · Later | [C18 · Validate accuracy, burden and personal benefit](https://github.com/futurepitcher/presence-capture/issues/62) | [PRD](09-Capture-Alignment.md#work-c18) | [C17](https://github.com/futurepitcher/presence-capture/issues/61) · P04 Rehearse consent, independent withdrawal and evidence collection before participant work. | None |
| 10 · Next | [C19 · Add three private questions to the existing review](https://github.com/futurepitcher/presence-capture/issues/63) | [PRD](12-Mirror-Research.md#work-c19) | [C09](https://github.com/futurepitcher/presence-capture/issues/56) · [C17](https://github.com/futurepitcher/presence-capture/issues/61) · X02 Qualify scoped reads, expiry, revocation and cleanup receipts. | [C20](https://github.com/futurepitcher/presence-capture/issues/64) |
| 11 · Later | [C20 · Test the benefit of each question](https://github.com/futurepitcher/presence-capture/issues/64) | [PRD](12-Mirror-Research.md#work-c20) | [C19](https://github.com/futurepitcher/presence-capture/issues/63) · P04 Rehearse consent, independent withdrawal and evidence collection before participant work. | None |

## Evidence

Record the exact build, changes reused, acceptance IDs, pass or hold, evidence, recovery and reviewer. Include a negative case. Keep examples fictional and leave every release, feature flag and deployment unchanged by this proposal.
