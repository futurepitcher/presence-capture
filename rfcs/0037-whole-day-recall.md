# RFC 0037: Reading a whole day: sessions, paging, and answers that fit

- **Status:** Draft
- **Author:** Claude, for Christopher Pitcher
- **Opened:** 2026-12-23
- **Affects:** MCP surface

## Summary

One new read-only tool, `sessions`, lists what the person worked on between two
times. Three optional arguments join the tools there are: `after` reads on past a
grant's row cap, `app` limits an answer to one app, and `max_chars` limits how
much captured text it holds. An envelope whose text was cut to fit says so, in
`truncated_from`. `search` answers with one capture of each screen.

## Motivation

The question people ask first is "what did I do this morning?" In 0.1 no tool
answers it. `now` gives out one session id, the latest, and `session` opens only
an id. `timeline` returns the first 100 captures of a span (the default grant's
cap) with no way past them, and an hour of real work holds more. An agent that
does ask for 100 screens can get hundreds of thousands of characters, which many
clients refuse or cut blindly.

## Design

**`sessions({ from, to, app, after, limit })`**: the sessions (cases/sessions.json)
under way at any moment between `from` and `to`, oldest first. `to` defaults to
now, `from` to 24 hours before it, `limit` to 100. The answer is
`{ "sessions": [{ "id", "started_at", "ended_at" }], "envelopes": [...] }`, the
envelopes in the same order: for each session, the `activity` capture that began
it. A session's id is `ses_` and that capture's id. A session whose capture the
grant doesn't serve isn't listed. It's computed as `now` is: again, if anything
was revoked meanwhile.

**`after`** (`timeline`, `transcript`, `session`: a `capture_id`; `sessions`: a
session's id): only what comes after it, in the tool's own order (`captured_at`,
then `sequence`). It must name a capture this server has read under the grant,
or `-32602`. A capture revoked since still marks its place. The server keeps its
time and sequence, which revocation leaves in the store too, and nothing else.
With `after` and no `from`, there's no default `from`: a page goes on from where
the last ended, not from an hour before now.

**When there's more**, the result's `content` has a second text block: "There is
more. For the next page, call <tool> again with the same arguments and after set
to <id>". The first block is the answer, as before. There's more when a capture
follows the last one served, whether `limit` or the grant's cap stopped it.

**`app`** (`search`, `recent`, `timeline`, `sessions`): only captures whose
`source_app` holds this text, in any case. It isn't a pattern.

**`max_chars`** (every tool): the most Unicode code points of `content` in the
answer, over all its envelopes. If they hold more, each is given room, shortest
first: its own length, or an equal share of what's left, whichever is less. One
given less than its length is cut to a run of that many code points and gains
`truncated_from`, its length before. The run is the beginning. For `search` it
starts a quarter of its length before the first word of the query in the text
(in any case, accents aside), moved so that it lies within the text. No envelope is dropped.

**`search`** gives one capture of each screen, the best match. A `screen_text`
capture is of an earlier capture's screen when they have the same `source_app` and
`source_url`, are within an hour, and the words in both are at least 90% of the
words in either. Words are runs of letters and digits, without the numbers of a
time: a run of digits alone with a colon and a digit after it, or a digit and a
colon before it. The earlier capture is one of the last four that began a screen
there.

**Protocol revisions.** A server speaks `2025-06-18`, opened with `initialize`,
and `2026-07-28`, in which each request names its version in `_meta`. A request
that does is answered as that revision has it, `server/discover` included, and
any other as before. One naming another version is refused with `-32022`, and
nothing is read. Every tool carries `annotations.readOnlyHint: true`.

## Conformance

`packages/mcp/conformance/mcp.test.js`, run against any server over stdio: T11
(the complete tool surface, still read-only), and the `recall:` tests of
sessions, pages (every capture once, in order, across captures that share a
time), a place kept across a revocation, one app, fitting, and repeated screens.

## Privacy and security

Nothing more can be read than before: every row is served by id through the
grant, enveloped, and recorded in the egress log. `sessions` carries ids and
times outside envelopes, as `now` does, and nothing captured. The second block is
the server's own text and holds only an id. The egress log records what the store
served before a cut, so it can overstate what an agent saw, never understate it.
A cut can't hide that it happened. Words kept to tell screens apart are in memory
only, and go when their capture is revoked.

## Alternatives

- **An opaque cursor** in place of a capture id: another thing to keep or sign,
  when the envelope already carries the place.
- **MCP's own `nextCursor`**: it's for lists of tools and resources, not for a
  tool's answer.
- **A default `max_chars`**: safer for a new client, but it would quietly cut
  what existing ones read.
- **Dropping repeats from every tool**: `timeline` and `session` are the record,
  and stay whole.

## Compatibility

Every argument is optional and the first content block is unchanged, except that
`search` no longer repeats a screen. A client that takes a tool's answer to be
exactly one block has to read the first.
