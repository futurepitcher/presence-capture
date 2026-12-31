# Recall eval

How well, and how fast, an MCP server recalls ([ADR 0008](../docs/adr/0008-recall-indexes-in-memory.md)).
CI runs it against `pcap-mcp` on every pull request, and fails below the
release plan's targets: **recall@5 of at least 0.80, and a search p95 under
300 ms while the store is being written**. A run that can't finish (a server
that exits, stops answering for 60 seconds, or answers with an error) exits 2,
never 0.

```sh
npm run eval                                              # the reference, three days
npm run eval -- --days 30                                 # with 30 days of filler: about 18,000 captures
npm run eval -- --days 3 --repeats 6                      # every screen captured six times over
npm run eval -- --days 365 --expired 185                  # a year of history, half of it expired since
npm run eval -- --days 30 --server /path/to/pcap-mcp      # any MCP server
npm run eval -- --days 30 --asked-by related              # with the words an agent searched for
npm run eval -- --days 30 --embed <command> --server ...  # a candidate model for search by meaning
```

## The fixture

`fixtures/three-days.json` holds three hand-written days: a day of code, a
day of calls, and a day of reading and messaging. Every capture names its id,
and every question the ids that answer it, each on its own: a capture that
only mentions the subject, or holds only part of the answer, isn't one. Half the questions use the
captures' own words (`keyword`); half ask in other words (`paraphrase`), which
only search by meaning can answer. It's synthetic: every person, company and
number is made up.

`filler.js` adds days of ordinary text around them, deterministic from a fixed
seed: screen text, activity and speech in common words, competing with the
answers the way a real day's text does, and never answering a question itself.

`--repeats` leaves every screen up for that many ticks with a clock ticking on
it, so the store holds each of them that many times, as a real one does: a
window is captured again whenever its image changes. Search should answer as if
each had been captured once.

`--asked-by` asks the paraphrased questions as an agent did, from
`fixtures/agent-queries.json`: `plain` with the description `search` used to have,
`related` with the one it has now, which asks for related words. The agent was
given the 25 questions and that description, and saw no capture, no answer and no
keyword question. One model wrote both, once, so take it as what a strong agent
does, not a promise about every one.

## What it reports

- recall@1 and recall@5, and MRR over the first ten results, for all
  questions and for each kind;
- p50 and p95 latency for `search`, `recent`, `timeline` and `now`, twice:
  on a quiet store, and while `writer.js` appends twelve captures a second
  beside the server, with every call a quarter second after the last, so each
  one has a new batch to index and can meet a write. The latency target
  applies to the second;
- the cold start: the first call, which builds the server's memory (with
  `--cold-start-ms`, a slower one fails the run);
- with `--repeats`, how much of what `search` answered with was a different
  screen each time;
- the questions missed in the top five.

`--json <file>` writes all of it, with every question's top five.

## Where it stands

[`docs/benchmarks.md`](../docs/benchmarks.md) has the current numbers.
Keyword search answers every keyword question and 60% of paraphrased ones asked
word for word, and all of them asked with the words an agent searched for.
Search by meaning with Apple's on-device embeddings was measured, and made
things worse, so 0.1 doesn't use it (ADR 0008, amended).
