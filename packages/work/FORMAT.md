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
| `links` | `{kind, id, name, state, why, evidence}`: see below |
| `sources` | The Capture rows it was read from |

## The map
`{format: "presence.map", version: 1, places: [{id, kind, name, also?, about?, in?, homes?}]}`

`kind` is one of **domain, goal, space, project, task, skill, curiosity**. A first set of domains: Self, Health, Home, Work, Money, Relationships, Fun, Creativity, Spirit, Purpose. `in` points up: a task to its project, a project to its goal and space, those to a domain. A skill or a curiosity may sit under any of them, or stand alone. `homes` are folders or addresses the person tied to a place. The app that keeps the person's list writes this file, or the person does. Nothing here changes it.

## Links
In this order:
1. The person's own choice wins, for a place or for none.
2. `sure`: they tied the address to it, or its whole name is in the title or at the top.
3. `ask`: a guess, from shared words or from what was open just before and after. Show it as a question. Never count it as fact.
4. Nothing fits: no link. No place is ever made up. A subject read about again and again comes back in `suggestions`, for the person to accept as a curiosity.

A project brings its goal, space and domain with it. Every link says why, and points at what it was read from.

## What stays hidden
- It is read through one of Capture's grants, so excluded windows, hidden apps, forgotten stretches and passwords were never there to leave out.
- Mail, messages and password apps are `private`: the app and the minutes, and no title, address or word.
- Conversations (Slack, Teams, Zoom) give a title and minutes. Messages are other people's words and are not kept as changes.
- **Only the summary may leave the computer** (`presence.work.summary`): names from the person's own map, app names, times and counts. No title, address or word from the screen. Guesses are left out.

## Known limits
- Only words that were on screen. A change nobody scrolled to is found when it is next seen.
- In a shared document it cannot tell who made a change.
- It reads words, not meaning: a page on worktops is not tied to "New kitchen" unless they share words.
- Tested on made-up screens only, not yet on a real Mac. Guesses (`ask`) are often wrong.
