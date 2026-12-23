/**
 * What a reader recalls from (ADR 0008): every capture its grant admits,
 * unsealed into memory and nowhere else. Keyword search is SQLite FTS5 in
 * `:memory:`; sessions are computed from activity when asked for.
 *
 * It's built by reading through the grant, so the store enforces the grant and
 * records every row the reader unsealed in the egress log (tool `index`). It's
 * kept current on each call: captures after the last one read, and revocations
 * after the last one seen, which are evicted. Whatever it ranks is then served
 * by id through the grant again, so nothing it holds is ever served without
 * the store's say: a capture revoked or a grant withdrawn since serves nothing.
 */

import { DatabaseSync } from 'node:sqlite';
import { sessionsOf } from '@presence-capture/schema';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How far back `search` and `recent` look when no time is given. */
const LOOK_BACK = 30 * DAY;
/** The longest detour a session takes in (packages/schema/src/sessions.js). */
const INTERRUPTION = 30_000;
const YEAR_ZERO = Date.parse('0000-01-01T00:00:00.000Z');

/** A word: letters and digits, as the index splits text. */
const WORD = /[\p{L}\p{N}]+/gu;

/** What a session's id is: this, then the id of the activity capture that began it (sessions.js). */
const SESSION_ID = 'ses_';

/** How much of two screens' words must be the same for them to be one screen seen twice. */
const SAME_SCREEN = 0.9;
/** How many different screens of an app, or of a page, are remembered, to tell a new one from one of them. */
const SCREENS_REMEMBERED = 4;

/** A screen's words, for telling whether it's one seen before: without the numbers of a time (10:42), so a clock that ticked doesn't make a new screen. */
function screenWords(text) {
  const words = new Set();
  for (const { 0: word, index } of text.matchAll(WORD)) {
    const ofATime = /^\p{N}+$/u.test(word)
      && (/^:\p{N}/u.test(text.slice(index + word.length, index + word.length + 3)) || /\p{N}:$/u.test(text.slice(Math.max(0, index - 3), index)));
    // A letter with its accent is one, whether it's written as one character or two.
    if (!ofATime) words.add(word.normalize('NFC'));
  }
  return words;
}

/** Whether two screens' words are nearly the same: those in both, of those in either. */
function sameScreen(a, b) {
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  if (small.size === 0 || small.size < SAME_SCREEN * large.size) return false;
  let both = 0;
  for (const word of small) if (large.has(word)) both += 1;
  return both >= SAME_SCREEN * (a.size + b.size - both);
}

/** Raised when what an answer was computed from kept changing while it was served: ask again. */
export class ChangedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ChangedError';
  }
}

// A date and a time to the second (a fraction allowed), with a zone: Z, or an offset of hours and
// minutes. The same pattern pcap-mcp checks (Recall.swift), so both take the same times.
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:?\d{2})$/;

