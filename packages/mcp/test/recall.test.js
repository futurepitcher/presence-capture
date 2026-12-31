import assert from 'node:assert/strict';
import test from 'node:test';
import { openStore } from '@presence-capture/schema';
import { createRecall, forgetWords, openMemory } from '../src/recall.js';

const FUTURE = '2099-01-01T00:00:00.000Z';

test('recall: memory keeps its temporary storage in memory too', () => {
  const memory = openMemory();
  assert.equal(memory.prepare('PRAGMA temp_store').get().temp_store, 2);
  memory.close();
});

test('recall: a session answer reflects a revocation that lands between computing it and serving it', () => {
  const store = openStore();
  const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const activity = (minutes, app, window) => store.appendCapture({
    captureType: 'activity', source: 'activity', privacyLevel: 'standard', extraction: 'none',
    contentText: JSON.stringify({ app, window, state: 'active' }), capturedAt: at(minutes),
  });
  const first = activity(20, 'Notes', 'Plan');
  activity(19.9, 'Slack', 'Dana');
  const back = activity(19.8, 'Notes', 'Plan');
  const grantId = store.issueGrant({ clientId: 'agent', expiresAt: FUTURE });

  // Another writer forgets the return to Notes just as the answer is served.
  let forgotten = false;
  const racing = Object.create(store);
  racing.createReader = (id) => {
    const reader = store.createReader(id);
    return {
      ...reader,
      readCaptures: (request) => {
        if (!forgotten) {
          forgotten = true;
          store.revoke({ scopeKind: 'capture', scopeValue: back });
        }
        return reader.readCaptures(request);
      },
    };
  };
  const recall = createRecall({ store: racing, grantId });
  const { session } = recall.call('now', {}).answer;
  assert.ok(!session.capture_ids.includes(back), 'the session still listed a capture revoked before it was served');
  assert.ok(forgotten);
  assert.notEqual(session.id, `ses_${back}`);
  // Without the return to Notes, the visit to Slack is its own session, and the latest.
  assert.ok(!session.capture_ids.includes(first));
  recall.close();
  store.close();
});

test('recall: when revocations keep landing as an answer is served, the caller is told to ask again, never given a stale one', async () => {
  const { ChangedError } = await import('../src/recall.js');
  const store = openStore();
  const at = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  const activity = (minutes, app) => store.appendCapture({
    captureType: 'activity', source: 'activity', privacyLevel: 'standard', extraction: 'none',
    contentText: JSON.stringify({ app, window: 'w', state: 'active' }), capturedAt: at(minutes),
  });
  const newestFirst = [activity(10, 'C'), activity(20, 'B'), activity(30, 'A')];
  const grantId = store.issueGrant({ clientId: 'agent', expiresAt: FUTURE });

  // Each time an answer is served, another writer forgets the newest activity left.
  const remaining = [...newestFirst];
  const racing = Object.create(store);
  racing.createReader = (id) => {
    const reader = store.createReader(id);
    return {
      ...reader,
      readCaptures: (request) => {
        const next = remaining.shift();
        if (next) store.revoke({ scopeKind: 'capture', scopeValue: next });
        return reader.readCaptures(request);
      },
    };
  };
  const recall = createRecall({ store: racing, grantId });
  assert.throws(() => recall.call('now', {}), ChangedError);
  recall.close();
  store.close();
});

test('memory: what is evicted from the index is overwritten there, not only marked as gone', () => {
  const memory = openMemory();
  memory.exec('CREATE VIRTUAL TABLE words USING fts5(content)');
  const insert = memory.prepare('INSERT INTO words (rowid, content) VALUES (?, ?)');
  for (let i = 0; i < 50; i++) insert.run(i, i === 7 ? 'zanzibarian' : `ordinary text ${i}`);
  forgetWords(memory, [7]);
  const holding = memory.prepare('SELECT block FROM words_data').all().filter(({ block }) => Buffer.from(block).includes('zanzibarian'));
  assert.equal(holding.length, 0);
  assert.equal(memory.prepare("SELECT count(*) AS n FROM words WHERE words MATCH 'ordinary'").get().n, 49);
  memory.close();
});

test('recall: a read that fails part way through leaves the server able to answer, and answers whole', () => {
  const store = openStore();
  const at = (n) => new Date(Date.now() - n * 24 * 3_600_000).toISOString();
  for (let n = 60; n >= 0; n--) {
    store.appendCapture({ captureType: 'screen_text', source: 'screen', sourceApp: 'Notes', privacyLevel: 'standard', contentText: `note number${n}`, capturedAt: at(n) });
  }
  const grantId = store.issueGrant({ clientId: 'editor', expiresAt: '2099-01-01T00:00:00Z', maxRowsPerQuery: 5 });
  let failAt = Infinity;
  const failing = new Proxy(store, { get: (target, name) => (name !== 'createReader' ? target[name] : (id) => {
    const reader = target.createReader(id);
    return { ...reader, read: (request) => { if (--failAt < 0) throw new Error('disk I/O error'); return reader.read(request); } };
  }) });
  const recall = createRecall({ store: failing, grantId });
  const found = (args) => recall.call('search', { query: 'note', limit: 5, ...args }).answer.length;
  failAt = 2;
  assert.throws(() => found(), /disk I/);
  failAt = Infinity;
  assert.equal(found(), 5);
  failAt = 2;
  assert.throws(() => found({ from: at(61) }), /disk I/);
  failAt = Infinity;
  // Even a question about today fills the gap the failure left.
  assert.equal(found({ from: at(1.5) }), 2);
  for (let n = 0; n <= 60; n++) assert.equal(recall.call('search', { query: `number${n}`, from: at(61) }).answer.length, 1, `note ${n} was lost`);
  recall.close();
  store.close();
});
