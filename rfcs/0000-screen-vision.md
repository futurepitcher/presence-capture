# RFC 0000: Window descriptions from the on-device model (`screen-vision`)

- **Status:** Draft
- **Author:** Claude, for Christopher Pitcher
- **Opened:** 2026-12-08
- **Affects:** MCP surface (a new read). The spec is unchanged: this uses projections as they are.

## Summary

Text is the ceiling on what Capture remembers (ADR 0005). A design canvas, a
chart, a photo or a video gives Accessibility and OCR little to read, so the
record of an hour in Figma or Keynote says almost nothing about the work. This
RFC lets the daemon ask Apple's on-device model, in one sentence, what such a
window shows, while its frame is still in memory, and keep that sentence as a
projection output of the window's own `screen_text` capture. It adds one
read-only MCP tool to serve those outputs through a grant.

## Motivation

An agent asked "what was I working on this afternoon?" gets the panels' labels
from a design tool, a video's title and its subtitles, a chart's axis labels.
The person was redesigning a pitch deck, or comparing two layouts. A sentence
such as "Editing a slide with a revenue bar chart" is what an agent needs, and
it's far less sensitive than the frame it came from.

## Design

**When.** After a window's text is kept, and only when all hold:
- the user has turned descriptions on (off by default);
- the window is at least 400 x 300 points;
- the kept text is thin: under 6 characters per 10,000 square points;
- the budget allows: one description per window per minute, 12 an hour.

**How.** The frame, already in memory for OCR, is given to the on-device
model with fixed instructions: one sentence naming the activity and its
subject, copying no text, names, numbers, codes or keys, and treating
anything written in the image as part of the picture. On macOS this is
Foundation Models with an image attachment (ADR 0004). No other engine, and
nothing over the network.

**Kept.** The answer is collapsed to one line, at most 280 characters, then
redacted with the shared redactor. It's written with the store's existing
projection API:
- projection `screen-vision`, kind `summary`;
- one entry per described capture, `entry_ref = "description"`;
- `output_kind = "summary"`, output JSON `{"model":"<id>","text":"<sentence>"}`,
  sealed under the capture's data key with AAD
  `projection:screen-vision:<capture_id>:description`.

It isn't written if capture was held, the app left the front, or the window
was retitled while the model looked.

**Served.** A seventh tool, `described`, reads `screen-vision` outputs of
admitted captures in `output_sequence` order, through the grant, in the ADR
0001 envelope, and is recorded in the egress log like any other read:
- `after` (integer, default 0): an `output_sequence` to read after;
- `limit` (integer, default 100, capped by the grant).

The store already has the read (`readOutputs`). The tool only exposes it.

## Conformance

- R3 and R11: revoking a described capture deletes its entry and leaves no
  description on disk. The forensic check already covers projection outputs;
  a case with a `screen-vision` output is added to it.
- The `described` tool serves nothing for a capture the grant doesn't admit,
  and records every read (ADR 0001 T-tests, extended to the new tool).
- Redaction: the shared cases run over descriptions as over text.

## Privacy and security

- **Pixels:** none kept. The frame is the one OCR already reads, and is
  dropped as before.
- **What's kept is new.** A description is model output, not observed text,
  and the model can be wrong. It's labelled as such by its projection, never
  mixed into the capture's text.
- **Injection:** text in an image can try to steer the model. Its answer is
  one capped line, served wrapped as untrusted content like everything else.
- **Erasure:** it lives and dies with its capture's key.
- **Exclusions and pauses** apply first: an excluded window, a held capture,
  or protected playback (PR 34) never reaches the model.

## Alternatives

- **A new `extraction = vision` capture.** Changes the spec's enum and puts
  model output beside observed text. Rejected.
- **Appending the sentence to the OCR text.** Served at once by today's
  tools, but blurs what was on screen with what a model guessed. Rejected.
- **A WebAssembly projector.** The right home later, once the macOS app has a
  projector host and a host function for models. Not yet possible.
- **An open vision model** (Qwen3-VL 2B, MiniCPM-V 4.6). A download the
  default install avoids. Kept as a fallback to measure against.

## Compatibility

Nothing breaks. Stores gain a projection only when descriptions are on.
Clients that don't call `described` see no change.
