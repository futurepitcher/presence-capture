# The work record, version 1

One written format for what someone did on their computer, so any tool can share it without sharing code. It is worked out from Capture's rows each time it is asked for, on the same computer, and never saved. Forget something in Capture and the next record no longer has it.

## A record
`{format: "presence.work", version: 1, from, to, items: [], suggestions: [], focus: [], time: []}`

| Field of an item | What it holds |
|---|---|
| `id` | Steady for the same document or page, so a choice about it lasts |
| `kind` | `document`, `page`, `conversation`, `mail`, `message`, `app`, or `private` |
| `title`, `app`, `address` | As shown. Addresses are as Capture keeps them. Mail, messages and private items have only the app, unless mail was asked for |
| `gist` | Only in the answer to a request: at most 400 characters of its own words, whole lines, the first of a document or page and the newest of a chat. For an app on this computer that matches by meaning |
| `who` | Only when mail was asked for: the one name shown as the sender, or the chat's |
| `from`, `to`, `minutes`, `stretches` | When, and for how long. Idle, locked and asleep time is left out |
| `changes` | Documents only: `{at, until, what: added/removed/changed/moved, before, after, near, sure: sure/maybe, sources}`. `near` is the heading above it |
| `reading` | Pages only: `{visits, lines_seen, words_seen}` |
| `links` | `{kind, id, name, state, by, why, evidence}`: see below |
| `doing` | `writing`, `reading`, `watching`, `listening`, `talking`, `meeting` or `using` (a tool), or `null`: see Layers |
| `part` | `working`, `lookup`, `other` or `null`: see Layers |
| `promises` | Only when mail was asked for, on mail, messages and conversations: `{line, who: me/them/null, due}` |
| `five` | Only when it was asked for, and not on `private`: who, what, where and when. See Five facts |
| `sources` | The Capture rows it was read from |

## The map
`{format: "presence.map", version: 1, places: [{id, kind, name, also?, about?, in?, homes?}]}`

`kind` is one of **domain, goal, space, project, task, skill, curiosity**. A first set of domains: Self, Health, Home, Work, Money, Relationships, Fun, Creativity, Spirit, Purpose. `in` points up: a task to its project, a project to its goal and space, those to a domain. A skill or a curiosity may sit under any of them, or stand alone. `homes` are folders or addresses the person tied to a place. The app that keeps the person's list writes this file, or the person does. Nothing here changes it.

## Links
`{kind, id, name, state, by, why, evidence}`

A wrong tag takes one tap to fix, and a missing one is never seen. So everything with a word to go on gets a tag. `state` is `sure` or `guess`. Both are tags and both count. Show a guess as one, with the fix beside it.

One thing can be about several places at once: a page on varnish is for the woodwork and for a birthday, when the present is a box. Every tag stands as much as the others. The order of `links` says nothing but `sure` before `guess`, and no tag is the main one.

| `by` | When | `state` |
|---|---|---|
| `hand` | The person put it there | sure |
| `name` | Its whole name is in the title, on the folder or at the top | sure |
| `home` | The address is under one of its homes | sure |
| `mention` | Its name is somewhere further down | guess |
| `words` | It, or the folder it is in, shares words with the place | guess |
| `beside` | Other things in its folder or on its site are about it | guess |
| `around` | It was opened while working on it: what was in front just before and after is about it | guess |
| `through` | Up from another tag: a project to its goal, space and domain | as that tag |

1. A hand wins, yes or no, one place at a time, and `yes` may hold as many places as it is about. The item's other tags stay, and after a yes no new guess is added.
2. The longest home wins over a shorter one of the same kind. A whole name in the title beats a home, which is then a guess.
3. With nothing sure, the best guess, with every reason weighed together, and up to two more places when its own words speak for those as well. A thing that doesn't say plainly what it is about gets the one best guess. What was open around a thing counts by how near in time it was and for how long, up to 20 minutes away. It counts less when its neighbours disagree, and it doesn't outvote a thing's own words when there are enough of them.
4. With no place at all, the nearest domain, where the words give a reason for one.
5. No reason, no tag: with nothing around it, a word said once in passing is not one. No place is ever made up. A subject read about again and again comes back in `suggestions`, for the person to accept as a curiosity.

An edit belongs to the places of its document. A task's link names the edit it came from, in `evidence.at`. Every link says why, and points at what it was read from.

## Layers
More of what a record shows about how someone worked. Each comes from what was on screen and when. None says how they felt, or how well they did, and none is a score.

| Layer | What it says | From |
|---|---|---|
| `doing` on an item | What they were doing with it, mostly | The kind of thing, its address, and whether anything on it changed |
| `part` on an item | `working` on it, a `lookup` for something else, or `other` | `doing`, and whether its tag is a project or an interest. As right as the tag is |
| `focus` on the record | `{from, to, minutes, state, place, switches}`. `steady`: 15 minutes or more, four fifths of it on one place, whatever windows it took. `switching`: 10 minutes or more going back and forth between places. The rest isn't listed | What was in front, and what it is plainly about. A thing about two places counts for a stretch on either |
| `time` on the record | For each place `{id, kind, name, minutes, days: {<date>: minutes}, things, edits, visits}`, the most minutes first. Dates are by this computer's clock | The items tagged with it. A thing with two tags counts whole for both, so places can add up to more than the time there was |
| `promises` on an item | A line where somebody says they will do something for someone else, who, and the words that say when | Rules, in English. Offer one as a to-do, and never add it by itself |

