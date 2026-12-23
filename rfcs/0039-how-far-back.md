# RFC 0039: How far back a question looks

- **Status:** Draft
- **Author:** Claude, for Christopher Pitcher
- **Opened:** 2026-12-23
- **Affects:** MCP surface

## Summary

With no `from`, `search` and `recent` look back 30 days from the newest capture,
and say so when they find less than was asked for. With `from`, `search` looks
as far back as it's told, as now. A server reads into memory only as far back as
it's asked about.

## Motivation

A server's index lives in its memory (ADR 0008), so each one builds it again. In
0.1 the first call reads everything the grant admits. On a synthetic year of
219,000 captures that took the reference 203 seconds, longer than MCP clients
usually wait. Most of that was a mistake in how pages were read, but with it
fixed a year still takes about 17 seconds, takes memory for as long as the agent
runs, and writes about 5 MB of capture ids to the egress log, each time an agent
starts. Most questions are about today, or this month.

ADR 0008 named the remedy in advance: "a faster unseal or a smaller window, never
an index on disk." An index on disk would be one more place a Forget has to reach.

## Design

**`search`** with no `from`, and **`recent`**, answer from the captures made in the
30 days before the newest one the grant admits. A capture dated in the future
doesn't count as the newest. A `search` given only `to` counts from there, if it's
sooner. Counting from the newest capture, not from now, means that someone
back from six weeks away still finds their last month.

When one of them stops at 30 days and has fewer results than the `limit`, the
answer carries a second content block, the server's own word, as paging does:

> This looked back to 2026-11-23T16:20:31.204Z. To look further back, call search
> with from set to an earlier time.

It doesn't say whether there is anything further back: that could be a capture
the grant doesn't admit. `search`'s and `recent`'s descriptions say the 30 days too.

**`now`** gives a session only if it was under way in those 30 days.

**The other tools** answer as before, however old the span or the session. A
session under way as a span begins is whole, however long before it began. `after`, and a session's `id`, may
name a capture this server hasn't read, if the grant admits it: a client can go on
where it was after its server restarts.

**What's read.** A server may read only what a question needs, and need not read
the rest. The egress log's `index` records then name what was read, and no more.

## Conformance

`packages/mcp/conformance/mcp.test.js` checks the 30 days, the note, that nothing
older was read until it was asked for, that a wider question doesn't widen the
next, and that a capture read from further back goes with its Forget. It checks a
grant for a time long past, a capture dated in the future, a history imported
while the server runs, a session of three days cut nowhere, and going on from an
`after` and an `id` in a new server. The eval fails when the first answer from a
year of history takes over 5 seconds.

## Privacy and security

Less is unsealed, held and logged. Nothing is saved that wasn't. The grant is
enforced in the store on every read, further back included. The 30 days are counted from a capture the grant admits,
so the note says nothing about one it doesn't: not when it was made, nor that
it's there.

## Alternatives

- **A sealed index on disk.** Faster for a year-long search, but a second copy of
  everything, which retention would have to rebuild as each day expires, and a
  multi-capture output that ADR 0008 rules out without a key of its own.
- **Answer from 30 days and load the rest behind it.** The same question would
  then answer differently a minute later.
- **Go further back by itself when little is found.** The first question about
  something never captured would read the whole year.
- **Load as the agent starts, not at its first question.** Most agents that start
  never ask.

## Compatibility

A client that relied on `search` reaching everything with no `from` now gets 30
days and a line saying how to get the rest. No argument or field changes.

Two answers can differ from 0.1's at the edge of what's in memory. One screen
captured on both sides of it can be two results of a `search`. And activity in an
app the grant hides, which is left out when it repeats what came before, is given
once (its time and state alone) when what came before is over a day before the span.

## Open questions

- Is 30 days right? Half that halves the first answer, and asks agents to say
  `from` more often.