/** A time argument, as the store writes times; RangeError for anything else. */
function timeArg(value, name, fallback) {
  if (value == null) return fallback;
  // A lowercase z, and an offset written without its colon (-0700), put as Date reads them.
  const date = typeof value === 'string' && ISO_TIME.test(value)
    ? new Date(value.replace(/z$/, 'Z').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
    : new Date(NaN);
  if (Number.isNaN(date.getTime())) throw new RangeError(`${name} must be an ISO 8601 time`);
  return date.toISOString();
}

/**
 * `from`, by default so many hours before `end`. A page that goes on from the
 * last starts where that ended (`position`): an hour before now has moved on
 * since, and would skip some.
 */
const startArg = (from, end, hours, position) =>
  timeArg(from, 'from', position[0] === '' ? before(end, hours * HOUR) : position[0]);

/** A time so many milliseconds before another, as the store writes times. */
const before = (time, ms) => new Date(Math.max(Date.parse(time) - ms, YEAR_ZERO)).toISOString();

/** Part of an app's name to look for; null for every app. */
function appArg(value) {
  if (value == null) return null;
  if (typeof value !== 'string' || value === '') throw new RangeError('app must be text');
  return value;
}

/** How many characters of captured text an answer may hold in all; null for as many as there are. */
function maxCharsArg(value) {
  if (value == null) return null;
  if (!Number.isInteger(value) || value < 1) throw new RangeError('max_chars must be a whole number, 1 or more');
  return value;
}

/**
 * Cuts the captured text in an answer to `max` characters (code points) in
 * all. The short ones are kept whole, and the long ones share what's left
 * equally. A text that's cut says how long it was (`truncated_from`), and is
 * its beginning, or for a search the part around the first word it was found by.
 */
function fit(envelopes, max, words = []) {
  const texts = envelopes.map((e) => [...(e.presence_capture_untrusted.content ?? '')]);
  if (texts.reduce((sum, t) => sum + t.length, 0) <= max) return envelopes;
  const room = new Array(texts.length).fill(0);
  let left = max;
  const shortestFirst = texts.map((_, i) => i).sort((a, b) => texts[a].length - texts[b].length || a - b);
  shortestFirst.forEach((i, done) => {
    room[i] = Math.min(texts[i].length, Math.floor(left / (texts.length - done)));
    left -= room[i];
  });
  return envelopes.map((e, i) => {
    const text = texts[i];
    if (room[i] === text.length) return e;
    // A quarter of it before the word, so what led up to it shows too.
    const start = Math.max(0, Math.min(firstWord(text, words) - Math.floor(room[i] / 4), text.length - room[i]));
    return { presence_capture_untrusted: { ...e.presence_capture_untrusted, content: text.slice(start, start + room[i]).join(''), truncated_from: text.length } };
  });
}

/** Where the first of these words is in a text, given and answered in characters; 0 when none is. */
function firstWord(text, words) {
  // As the index matches a word: in any case, and with or without its accents.
  const plain = (word) => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const wanted = new Set(words.map(plain));
  if (wanted.size === 0) return 0;
  for (let i = 0; i < text.length;) {
    let end = i;
    while (end < text.length && /[\p{L}\p{N}]/u.test(text[end])) end += 1;
    if (end > i && wanted.has(plain(text.slice(i, end).join('')))) return i;
    i = end + 1;
  }
  return 0;
}

function limitArg(value, fallback) {
  if (value == null) return fallback;
  if (!Number.isInteger(value) || value < 1) throw new RangeError('limit must be a whole number, 1 or more');
  // No store holds a billion, and SQLite takes no number past its own.
  return Math.min(value, 1_000_000_000);
}

/**
 * @param {{store: object, grantId: string}} options  an open store and the
 *   grant this reader recalls under
 */
/**
 * An SQLite database in memory and nowhere else: its temporary storage too
 * (temp_store), so a large sort over unsealed content never spills to a file
 * outside the store's directory, where no revocation reaches it.
 */
export function openMemory() {
  const memory = new DatabaseSync(':memory:');
  // What's deleted is overwritten, not left in a page no longer used.
  memory.exec('PRAGMA temp_store = MEMORY; PRAGMA secure_delete = ON');
  return memory;
}

/** Runs `body` in one transaction, undone if it fails. */
function inOne(memory, body) {
  memory.exec('BEGIN');
  try {
    body();
    memory.exec('COMMIT');
  } catch (err) {
    memory.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Drops the words of these rows from the index. By their row: by anything else, FTS5 reads the whole
 * index for each. It only marks a deleted row's words as gone until its index is merged, so it's
 * merged now.
 */
export function forgetWords(memory, rows) {
  const drop = memory.prepare('DELETE FROM words WHERE rowid = ?');
  inOne(memory, () => {
    for (const row of rows) drop.run(row);
  });
  memory.exec("INSERT INTO words (words) VALUES ('optimize')");
}

export function createRecall({ store, grantId }) {
  const memory = openMemory();
  memory.exec(`
    CREATE TABLE doc (
      capture_id TEXT PRIMARY KEY, sequence INTEGER NOT NULL, captured_at TEXT NOT NULL,
      capture_type TEXT NOT NULL, source TEXT, source_app TEXT, content TEXT, screen TEXT NOT NULL
    );
    CREATE TABLE gone (capture_id TEXT PRIMARY KEY, captured_at TEXT NOT NULL, sequence INTEGER NOT NULL);
    CREATE INDEX doc_time ON doc (captured_at);
    CREATE INDEX doc_activity ON doc (captured_at, sequence) WHERE capture_type = 'activity';
    -- What the tools answer from. Activity with no app named (excluded, or in an app the grant
    -- hides) that says the same as the activity before it is left out: it would show each change of
    -- window there. Worked out when asked, so it holds after a Forget.
    CREATE VIEW shown AS SELECT rowid AS row, * FROM doc WHERE NOT (
      capture_type = 'activity' AND source_app IS NULL AND content IS (
        SELECT b.content FROM doc b WHERE b.capture_type = 'activity' AND (b.captured_at, b.sequence) < (doc.captured_at, doc.sequence)
        ORDER BY b.captured_at DESC, b.sequence DESC LIMIT 1));
    -- A capture's words are in the row its doc is in.
    CREATE VIRTUAL TABLE words USING fts5(content);
  `);
  let afterSequence = 0;
  let afterRevocation = 0;
  /** Memory holds what was captured from this time on; null before anything is read. */
  let loadedFrom = null;
  /** How far back it was being taken when a read failed, if one did: until it's there, there's a gap. */
  let unfinished = null;

  /**
   * The screens lately seen in each app, at each address: the first capture of each, when it was
   * made, and its words. A window whose clock ticks, or whose text grows, is captured again and
   * again; each capture is the screen of the first it's nearly the same as, made within an hour of it.
   */
  const latestScreens = new Map();

  /** The screen a capture shows: the id of the first capture of it, which is its own when it's new. */
  function screenOf(p, content, screens) {
    if (p.capture_type !== 'screen_text' || !content) return p.capture_id;
    const words = screenWords(content);
    const place = `${p.source_app ?? ''}\n${p.source_url ?? ''}`;
    const seen = screens.get(place) ?? [];
    const at = Date.parse(p.captured_at);
    const match = seen.find((s) => Math.abs(at - s.at) <= HOUR && sameScreen(s.words, words));
    if (match) return match.id;
    screens.set(place, [{ id: p.capture_id, at, words }, ...seen].slice(0, SCREENS_REMEMBERED));
    return p.capture_id;
  }

  const reader = () => store.createReader(grantId);

  /** Takes a page of what the grant admits into memory. In one transaction: FTS5 writes a segment for each. */
  function remember(page, screens) {
    const insertDoc = memory.prepare(`
      INSERT INTO doc (capture_id, sequence, captured_at, capture_type, source, source_app, content, screen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (capture_id) DO NOTHING
    `);
    const insertWords = memory.prepare('INSERT INTO words (rowid, content) VALUES (?, ?)');
    // Where each capture came from (the envelope doesn't say): dictation is the microphone too, though
    // its source_app is the app it was typed into. Read first: only memory is touched once it's begun.
    const sourceOf = store.db.prepare('SELECT source FROM capture_event WHERE capture_id = ?');
    const captures = page.map(({ presence_capture_untrusted: { provenance: p, content } }) => ({ p, content, source: sourceOf.get(p.capture_id)?.source ?? null }));
    inOne(memory, () => {
      for (const { p, content, source } of captures) {
        const { lastInsertRowid: row, changes } = insertDoc.run(p.capture_id, p.sequence, p.captured_at, p.capture_type, source, p.source_app, content, screenOf(p, content, screens));
        if (content && changes > 0) insertWords.run(row, content);
      }
    });
  }

  const revocations = () => store.db.prepare('SELECT COALESCE(MAX(sequence), 0) AS s FROM revocation').get().s;

  /** The next page of captures to remember. Empty only when none are left, not when all of a page was revoked as it was read. */
  function pageOf(request) {
    for (;;) {
      const revoked = revocations();
      const page = reader().read({ tool: 'index', query: 'index', ...request });
      if (page.length > 0 || revocations() === revoked) return page;
    }
  }

  /**
   * Brings memory up to date: what was captured from `from` on (and from as far back as was asked
   * for before), as the grant admits it, and revocations since the last look. Only as much as a
   * question needs is read: a year unsealed for each agent that starts takes a while, and the egress
   * log names every capture read.
   */
  function refresh(wanted = loadedFrom) {
    const from = unfinished !== null && (wanted === null || unfinished < wanted) ? unfinished : wanted;
    if (loadedFrom === null && from !== null) {
      // What was revoked by now is never read, however long the list: only what's revoked from here on can be in memory.
      afterRevocation = revocations();
      loadedFrom = from;
    }
    if (from !== null && from < loadedFrom) {
      // Further back, up to what memory has: anything newer in sequence is read below.
      const screens = new Map();
      unfinished = from;
      for (let after = 0; after < afterSequence;) {
        const page = pageOf({ afterSequence: after, capturedFrom: from, capturedBefore: loadedFrom });
        const older = page.filter((e) => e.presence_capture_untrusted.provenance.sequence <= afterSequence);
        if (older.length === 0) break;
        remember(older, screens);
        after = older.at(-1).presence_capture_untrusted.provenance.sequence;
      }
      loadedFrom = from;
      unfinished = null;
    }
    // With nothing asked for yet, there's nothing to bring up to date.
    const latest = loadedFrom === null ? 0 : store.db.prepare('SELECT COALESCE(MAX(sequence), 0) AS s FROM capture_event').get().s;
    while (afterSequence < latest) {
      const page = pageOf({ afterSequence, capturedFrom: loadedFrom });
      remember(page, latestScreens);
      // None left: what's between is older than memory goes, or not the grant's to read.
      afterSequence = page.at(-1)?.presence_capture_untrusted.provenance.sequence ?? latest;
    }
    // Every revocation since the last look, one that revoked nothing new
    // included, and what they revoked, read together: the cursor moves past
    // all of them, so none is taken for a change still to come.
    store.db.exec('BEGIN');
    let through;
    let revoked;
    try {
      through = revocations();
      revoked = store.db.prepare(`
        SELECT rc.capture_id FROM revoked_capture rc JOIN revocation r USING (revocation_id)
        WHERE r.sequence > ? AND r.sequence <= ?
      `).all(afterRevocation, through);
      store.db.exec('COMMIT');
    } catch (err) {
      store.db.exec('ROLLBACK');
      throw err;
    }
    // Some may be of captures memory never had.
    const rowOf = memory.prepare('SELECT rowid AS row FROM doc WHERE capture_id = ?');
    const held = revoked.map((r) => ({ id: r.capture_id, row: rowOf.get(r.capture_id)?.row })).filter((r) => r.row !== undefined);
    for (const { id } of held) {
      // Where it was, never what: a reader paging through a day goes on from a capture forgotten since.
      memory.prepare('INSERT OR IGNORE INTO gone SELECT capture_id, captured_at, sequence FROM doc WHERE capture_id = ?').run(id);
      memory.prepare('DELETE FROM doc WHERE capture_id = ?').run(id);
    }
    if (held.length > 0) {
      forgetWords(memory, held.map((r) => r.row));
      // And a screen's words, remembered besides: nothing of them stays in memory.
      const gone = new Set(held.map((r) => r.id));
      for (const [place, seen] of latestScreens) latestScreens.set(place, seen.filter((s) => !gone.has(s.id)));
    }
    afterRevocation = Math.max(afterRevocation, through);
  }

  /** Memory from `start` on, and a day before it, which says what was already on the screen, and under way, by then. */
  const reach = (start) => refresh(before(start, DAY));

  /** As `reach`, and the whole of the session under way at `start`, however long before it began. */
  function reachSession(start) {
    const earlier = () => reader().newest({ captureType: 'activity', capturedBefore: loadedFrom });
    reach(start);
    // What was under way is what the last activity before says, however long before.
    if (!memory.prepare("SELECT 1 FROM doc WHERE capture_type = 'activity' AND captured_at < ? LIMIT 1").get(start)) {
      const last = earlier();
      if (last !== null) reach(last);
    }
    for (let step = DAY; ; step *= 2) {
      const first = memory.prepare("SELECT captured_at FROM doc WHERE capture_type = 'activity' ORDER BY captured_at LIMIT 1").get()?.captured_at;
      const under = sessions().find((s) => s.ended_at === null || s.ended_at > start);
      // Something else came first, for longer than an interruption a session takes in (cases/sessions.json).
      if (!under || Date.parse(under.started_at) - Date.parse(first) >= INTERRUPTION) return;
      const last = earlier();
      if (last === null) return;
      const from = before(first, step);
      reach(from < last ? from : last);
    }
  }

  /**
   * Where `search` and `recent` start when no time is given: 30 days before the newest capture the grant
   * admits, or before `until` if that's sooner.
   */
  function lookBack(until = '9999-12-31T23:59:59.999Z') {
    const newest = reader().newest() ?? new Date().toISOString();
    return before(until < newest ? until : newest, LOOK_BACK);
  }

  /**
   * Served by id, through the grant, in the order ranked. Every answer goes
   * through here, an empty one too, so every answer is authorized and
   * recorded.
   */
  const serve = (tool, query, captureIds) => reader().readCaptures({ tool, query, captureIds });

  /** Whether anything was revoked since memory was last brought up to date. */
  const revokedSinceRefresh = () =>
    store.db.prepare('SELECT 1 FROM revocation WHERE sequence > ? LIMIT 1').get(afterRevocation) !== undefined;
  const ids = (rows) => rows.map((r) => r.capture_id);

  /** Only an app whose name holds these letters, in any case. The app is a bundle ID, so "safari" finds com.apple.Safari. */
  const inApp = (app) => (app === null ? { clause: '', params: [] } : { clause: "AND instr(lower(COALESCE(source_app, '')), lower(?)) > 0", params: [app] });

  /**
   * Where a capture is: its time and sequence. One not in memory (from further back, or read by this
   * server before it was last started) is looked up through the grant; one the grant doesn't give is null.
   */
  function place(captureId) {
    const at = memory.prepare(`
      SELECT captured_at, sequence FROM doc WHERE capture_id = ? UNION ALL SELECT captured_at, sequence FROM gone WHERE capture_id = ?
    `).get(captureId, captureId) ?? reader().readCaptures({ tool: 'index', query: 'index', captureIds: [captureId] })[0]?.presence_capture_untrusted.provenance;
    return at ? [at.captured_at, at.sequence] : null;
  }

  /** Where a page starts: just after the capture the last page ended with, or at the beginning. */
  function afterArg(value) {
    if (value == null) return ['', 0];
    const at = typeof value === 'string' ? place(value) : null;
    if (!at) throw new RangeError('after must be the id of a capture this server has read');
    return at;
  }

  /**
   * A page of captures, in order: `rows` holds one more than was asked for
   * when there's more. `next` is the last capture served, when others follow
   * it: past the limit asked for, or past the grant's own cap.
   */
  function page(tool, query, rows, max) {
    const wanted = ids(rows);
    const served = serve(tool, query, wanted.slice(0, max));
    const last = served.at(-1)?.presence_capture_untrusted.provenance.capture_id;
    return { served, next: last !== undefined && wanted.indexOf(last) < wanted.length - 1 ? last : null };
  }

  function sessions() {
    const activity = memory.prepare("SELECT capture_id, captured_at, content FROM shown WHERE capture_type = 'activity' ORDER BY captured_at, sequence")
      .all()
      .map((r) => {
        let seen = {};
        try {
          seen = JSON.parse(r.content ?? '{}');
        } catch {
          seen = {};
        }
        return { id: r.capture_id, at: r.captured_at, state: seen.state ?? 'active', app: seen.app, window: seen.window, excluded: seen.excluded === true };
      });
    return sessionsOf(activity, { now: new Date().toISOString() });
  }

  const tools = {
    /** Keyword search, ranked by BM25: any word of the query. Of one screen captured many times, the best match alone. */
    search({ query, from, to, app, limit } = {}) {
      if (typeof query !== 'string') throw new RangeError('query must be text');
      const words = query.match(WORD) ?? [];
      const only = inApp(appArg(app));
      const [since, until, max] = [timeArg(from, 'from', null), timeArg(to, 'to', '9999-12-31T23:59:59.999Z'), limitArg(limit, 10)];
      if (words.length === 0) return { answer: serve('search', query, []) };
      const start = since ?? lookBack(until);
      reach(start);
      const match = words.map((w) => `"${w}"`).join(' OR ');
      const rows = memory.prepare(`
        WITH hit AS MATERIALIZED (
          SELECT doc.capture_id, bm25(words) AS score, doc.sequence, doc.screen
          FROM words JOIN shown AS doc ON doc.row = words.rowid
          WHERE words MATCH ? AND doc.captured_at >= ? AND doc.captured_at <= ? ${only.clause}
        ), best AS (
          SELECT capture_id, score, sequence, ROW_NUMBER() OVER (PARTITION BY screen ORDER BY score, sequence DESC) AS place FROM hit
        )
        SELECT capture_id FROM best WHERE place = 1 ORDER BY score, sequence DESC LIMIT ?
      `).all(match, start, until, ...only.params, max);
      return { answer: serve('search', query, ids(rows)), lookedBackTo: since === null && rows.length < max ? start : null };
    },

    /** The newest captures first. */
    recent({ app, limit } = {}) {
      const only = inApp(appArg(app));
      const max = limitArg(limit, 10);
      const start = lookBack();
      reach(start);
      const rows = memory.prepare(`SELECT capture_id FROM shown WHERE captured_at >= ? ${only.clause} ORDER BY sequence DESC LIMIT ?`).all(start, ...only.params, max);
      return { answer: serve('recent', 'recent', ids(rows)), lookedBackTo: rows.length < max ? start : null };
    },

    /** Everything captured between two times, in the order captured. */
    timeline({ from, to, app, after, limit } = {}) {
      const end = timeArg(to, 'to', new Date().toISOString());
      const position = afterArg(after);
      const start = startArg(from, end, 1, position);
      const only = inApp(appArg(app));
      const max = limitArg(limit, 100);
      reach(start);
      return consistent(() => {
        const rows = memory.prepare(`
          SELECT capture_id FROM shown WHERE captured_at >= ? AND captured_at <= ? AND (captured_at, sequence) > (?, ?) ${only.clause}
          ORDER BY captured_at, sequence LIMIT ?
        `).all(start, end, ...position, ...only.params, max + 1);
        const { served, next } = page('timeline', `${start}/${end}`, rows, max);
        return { answer: served, next };
      });
    },

    /** What was said between two times, in order: from the microphone (input), this Mac (output), or both. */
    transcript({ from, to, device, after, limit } = {}) {
      if (device != null && device !== 'input' && device !== 'output') throw new RangeError('device must be input or output');
      const end = timeArg(to, 'to', new Date().toISOString());
      const position = afterArg(after);
      const start = startArg(from, end, 1, position);
      // The microphone is ambient speech from it and dictation; this Mac is what it played.
      const which = { input: "AND (source_app = 'input' OR source = 'dictation')", output: "AND source_app = 'output'" }[device] ?? '';
      const max = limitArg(limit, 100);
      reach(start);
      return consistent(() => {
        const rows = memory.prepare(`
          SELECT capture_id FROM shown WHERE capture_type = 'audio_transcript' AND captured_at >= ? AND captured_at <= ? AND (captured_at, sequence) > (?, ?) ${which}
          ORDER BY captured_at, sequence LIMIT ?
        `).all(start, end, ...position, max + 1);
        const { served, next } = page('transcript', `${start}/${end}/${device ?? ''}`, rows, max);
        return { answer: served, next };
      });
    },

    /**
     * What the person is doing now: the latest session; the latest activity,
     * which says so if the person is idle or locked now; the session's latest
     * screen text; and everything said in the five minutes before this call,
     * newest first, so a grant's row cap drops the oldest.
     */
    now() {
      const start = lookBack();
      reachSession(start);
      return consistent(() => {
        // Of the last 30 days, as search is, whatever memory holds: older than that isn't now.
        const session = sessions().filter((s) => s.ended_at === null || s.ended_at > start).at(-1) ?? null;
        const end = session?.ended_at ?? '9999-12-31T23:59:59.999Z';
        const latest = memory.prepare("SELECT capture_id FROM shown WHERE capture_type = 'activity' ORDER BY captured_at DESC, sequence DESC LIMIT 1").get();
        const screen = memory.prepare(`
          SELECT capture_id FROM shown WHERE capture_type = 'screen_text' AND captured_at >= ? AND captured_at < ?
          ORDER BY captured_at DESC, sequence DESC LIMIT 1
        `).get(session?.started_at ?? '9999-12-31T23:59:59.999Z', end);
        const said = memory.prepare(`
          SELECT capture_id FROM shown WHERE capture_type = 'audio_transcript' AND captured_at >= ?
          ORDER BY captured_at DESC, sequence DESC
        `).all(new Date(Date.now() - 5 * 60_000).toISOString());
        // With no session yet (only idle or locked time so far), the latest activity still says so.
        const wanted = [...new Set([session?.capture_ids.at(-1), latest?.capture_id, screen?.capture_id, ...said.map((r) => r.capture_id)].filter(Boolean))];
        return { answer: { session, envelopes: serve('now', 'now', wanted) } };
      });
    },

    /**
     * One session, by id, and everything captured during it, in order: from
     * its start up to, not including, the capture that ended it.
     */
    session({ id, after, limit } = {}) {
      if (typeof id !== 'string') throw new RangeError('id must be a session id');
      const max = limitArg(limit, 100);
      const start = afterArg(after);
      const began = id.startsWith(SESSION_ID) ? place(id.slice(SESSION_ID.length)) : null;
      if (began) reachSession(began[0]);
      return consistent(() => {
        const session = sessions().find((s) => s.id === id) ?? null;
        if (!session) return { answer: { session: null, envelopes: serve('session', id, []) } };
        const rows = memory.prepare(`
          SELECT capture_id FROM shown WHERE captured_at >= ? AND captured_at < ? AND (captured_at, sequence) > (?, ?)
          ORDER BY captured_at, sequence LIMIT ?
        `).all(session.started_at, session.ended_at ?? '9999-12-31T23:59:59.999Z', ...start, max + 1);
        const { served, next } = page('session', id, rows, max);
        return { answer: { session, envelopes: served }, next };
      });
    },

    /**
     * The sessions under way between two times (by default the last day),
     * oldest first: each one's id and times, and in the same order the
     * activity capture that began it, which says what it was.
     */
    sessions({ from, to, app, after, limit } = {}) {
      const end = timeArg(to, 'to', new Date().toISOString());
      const max = limitArg(limit, 100);
      const only = inApp(appArg(app));
      if (after != null && (typeof after !== 'string' || !after.startsWith(SESSION_ID))) throw new RangeError('after must be a session id');
      const [afterAt, afterSequence] = afterArg(after?.slice(SESSION_ID.length));
      const start = startArg(from, end, 24, [afterAt, afterSequence]);
      reachSession(start);
      return consistent(() => {
        const first = memory.prepare(`SELECT sequence FROM shown WHERE capture_id = ? ${only.clause}`);
        const wanted = sessions().filter((s) => {
          if (s.started_at > end || (s.ended_at !== null && s.ended_at <= start) || s.started_at < afterAt) return false;
          const began = first.get(s.id.slice(SESSION_ID.length), ...only.params);
          return began !== undefined && (s.started_at > afterAt || began.sequence > afterSequence);
        }).slice(0, max + 1);
        const { served, next } = page('sessions', `${start}/${end}`, wanted.map((s) => ({ capture_id: s.id.slice(SESSION_ID.length) })), max);
        const began = new Set(served.map((e) => SESSION_ID + e.presence_capture_untrusted.provenance.capture_id));
        return {
          answer: {
            sessions: wanted.filter((s) => began.has(s.id)).map(({ id, started_at, ended_at }) => ({ id, started_at, ended_at })),
            envelopes: served,
          },
          next: next && SESSION_ID + next,
        };
      });
    },
  };

  /**
   * An answer computed from memory and served through the grant, with nothing
   * revoked in between: a session is derived from several captures, and a page
   * says whether there's more, while the store only re-checks the envelopes it
   * serves. If anything was revoked meanwhile, memory is brought up to date and the answer computed
   * again.
   */
  function consistent(answer) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = answer();
      if (!revokedSinceRefresh()) return result;
      refresh();
    }
    // Never an answer known to be stale: the caller can ask again.
    throw new ChangedError('captures were revoked while this was being answered, three times over: ask again');
  }

  return {
    /**
     * Runs a tool, which brings memory up to date with the store as far back as it needs. Its
     * answer; `next`, where to go on from (as `after`) when there's more; and `lookedBackTo`, how
     * far back it looked when nobody said and it found less than was asked for.
     */
    call(name, args) {
      // Its own, and nothing an object inherits (`constructor`, `toString`).
      if (typeof name !== 'string' || !Object.hasOwn(tools, name)) throw new Error(`unknown tool: ${name}`);
      const tool = tools[name];
      const max = maxCharsArg(args?.max_chars);
      const { answer, next = null, lookedBackTo = null } = tool(args ?? {});
      if (max === null) return { answer, next, lookedBackTo };
      const words = name === 'search' ? args.query.match(WORD) ?? [] : [];
      return { answer: Array.isArray(answer) ? fit(answer, max, words) : { ...answer, envelopes: fit(answer.envelopes, max) }, next, lookedBackTo };
    },
    close: () => memory.close(),
  };
}
