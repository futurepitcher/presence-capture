# The work record, version 1

One written format for what someone did on their computer, so any tool can share it without sharing code. It is worked out from Capture's rows each time it is asked for, on the same computer, and never saved. Forget something in Capture and the next record no longer has it.

## A record
`{format: "presence.work", version: 1, from, to, items: [], suggestions: []}`

| Field of an item | What it holds |
|---|---|
| `id` | Steady for the same document or page, so a choice about it lasts |
| `kind` | `document`, `page`, `conversation`, `app`, or `private` |
| `title`, `app`, `address` | As shown. Addresses are as Capture keeps them. Private items have none of the three but the app |
| `from`, `to`, `minutes`, `stretches` | When, and for how long. Idle, locked and asleep time is left out |
| `changes` | Documents only: `{at, until, what: added/removed/changed/moved, before, after, near, sure: sure/maybe, sources}`. `near` is the heading above it |
| `reading` | Pages only: `{visits, lines_seen, words_seen}` |
| `links` | `{kind, id, name, state, by, why, evidence}`: see below |
| `sources` | The Capture rows it was read from |

## The map
`{format: "presence.map", version: 1, places: [{id, kind, name, also?, about?, in?, homes?}]}`

`kind` is one of **domain, goal, space, project, task, skill, curiosity**. A first set of domains: Self, Health, Home, Work, Money, Relationships, Fun, Creativity, Spirit, Purpose. `in` points up: a task to its project, a project to its goal and space, those to a domain. A skill or a curiosity may sit under any of them, or stand alone. `homes` are folders or addresses the person tied to a place. The app that keeps the person's list writes this file, or the person does. Nothing here changes it.

## Links
`{kind, id, name, state, by, why, evidence}`

A wrong tag takes one tap to fix, and a missing one is never seen. So everything with a word to go on gets a tag. `state` is `sure` or `guess`. Both are tags and both count. Show a guess as one, with the fix beside it.

| `by` | When | `state` |
|---|---|---|
| `hand` | The person put it there | sure |
| `name` | Its whole name is in the title, on the folder or at the top | sure |
| `home` | The address is under one of its homes | sure |
| `mention` | Its name is somewhere further down | guess |
| `words` | It, or the folder it is in, shares words with the place | guess |
| `beside` | Other things in its folder or on its site are about it, or it was opened in the middle of work on it | guess |
| `through` | Up from another tag: a project to its goal, space and domain | as that tag |

1. A hand wins, yes or no, one place at a time. The item's other tags stay.
2. The longest home wins over a shorter one of the same kind. A whole name in the title beats a home, which is then a guess.
3. With nothing sure, the best guess: at most one project, goal or space, and one skill or curiosity.
4. With no place at all, the nearest domain, where the words give a reason for one.
5. No reason, no tag: a word said once in passing is not one. No place is ever made up. A subject read about again and again comes back in `suggestions`, for the person to accept as a curiosity.

An edit belongs to the places of its document. A task's link names the edit it came from, in `evidence.at`. Every link says why, and points at what it was read from.

## A request
For an app that keeps the person's map: `presence-capture-work --request -- <server command>`. One JSON object on stdin, one on stdout (the record), and nothing kept.

`{format: "presence.work.request", version: 1, from, to, map, hands?}`

- `from`, `to`: ISO times, 7 days apart at most.
- `hands`: `{<item id>: {yes?: [place ids], no?: [place ids]}}`, what the person put on or took off.
- To teach a folder or a site from one fix, add it to the place's `homes`. The narrowest one is the safest: a section of a site (`https://shop.example/flooring`) before the whole of it, and never a folder or a site that holds everything.
- An unknown field is ignored. What goes wrong is one line on stderr with no word from the screen, and an exit that isn't 0.

## What stays hidden
- It is read through one of Capture's grants, so excluded windows, hidden apps, forgotten stretches and passwords were never there to leave out.
- Mail, messages and password apps are `private`: the app and the minutes, and no title, address or word.
- Conversations (Slack, Teams, Zoom) give a title and minutes. Messages are other people's words and are not kept as changes.
- **Only the summary may leave the computer** (`presence.work.summary`): names from the person's own map, app names, times and counts. No title, address or word from the screen. Guesses are in it, marked.

## Known limits
- Only words that were on screen. A change nobody scrolled to is found when it is next seen.
- In a shared document it cannot tell who made a change.
- It reads words, not meaning: a page on worktops is not tied to "New kitchen" unless they share words.
- Tested on made-up screens only, not yet on a real Mac. Guesses are often wrong.
- A page's address has no query, so two videos or searches on one site are told apart by their titles.
