# Benchmarks

Numbers anyone can reproduce, with the commands that produce them.

## Recall (the eval)

[`eval/`](https://github.com/futurepitcher/presence-capture/blob/main/eval/README.md), run on 2026-10-14 against `pcap-mcp` built in
release, on an Apple Silicon Mac:

```sh
swift build -c release --package-path packages/daemon --product pcap-mcp
npm run eval -- --days 30 --server "$(swift build -c release --package-path packages/daemon --show-bin-path)/pcap-mcp"
```

| | Recall@1 | Recall@5 | MRR |
|---|---|---|---|
| All 50 questions | 68% | **80%** | 0.73 |
| 25 keyword questions | 96% | 100% | 0.98 |
| 25 paraphrased questions | 40% | 60% | 0.49 |

Each tool is timed twice: on a quiet store, and again while
[`eval/writer.js`](https://github.com/futurepitcher/presence-capture/blob/main/eval/writer.js) appends twelve captures a second beside
the server, with every call a quarter second after the last, so each one has
a new batch to index and can meet a write. (The daemon samples every five
seconds.) The gate is on the second.

| Tool | p50, quiet | p95, quiet | p50, writing | p95, writing |
|---|---|---|---|---|
| `search` | 2 ms | 7 ms | 13 ms | **20 ms** |
| `recent` | 3 ms | 3 ms | 16 ms | 21 ms |
| `timeline` | 3 ms | 3 ms | 15 ms | 19 ms |
| `now` | 12 ms | 13 ms | 30 ms | 33 ms |

- **The store:** 18,036 captures over 30 days.
- **Cold start:** 1.3 s for the first call, which reads the last 30 days into memory.
- **While writing:** 354 captures appended during the timed calls.
- **Targets:** recall@5 at least 0.80 and search p95 under 300 ms while writing, both met. Recall is at the target exactly, with no room to spare.
- **Answers:** a question counts as answered only by a capture that answers it on its own; one that only mentions the subject doesn't count.

A real store holds one screen many times, because a window is captured again
whenever its image changes. With every screen captured six times over, a clock
ticking on it, `search` used to answer ten times with two or three screens. It
now answers with one capture of each. Measured on the reference server on
2026-12-23, over three days:

| Each screen captured | Recall@5 before | Recall@5 now | Different screens in ten results, before | Now |
|---|---|---|---|---|
| once | 80% | 80% | 6.5 | 6.5 |
| 6 times | 72% | **80%** | 2.5 | **6.5** |
| 24 times | 72% | **80%** | 1.4 | **6.5** |

(It's an average: a question with fewer than ten matches gets fewer than ten.)

```sh
npm run eval -- --days 3 --repeats 6
```

## The first answer, with a long history

An agent's first question waits while `pcap-mcp` reads what it needs into memory.
It used to read everything. It now reads as far back as the question goes, and a
day more ([RFC 0039](https://github.com/futurepitcher/presence-capture/blob/main/rfcs/0039-how-far-back.md)).
Measured on 2026-12-23 over a synthetic year of 219,036 captures:

| First question to a server just started | Reference, before | Reference, now |
|---|---|---|
| A question about today | 218 s | 0.4 s |
| `search` or `recent`, no time given (30 days) | 218 s | 1.7 s |
| `search` over the whole year | 218 s | about 20 s |
| `recent`, once retention has expired 177,600 of them | none in 5 minutes | 2.2 s |

`pcap-mcp` itself, on GitHub's macOS runner, gave its first answer in 2.6 s with a
year of history, half of it expired, and in 2.5 s with a month. CI fails if the
first takes over 5 s.

The synthetic captures are short: 126 characters on average. A real screen holds
more, and takes longer. With 2,000 characters on every screen, the reference took
0.3 s for a question about today and 4 s for 30 days, and used about 340 MB.

```sh
npm run eval -- --days 365 --expired 185 --cold-start-ms 5000
```

## Search by meaning

Two ways to find what a question means, not only what it says, measured on the
same 30 days. Recall@5:

| | All 50 | 25 paraphrased |
|---|---|---|
| Keyword search, the question word for word | 40 | 15 |
| Apple's on-device sentence embedding (2026-10-10) | 15 | 1 |
| The two fused (reciprocal rank) | 37 | |
| Keyword search, as an agent asks, with `search`'s old description | 49 | 24 |
| Keyword search, as an agent asks, with the one it has now | **50** | **25** |

The caller is a language model already. Told that `search` matches words, and
asked for related ones, it turns "how do you combine several ranked lists" into
`reciprocal rank fusion RRF merge combine ranked lists ranking scores hybrid search`. So the app
runs no model of its own, which would cost storage and battery, and keep one more
thing made from your screen
([ADR 0008](adr/0008-recall-indexes-in-memory.md)).

```sh
npm run eval -- --days 30 --asked-by related
```

- **How the queries were made:** Claude was given the 25 questions and the tool's
  description, and nothing else: no capture, no answer, no keyword question. It
  wrote each set in one pass on 2026-12-23, and they're kept as written in
  [`agent-queries.json`](https://github.com/futurepitcher/presence-capture/blob/main/eval/fixtures/agent-queries.json).
- **What it doesn't show:** one model, one pass and a synthetic store. A weaker
  model may add fewer words. The one question between the two descriptions is
  within chance.
- **What was ruled out:** Core Spotlight searches by meaning, but over an index it
  keeps on disk, which Forget couldn't prove erased. Apple's language model needs
  Apple Intelligence turned on, and Apple says a program with no window has a rate
  limit, which `pcap-mcp` is.

## The live forget check

Forget, on a real Mac with the app capturing, checked the way someone holding
a copy of the store would check it: by looking for the exact sealed bytes of
what was forgotten in every file under the store's folder.
[`scripts/live-forget-check.mjs`](https://github.com/futurepitcher/presence-capture/blob/main/scripts/live-forget-check.mjs) walks you
through it, with the app running and capturing for 20 minutes or more, and Hear
the Microphone on:

```sh
node scripts/live-forget-check.mjs \
  --store "$HOME/Library/Application Support/Presence Capture/store.sqlite" \
  --mcp "/Applications/Presence Capture.app/Contents/MacOS/pcap-mcp"
```

1. It gives itself a one-day grant, notes a control capture from before the
   window, and asks you to put two words on screen and say them aloud. It
   waits until both are captured and readable through `pcap-mcp`: from the
   screen, and heard by the microphone.
2. It asks you to Pause, and waits until nothing new is captured for two of
   the app's ticks. Then it snapshots, capture by capture, the sealed bytes of
   everything from the last 20 minutes (wider than the 15 Forget will take):
   wrapped keys, sealed text and payloads, projection outputs. These are raw
   bytes, so no key is needed. Every capture Forget then revokes must have been
   snapshotted.
3. It holds a read transaction of its own on the store, so the write-ahead log
   can't be checkpointed. Then it asks you to choose Forget the Last 15
   Minutes… in the menu.
4. While it holds that, it checks:
   - the words can no longer be found;
   - the revocation names exactly, no more and no less, every capture stamped
     in its range and what was derived from them, less what earlier
     revocations had taken, worked out from the store's metadata;
   - the erasure receipt and per-projection receipts exist, with the erasure
     pending.
5. It lets go, and within 10 seconds (two of the app's 5-second ticks) checks:
   - the erasure completed;
   - none of the snapshotted bytes of the captures it revoked is left in any
     file under the store's folder;
   - nothing stamped inside the window is stored unrevoked;
   - the control capture is still readable.

It exits 0 on PASS, 1 on any failed check, 2 if it can't run, and 3 if it's
incomplete: the words were seen but never heard. It revokes its own grant
however it ends, Ctrl-C included, and checks that it did. The artifact scan is
the conformance suite's
([`inspect.js`](https://github.com/futurepitcher/presence-capture/blob/main/packages/schema/conformance/store/inspect.js)).

## Still to measure

The release plan's live checks are run on the maintainer's Mac and recorded
here before 0.1.0:
- the live forget check (above);
- the seven-day soak (CPU, memory, store growth), with
  [`scripts/soak.mjs`](https://github.com/futurepitcher/presence-capture/blob/main/scripts/soak.mjs):
  `node scripts/soak.mjs --days 7` beside the running app;
- the screenpipe parity trial;
- dictation latency.
