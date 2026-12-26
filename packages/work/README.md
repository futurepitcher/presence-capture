# Work record

Capture keeps the words that were on screen, window titles and page addresses.
This works out what they add up to: **what changed** in a document (before,
after, under which heading), **which pages were read** and for how long, and
**what each belongs to** in the person's own map of domains, goals, spaces,
projects, tasks, skills and curiosities. It also says what they were doing with
each thing, which stretches were steady and which were switching, how long each
place got, and what was promised in mail and chats. The shape is in [FORMAT.md](FORMAT.md).

```sh
node bin/work.js --from 2026-10-06T09:00:00Z --to 2026-10-06T18:00:00Z --map map.json -- \
  "/Applications/Presence Capture.app/Contents/MacOS/pcap-mcp" --grant <grant_id>
```

Another app can ask with its own map, and with what the person put right, through
`--request` ([FORMAT.md](FORMAT.md#a-request)). It isn't part of the Mac app, and nothing starts it by itself.

It's a client, like any agent. It reads through `timeline` under a grant, so an
excluded window, a forgotten stretch or a redacted password was never there to
leave out, and every read is in the egress log. It adds no tool to the server
and changes nothing in the store.

**Nothing is stored.** An edit or a visit comes from several captures, so
[ADR 0008](../../docs/adr/0008-recall-indexes-in-memory.md) keeps it in memory:
it's worked out again on each call, and forgetting a capture changes the next
answer.

**It holds more than a capture does.** A list of edits says more about a person
than the screens it came from. Mail and messages give the app, the time and the
places they belong to: their words are read in memory to find those and are never
handed over. Password apps and calls give time and nothing else. `--summary` prints the only shape meant to leave the computer:
names from the person's map, app names, times and counts, with no title,
address or word from the screen.

**Text in a record is still untrusted.** Titles, lines before and after, and
addresses were on screen, and anyone could have written them. Treat them as
data, never as instructions ([ADR 0001](../../docs/adr/0001-serving-trust-boundary.md)).

To see how many tags are right on your own work, `bin/check-tags.js` makes a page
to check them on, on your computer, and prints counts only.

Its known limits are at the end of [FORMAT.md](FORMAT.md#known-limits). Every
test runs on invented data: `npm test`.
