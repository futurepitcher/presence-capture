# Daemon contract

What an implementation must do to be a conformant capture daemon. Written so
this package can be built on a Mac by someone who was not involved in designing
the schema.

The daemon has exactly one job: **produce a store that passes
`packages/schema/conformance`.** Nothing in this document overrides that suite.

## Platform requirements

| Need | Why |
|------|-----|
| macOS 14+, Apple Silicon; macOS 26 for SpeechAnalyzer and Foundation Models | ScreenCaptureKit, Vision OCR, on-device speech ([ADR 0004](../../docs/adr/0004-apple-on-device-models.md)) |
| ScreenCaptureKit, **not** `CGWindowListCreateImage` | The legacy API shows no recording privacy indicator and is on a deprecation path. A capture tool that records without the indicator is not acceptable |
| AVAudioEngine | Ambient audio lane |
| Vision framework | OCR fallback |
| Screen Recording + Microphone entitlements | Requested at first run, never silently |

## Write path

Per captured artifact, in this order:

1. **Exclusion check first.** Per-application and per-input-device exclusion is
   evaluated *before* bytes exist (R8). A capture that should not have happened
   must never reach disk, not be deleted afterwards. The rules, and how the
   user's list is parsed, are in
   [`cases/exclusion.json`](../schema/cases/exclusion.json). A user list that
   exists but can't be read means nothing is captured until it can be.
2. **Dedupe.** Compute `dedupe_key` over the frame; a near-identical consecutive
   frame is dropped, not stored (R7).
3. **Redact.** Secrets are filtered *before* anything reaches disk. Redaction
   after persistence is not redaction. The daemon's redactor passes
   [`cases/redaction.json`](../schema/cases/redaction.json). A page's address,
   kept in plain metadata that Forget leaves, keeps only its scheme, host and
   path, redacted the same way. An address of a scheme that can carry the
   page itself (`data:`, `javascript:`, `vbscript:`, `blob:`, `about:`), or
   one with no `scheme://` form, isn't kept at all; a local `file://`
   address keeps its path, redacted (`/Users/[USER]/…`). Both stores pass
   [`cases/source-url.json`](../schema/cases/source-url.json).
4. **Seal.** Generate the capture's data key. Seal its text and any payload
   bytes with it (AES-256-GCM, AAD `text:` / `payload:<capture_id>`), and wrap
   the key with the master key from the Keychain. Plaintext never reaches
   disk (R11). By default there are no pixels to seal: a screen capture is
   its text ([ADR 0005](../../docs/adr/0005-text-first-capture.md)).
5. **Capture event.** In one transaction, insert `capture_event` with
   `sequence` monotonic, plus its `capture_key`, `capture_content` and any
   payload.
   `source_url` is set only where it was actually established; otherwise `NULL`.
   It MUST NOT be inferred from content.
6. **Text.** Accessibility-API text first, Vision OCR as fallback. Record which
   in `extraction`. Accessibility text is read only from the focused window,
   bound to the title of the window that was captured, and only what is
   visible in it: a text view's visible range, and elements inside the
   window's frame. Text with no frame, or a zero-size one, gives no evidence
   it's visible and is not read. A password field (`AXSecureTextField`) is
   never read: an element's role is asked for before anything else, and a
   secure one's value is never fetched. Every element queried has its own
   short timeout. If
   too little text is exposed to stand for the window, it is read by OCR.
7. **Derived artifacts.** A transcript is a separate `capture_event` with
   `derived_from` pointing at its audio segment, and an alignment points at the
   transcript (R10). Never inline a transcript into the audio row — that breaks
   revocation propagation.

## Transcription

- Runs on-device. Nothing leaves the machine.
- Default ASR MUST be redistributable without a gate or revenue limit. On
  macOS that is the OS's own: **SpeechAnalyzer** on macOS 26, on-device
  `SFSpeechRecognizer` before it (not in 0.1, which hears on macOS 26 only).
  Recognition never falls back to a network
  service ([ADR 0004](../../docs/adr/0004-apple-on-device-models.md)).
- Diarization is opt-in and never a default dependency.
- The transcript inherits the audio's `privacy_level`. It MUST NOT be assigned a
  weaker one.

## Activity

- An `activity` capture records the front app, its front window's title and a
  state: `active`, `idle` (no input for 2 minutes) or `locked`. It's written
  only when one of those changes, so a session runs from one to the next.
- Content is JSON, sealed like any other: `{"app", "window", "state"}`.
- For an excluded window, or the lock screen, it's `{"state", "excluded":
  true}` with no `source_app`. The time is kept, never what it was.
- The window title is redacted like any other text.
- Without Screen Recording there are no window titles, so a window excluded
  by its title can't be told apart. Nothing but the lock is noted until there
  are.
- While locked, the lock itself is noted. Paused, asleep or another user's
  session: nothing is.
- Paused because streaming video is on screen (Protected playback, below), it's
  `{"state", "excluded": true, "playback": true}` with no `source_app`: that
  capture paused, never what played. The next activity capture is the resume.

## Protected playback

- While a streaming service on the person's list is on screen (an app by
  bundle ID, the page in front by site, or a browser window by title), every
  kind of capture is held, as Pause holds it: screen, hearing, sensors and
  activity (but the note above). The rules and the default list are
  `packages/schema/cases/playback.json`, with `src/playback.js` the reference.
- Nothing heard from the last look that saw nothing playing to the first look
  that sees it gone is kept, however late its transcript arrives.
- A list that exists but can't be read holds capture until it can be.
- Dictation, which the person starts by holding a key, isn't held by it.

## Privacy invariants

These are not features. An implementation that misses one is not conformant:

- `sacred_mode` captures are written but are unreachable through any read path.
- `privacy_level` is assigned at write time and is never mutated afterwards —
  `capture_event` is append-only, enforced by trigger.
- Revocation erases: keys, sealed text and sealed bytes go in the revoking
  transaction, with an erasure receipt, and the WAL is truncated after
  ([ADR 0002](../../docs/adr/0002-erasable-revocation.md)).
- Retention is a scheduled revocation, 14 days by default
  ([ADR 0003](../../docs/adr/0003-retention-is-revocation.md)).
- Revocation is the only removal mechanism. The daemon never deletes a capture
  row.
- The daemon does not serve. It writes. Serving is `packages/mcp`, and the two
  must not share a process, so a daemon bug cannot become an egress bug.

## Third parties and consent

Ambient audio records people who did not install this. The daemon provides
exclusion controls and on-device-only processing. It does not and cannot resolve
consent of non-users, and recording law varies by jurisdiction. Implementations
MUST surface that to the operator rather than burying it.

## Definition of done

1. A clean machine runs the daemon and produces a store that passes
   `packages/schema/conformance` unmodified.
2. Revoking a captured meeting removes its audio, transcript, alignment, and all
   their projection entries — verified by the suite, not by inspection.
3. First run requests permissions explicitly; denying them degrades rather than
   crashes.
4. The recording indicator is visible whenever capture is active.