## Five facts
Who, what, where and when of a thing, beside the places it belongs to. Why is its `links`. Any part may be missing, and `state` is `sure` or `guess`, as for links.

```
"five": {
  "who":   [{ "name": "Nell Hart", "role": "from" | "to" | "with" | "by" | "named", "id": null, "state": "sure" }],
  "what":  { "type": "spreadsheet", "format": "xlsx" | null, "state": "sure" },
  "where": [{ "kind": "digital", "name": "Kiln", "address": "file:///Users/[USER]/Studio/Kiln/Quote.xlsx", "id": null, "state": "sure" }],
  "when":  { "made": { "at": "2026-12-02T16:10:00.000Z", "from": "mail" | "page" | "file" } | null, "found": "...", "engaged": "..." | null }
}
```

- **who**: names as shown, 12 at most, without the person whose screen it is where that can be told. `from` and `to` are a mail's, `with` the others in a chat, a call or a meeting, `by` whoever made it, `named` anyone else. No address and no number. `id` is always null: this holds no list of people, so whose name it is, is for the asking app to say. On mail, messages and conversations only with `mail`.
- **what**: `type` is document, spreadsheet, slides, pdf, image, video, audio, code, design, article, paper, product, recipe, map, event, form, post, thread, search, page, task, mail, message or conversation. The site or the file's ending tells most. For other pages it is what is on them, and a guess when little is.
- **where**: the thing's own address, under the name of its folder or site, then its folders or the sections of its site, nearest first. Nothing about where the person was.
- **when**: `made` is the day the thing says it was written, sent or published. A day with no time is its midnight on this computer's clock. A date that is only in the text, like a deadline or an event's, is not it. `found` is the first look in the span asked for, so an app that wants the first ever keeps the earliest it was given. `engaged` is the last edit, or the end of the last look of a minute or more, and null when there were only glances.

## A request
For an app that keeps the person's map: `presence-capture-work --request -- <server command>`. One JSON object on stdin, one on stdout (the record), and nothing kept.

`{format: "presence.work.request", version: 1, from, to, map, hands?, mail?, five?, files?}`

- `from`, `to`: ISO times, 7 days apart at most.
- `hands`: `{<item id>: {yes?: [place ids], no?: [place ids]}}`, what the person put on or took off.
- `mail`: `true` to have mail and messages in the answer, tagged, with `title` (the subject or the chat's name), `who`, `gist` and `promises`. Without it they are `private`: the app and the minutes. Ask only when the person switched it on.
- `five`: `true` to have `five` on each item. `files`: `true`, with `five`, to take a file's `made` from the disk: its date and nothing else, only for files in the answer, inside the person's own home folder, and never through a link. The system may ask the person first.
- To teach a folder or a site from one fix, add it to the place's `homes`. The same folder can be a home of several places, and what is in it is then about each. The narrowest one is the safest: a section of a site (`https://shop.example/flooring`) before the whole of it, and never a folder or a site that holds everything.
- An unknown field is ignored. What goes wrong is one line on stderr with no word from the screen, and an exit that isn't 0.

## What stays hidden
- It is read through one of Capture's grants, so excluded windows, hidden apps, forgotten stretches and passwords were never there to leave out.
- Password apps and calls are `private`: the app and the minutes, and nothing else.
- Mail and messages are one item for each mail or chat. Their words are read to find the places, in memory, and are gone when the answer is written. Without `mail: true` in a request, the record never holds a subject, a sender, an address or a word of them, not even the word a tag came from. An `id` is a hash made partly from those words, so keep it on this computer too.
- With `mail: true`, the subject, one name, a few words and any promises are in the answer. They are for the asking app's memory and its own window on this computer: not a file, a log, a prompt or a sync.
- A mail or chat with a sign-in code or link, and a bare list of mail, stay `private` either way.
- Conversations (Slack, Teams, Zoom) give a title and minutes, and a tag doesn't say which word it came from. Messages are other people's words and are not kept as changes.
- **Only the summary may leave the computer** (`presence.work.summary`): names from the person's own map, app names, times and counts, with every layer but `promises`. No title, address, name of a person or word from the screen, and nothing of `five`. Guesses are in it, marked.

## Known limits
- Only words that were on screen. A change nobody scrolled to is found when it is next seen.
- In a shared document it cannot tell who made a change.
- It reads words, not meaning: a page on worktops is not tied to "New kitchen" unless they share words.
- Tested on made-up screens only, not yet on a real Mac. Guesses are often wrong.
- A thing opened by the way, in the middle of other work, may be tagged with that work.
- A second place that only the person's life explains, and nothing on the screen or around it, is not found. A second guess is wrong more often than it is right, so it is made with care, and most things about several places still get one tag.
- `part` is wrong for about a third of things on made-up people, mostly mail and chats. A chat about a project counts as `working`, which not everyone would say. `switching` is found for less than half of the time that was.
- `promises` misses what is said another way ("count on me"), and takes a plan for a promise now and then.
- A sign-in code is known by the words around it, in English only.
- In one mail window, the list beside the messages is known as a list once two messages were seen.
- `who` is rules, not knowledge. It finds most people a thing is from, to, with or by. Among those only `named`, a place, a firm or a book's character is taken for somebody now and then, and a name in a script without capitals is not found. It knows English words around a name best.
- `made` needs a date the thing shows. Days written 03/11 are read by the other dates on screen, or by this computer's language.
- A page's address has no query, so two videos or searches on one site are told apart by their titles.
