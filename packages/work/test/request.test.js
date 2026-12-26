import assert from 'node:assert/strict';
import test from 'node:test';
import { answer, readRequest } from '../src/index.js';

const ask = (more = {}) => JSON.stringify({ format: 'presence.work.request', version: 1, from: '2026-10-05T00:00:00Z', to: '2026-10-06T00:00:00Z', map: { format: 'presence.map', version: 1, places: [{ id: 'project:1', kind: 'project', name: 'Harbor Bakery' }] }, ...more });

test('a request is read, and what it does not know is ignored', async () => {
  const r = readRequest(ask({ extra: 1, hands: { w_1: { yes: ['project:1', 7], more: true }, w_2: 'no' }, map: { format: 'presence.map', version: 1, places: [{ id: 'project:1', kind: 'project', name: 'Harbor Bakery', homes: null, in: 'x' }, { id: 'x', kind: 'planet', name: 'Mars' }, { kind: 'goal', name: 'No id' }, null] } }));
  assert.deepEqual(r.map.places, [{ id: 'project:1', kind: 'project', name: 'Harbor Bakery', also: [], about: '', in: [], homes: [] }]);
  assert.deepEqual(r.hands, { w_1: { yes: ['project:1'], no: [] } });
  const spans = []; const out = await answer(r, async (from, to) => { spans.push(from, to); return []; });
  assert.deepEqual(spans, ['2026-10-05T00:00:00.000Z', '2026-10-06T00:00:00.000Z']); assert.equal(out.format, 'presence.work'); assert.deepEqual(out.items, []);
});
test('a bad request is refused in words of our own, never quoting it', () => {
  for (const bad of ['MARK{', '"MARK"', ask({ format: 'MARK' }), ask({ version: 2 }), ask({ from: 'MARK' }), ask({ to: '2026-10-05T00:00:00Z' }), ask({ to: '2026-10-13T00:00:00Z' }), ask({ map: ['MARK'] }), ask({ hands: 'MARK' })])
    assert.throws(() => readRequest(bad), (e) => e.constructor.name === 'RequestError' && !e.message.includes('MARK') && !e.message.includes('\n'));
});
test('a map that goes round in a circle still ends', async () => {
  const r = readRequest(ask({ map: { format: 'presence.map', version: 1, places: [{ id: 'a', kind: 'space', name: 'Harbor Bakery', in: ['b'] }, { id: 'b', kind: 'space', name: 'Northern orchard', in: ['a'] }] } }));
  const rows = ['activity', 'screen_text'].map((type, i) => ({ presence_capture_untrusted: { provenance: { capture_id: `cap_${i}`, sequence: i, captured_at: `2026-10-05T09:00:0${i}Z`, source_app: 'com.apple.TextEdit', source_url: null, capture_type: type }, content: i ? 'Words' : JSON.stringify({ app: 'TextEdit', window: 'Harbor Bakery', state: 'active' }) } }));
  assert.deepEqual((await answer(r, async () => rows)).items[0].links.map((l) => [l.id, l.by]), [['a', 'name'], ['b', 'through']]);
});
