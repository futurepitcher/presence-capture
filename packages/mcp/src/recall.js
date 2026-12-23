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

/** How much of two screens' words must be the same for them to be one screen seen twice. */
const SAME_SCREEN = 0.8;
/** How many different screens of an app are remembered, to tell a new one from one of them. */
const SCREENS_REMEMBERED = 4;

/** A screen's words, for telling whether it's one seen before: without those that are only digits, so a clock or a counter that ticked doesn't make a new screen. */
const screenWords = (text) => new Set((text.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => /\p{L}/u.test(w)));

/** Whether two screens' words are mostly the same: those in both, of those in either. */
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

function limitArg(value, fallback) {
  if (value == null) return fallback;
  if (!Number.isInteger(value) || value < 1) throw new RangeError('limit must be a whole number, 1 or more');
  return value;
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
  memory.exec('PRAGMA temp_store = MEMORY');
  return memory;
}

export function createRecall({ store, grantId }) {
  const memory = openMemory();
  memory.exec(`
    CREATE TABLE doc (
      capture_id TEXT PRIMARY KEY, sequence INTEGER NOT NULL, captured_at TEXT NOT NULL,
      capture_type TEXT NOT NULL, source TEXT, source_app TEXT, content TEXT, screen TEXT NOT NULL
    );
    CREATE INDEX doc_time ON doc (captured_at);
    CREATE VIRTUAL TABLE words USING fts5(capture_id UNINDEXED, content);
  `);
  let afterSequence = 0;
  let afterRevocation = 0;

  /**
   * The screens lately seen in each app: the first capture of each, when it was made, and its words.
   * A window whose clock ticks, or whose text grows, is captured again and again; each capture is
   * the screen of the first it's mostly the same as, made within the hour before it.
   */
  const screens = new Map();

  /** The screen a capture shows: the id of the first capture of it, which is its own when it's new. */
  function screenOf(p, content) {
    if (p.capture_type !== 'screen_text' || !content) return p.capture_id;
    const words = screenWords(content);
    const seen = screens.get(p.source_app) ?? [];
    const at = Date.parse(p.captured_at);
    const match = seen.find((s) => Math.abs(at - s.at) <= HOUR && sameScreen(s.words, words));
    if (match) return match.id;
    screens.set(p.source_app, [{ id: p.capture_id, at, words }, ...seen].slice(0, SCREENS_REMEMBERED));
    return p.capture_id;
  }

  const reader = () => store.createReader(grantId);

  /** New captures the grant admits, and revocations since the last look. */
  function refresh() {
    const latest = store.db.prepare('SELECT COALESCE(MAX(sequence), 0) AS s FROM capture_event').get().s;
    const insertDoc = memory.prepare(`
      INSERT INTO doc (capture_id, sequence, captured_at, capture_type, source, source_app, content, screen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (capture_id) DO NOTHING
    `);
    // Where each capture came from (the envelope doesn't say): dictation is the microphone too,
    // though its source_app is the app it was typed into.
    const sourceOf = store.db.prepare('SELECT source FROM capture_event WHERE capture_id = ?');
    const insertWords = memory.prepare('INSERT INTO words (capture_id, content) VALUES (?, ?)');
    while (afterSequence < latest) {
      const page = reader().read({ tool: 'index', query: 'index', afterSequence });
      if (page.length === 0) break;
      for (const { presence_capture_untrusted: { provenance: p, content } } of page) {
        insertDoc.run(p.capture_id, p.sequence, p.captured_at, p.capture_type, sourceOf.get(p.capture_id)?.source ?? null, p.source_app, content, screenOf(p, content));
        if (content) insertWords.run(p.capture_id, content);
        afterSequence = Math.max(afterSequence, p.sequence);
      }
    }
    // Every revocation since the last look, one that revoked nothing new
    // included, and what they revoked, read together: the cursor moves past
    // all of them, so none is taken for a change still to come.
    store.db.exec('BEGIN');
    let through;
    let revoked;
    try {
      through = store.db.prepare('SELECT COALESCE(MAX(sequence), 0) AS s FROM revocation').get().s;
      revoked = store.db.prepare(`
        SELECT rc.capture_id FROM revoked_capture rc JOIN revocation r USING (revocation_id)
        WHERE r.sequence > ? AND r.sequence <= ?
      `).all(afterRevocation, through);
      store.db.exec('COMMIT');
    } catch (err) {
      store.db.exec('ROLLBACK');
      throw err;
    }
    for (const { capture_id: id } of revoked) {
      memory.prepare('DELETE FROM doc WHERE capture_id = ?').run(id);
      memory.prepare('DELETE FROM words WHERE capture_id = ?').run(id);
    }
    // The words of a revoked screen go too: nothing of it stays in memory.
    if (revoked.length > 0) {
      const gone = new Set(revoked.map((r) => r.capture_id));
      for (const [app, seen] of screens) screens.set(app, seen.filter((s) => !gone.has(s.id)));
    }
    afterRevocation = Math.max(afterRevocation, through);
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

  function sessions() {
    const activity = memory.prepare("SELECT capture_id, captured_at, content FROM doc WHERE capture_type = 'activity' ORDER BY captured_at, sequence")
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
    search({ query, from, to, limit } = {}) {
      if (typeof query !== 'string') throw new RangeError('query must be text');
      const words = query.match(/[\p{L}\p{N}]+/gu) ?? [];
      if (words.length === 0) return serve('search', query, []);
      const match = words.map((w) => `"${w}"`).join(' OR ');
      const rows = memory.prepare(`
        WITH hit AS MATERIALIZED (
          SELECT words.capture_id, bm25(words) AS score, doc.sequence, doc.screen
          FROM words JOIN doc ON doc.capture_id = words.capture_id
          WHERE words MATCH ? AND doc.captured_at >= ? AND doc.captured_at <= ?
        ), best AS (
          SELECT capture_id, score, sequence, ROW_NUMBER() OVER (PARTITION BY screen ORDER BY score, sequence DESC) AS place FROM hit
        )
        SELECT capture_id FROM best WHERE place = 1 ORDER BY score, sequence DESC LIMIT ?
      `).all(match, timeArg(from, 'from', '0000-01-01T00:00:00.000Z'), timeArg(to, 'to', '9999-12-31T23:59:59.999Z'), limitArg(limit, 10));
      return serve('search', query, ids(rows));
    },

    /** The newest captures first. */
    recent({ limit } = {}) {
      return serve('recent', 'recent', ids(memory.prepare('SELECT capture_id FROM doc ORDER BY sequence DESC LIMIT ?').all(limitArg(limit, 10))));
    },

    /** Everything captured between two times, in the order captured. */
    timeline({ from, to, limit } = {}) {
      const end = timeArg(to, 'to', new Date().toISOString());
      const start = timeArg(from, 'from', new Date(Date.parse(end) - HOUR).toISOString());
      const rows = memory.prepare('SELECT capture_id FROM doc WHERE captured_at >= ? AND captured_at <= ? ORDER BY captured_at, sequence LIMIT ?')
        .all(start, end, limitArg(limit, 100));
      return serve('timeline', `${start}/${end}`, ids(rows));
    },

    /** What was said between two times, in order: from the microphone (input), this Mac (output), or both. */
    transcript({ from, to, device, limit } = {}) {
      if (device != null && device !== 'input' && device !== 'output') throw new RangeError('device must be input or output');
      const end = timeArg(to, 'to', new Date().toISOString());
      const start = timeArg(from, 'from', new Date(Date.parse(end) - HOUR).toISOString());
      // The microphone is ambient speech from it and dictation; this Mac is what it played.
      const which = { input: "AND (source_app = 'input' OR source = 'dictation')", output: "AND source_app = 'output'" }[device] ?? '';
      const rows = memory.prepare(`
        SELECT capture_id FROM doc WHERE capture_type = 'audio_transcript' AND captured_at >= ? AND captured_at <= ? ${which}
        ORDER BY captured_at, sequence LIMIT ?
      `).all(start, end, limitArg(limit, 100));
      return serve('transcript', `${start}/${end}/${device ?? ''}`, ids(rows));
    },

    /**
     * What the person is doing now: the latest session; the latest activity,
     * which says so if the person is idle or locked now; the session's latest
     * screen text; and everything said in the five minutes before this call,
     * newest first, so a grant's row cap drops the oldest.
     */
    now() {
      return consistent(() => {
        const session = sessions().at(-1) ?? null;
        const end = session?.ended_at ?? '9999-12-31T23:59:59.999Z';
        const latest = memory.prepare("SELECT capture_id FROM doc WHERE capture_type = 'activity' ORDER BY captured_at DESC, sequence DESC LIMIT 1").get();
        const screen = memory.prepare(`
          SELECT capture_id FROM doc WHERE capture_type = 'screen_text' AND captured_at >= ? AND captured_at < ?
          ORDER BY captured_at DESC, sequence DESC LIMIT 1
        `).get(session?.started_at ?? '9999-12-31T23:59:59.999Z', end);
        const said = memory.prepare(`
          SELECT capture_id FROM doc WHERE capture_type = 'audio_transcript' AND captured_at >= ?
          ORDER BY captured_at DESC, sequence DESC
        `).all(new Date(Date.now() - 5 * 60_000).toISOString());
        // With no session yet (only idle or locked time so far), the latest activity still says so.
        const wanted = [...new Set([session?.capture_ids.at(-1), latest?.capture_id, screen?.capture_id, ...said.map((r) => r.capture_id)].filter(Boolean))];
        return { session, envelopes: serve('now', 'now', wanted) };
      });
    },

    /**
     * One session, by id, and everything captured during it, in order: from
     * its start up to, not including, the capture that ended it.
     */
    session({ id, limit } = {}) {
      if (typeof id !== 'string') throw new RangeError('id must be a session id');
      const max = limitArg(limit, 100);
      return consistent(() => {
        const session = sessions().find((s) => s.id === id) ?? null;
        if (!session) return { session: null, envelopes: serve('session', id, []) };
        const rows = memory.prepare('SELECT capture_id FROM doc WHERE captured_at >= ? AND captured_at < ? ORDER BY captured_at, sequence LIMIT ?')
          .all(session.started_at, session.ended_at ?? '9999-12-31T23:59:59.999Z', max);
        return { session, envelopes: serve('session', id, ids(rows)) };
      });
    },
  };

  /**
   * A session answer computed from memory and served through the grant, with
   * nothing revoked in between: a session is derived from several captures,
   * and the store only re-checks the envelopes it serves. If anything was
   * revoked meanwhile, memory is brought up to date and the answer computed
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
    /** Runs a tool, after bringing memory up to date with the store. */
    call(name, args) {
      // Its own six, and nothing an object inherits (`constructor`, `toString`).
      if (typeof name !== 'string' || !Object.hasOwn(tools, name)) throw new Error(`unknown tool: ${name}`);
      const tool = tools[name];
      refresh();
      return tool(args ?? {});
    },
    close: () => memory.close(),
  };
}
