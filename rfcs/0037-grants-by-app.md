# RFC 0037, second part: Grants by app

- **Status:** Draft
- **Author:** Claude, for Christopher Pitcher
- **Opened:** 2026-12-23
- **Affects:** spec | driver protocol

## Summary

A grant can name the apps an agent reads, or the apps it never does. Two
optional columns on `grant_record`, `apps` and `hidden_apps`, and two optional
fields on the driver's `issue_grant`, with the same names.

## Motivation

Exclusions decide what's captured at all, for everyone. There's no way to keep
something for yourself and one agent, but not another: a coding agent has no use
for your messages, and today it gets them unless you stop capturing them. People
who weigh connecting an agent ask this first.

## Design

As [SCHEMA.md](../docs/spec/SCHEMA.md) states it, under `grant_record`. In short:

- Both are lists of `source_app` values, compared without regard to ASCII case.
- `apps` defaults to `["*"]`, any app. Named apps admit only captures from them,
  so a capture with no `source_app` isn't admitted.
- `hidden_apps` defaults to `[]`, and wins over `apps`. A capture with no
  `source_app` isn't hidden, since nothing says where it came from.
- An `activity` capture they don't admit is served **withheld**: when, and
  whether active, idle or locked, but no app, window or address.
- The MCP server leaves out a withheld capture that says the same as the activity
  before it, so changing windows there doesn't show in an answer. The store serves
  them all: which one is the first can change with a Forget, and only the reader
  can work it out anew.

Every read goes through this, in the store, below any tool: by sequence, by id,
and a projection's outputs. A withheld capture's outputs are not served.

## Conformance

In `conformance/store/read.test.js`: a grant limited to apps, one kept from an
app, one that names and hides the same app, and one with neither. A store that
gets it wrong serves the hidden app's text, names it, or answers a substring only
its text holds. In the MCP conformance: a session in a hidden app has no name, its
screen text isn't found or opened, and the session before it ends when it began.

## Privacy and security

It only narrows what a grant serves, and the default is what every grant did
before. The one thing served of a hidden app is that time was spent in some app
the grant doesn't show. That's the choice already made for an app excluded from
capture. Leaving the time out would make an agent say the app before went on
through it, which is wrong. An agent can also count what it
wasn't given, from the gaps in `sequence`, as it can with any other limit of a grant.

A list that can't be read is refused by the schema (a CHECK), and by the native
store, which serves nothing rather than take it as an empty one.

It doesn't follow content across apps: a message quoted in an email is the
email's. [Known limits](../docs/known-limits.md#agents-and-the-log) says so.

## Alternatives

- **Privacy levels per app:** a level is fixed at capture and the same for every
  agent, so it can't say "this agent, not that one".
- **`sources`:** it's the capture's kind of source (`screen`, `ambient_audio`),
  not the app.
- **Names in place of bundle ids:** two apps can share one, and an app can change
  its own. `pcap` takes a short name only when it fits one app captured.

## Compatibility

Migration 012 adds the columns with defaults, so a grant issued before it reads
what it did. An implementation without it can't open a store with it as a
conformant one, as with any migration. No envelope field changes.

## In the app

The Connect window offers the choice too: **Hide Apps…** lists the apps with
captures. It starts from every app, or from what the connection it replaces hid.
It hides apps only. Limiting an agent to named apps (`apps`) is left to `pcap`,
and the window keeps such a limit and says so.

## Open question

Should an agent start from every app, as now, or should the window ask first?
