import test from 'node:test'; import assert from 'node:assert/strict';
import { play } from './play.js'; import { publish, summary, workRecord } from '../src/record.js'; import { connect } from '../src/links.js'; import { doingOf, layers, promisesIn } from '../src/layers.js';
const rows = (obs) => obs.map((o, i) => ({ presence_capture_untrusted: { provenance: { capture_id: `cap_${i}`, sequence: i, captured_at: o.at, source_app: o.bundle, source_url: o.url ?? null, capture_type: { screen: 'screen_text', activity: 'activity' }[o.kind], extraction: o.extraction }, content: o.kind === 'activity' ? JSON.stringify({ app: o.app, window: o.window, state: o.state }) : o.text } }));
const MAP = { places: [{ id: 'd-work', kind: 'domain', name: 'Work' }, { id: 'p-harbor', kind: 'project', name: 'Harbor Bakery', in: 'd-work' }, { id: 'p-tax', kind: 'project', name: 'Tax return', in: ['d-work'] }, { id: 'c-sour', kind: 'curiosity', name: 'Sourdough' }] };
const make = (acts, docs = {}) => { const p = play({ zone: 'Z', docs, days: [{ date: '2026-09-15', acts }] }); assert.deepEqual(p.problems, []); return layers(connect(workRecord(rows(p.observations)), MAP)); };
const PAGES = { app: 'Pages', bundle: 'com.apple.iWork.Pages' }, SAFARI = { app: 'Safari', bundle: 'com.apple.Safari' }, SLACK = { app: 'Slack', bundle: 'com.tinyspeck.slackmacgap' };
const BAKE = (at) => ({ at, ...PAGES, window: 'Harbor Bakery plan', text: ['Ovens'] }), TAX = (at) => ({ at, ...PAGES, window: 'Tax return 2026', text: ['Income'] }), END = (at) => ({ at, locked: true });

test('what they were doing, by the kind of thing and whether it changed', () => {
  const it = (x) => doingOf({ kind: 'page', title: '', address: '', app: 'Safari', changes: [], ...x });
  assert.equal(it({ kind: 'document', app: 'Pages', changes: [{ sure: 'sure' }] }), 'writing'); assert.equal(it({ kind: 'document', app: 'Pages' }), 'reading'); assert.equal(it({ kind: 'document', app: 'Preview', changes: [{ sure: 'sure' }] }), 'reading');
  assert.equal(it({ address: 'https://www.youtube.com/watch', title: 'Ovens - YouTube' }), 'watching'); assert.equal(it({ address: 'https://pod.example/episodes/4' }), 'listening'); assert.equal(it({ address: 'https://fund.example/round/form' }), 'writing'); assert.equal(it({ address: 'https://maps.example/route/a/b' }), 'using'); assert.equal(it({ address: 'https://news.example/a' }), 'reading');
  assert.equal(it({ kind: 'conversation', app: 'Slack', title: 'general - Kestrel' }), 'talking'); assert.equal(it({ kind: 'conversation', app: 'zoom.us', title: 'Ovens' }), 'meeting'); assert.equal(it({ kind: 'mail', app: 'Mail' }), 'talking'); assert.equal(it({ kind: 'private', app: '1Password' }), null);
});
test('its part: worked on, looked up, or an interest', () => {
  const r = make([{ at: '09:00', ...PAGES, window: 'Harbor Bakery plan', doc: 'plan', do: [{ wait: 20 }, { edit: 'Ovens', to: 'Ovens cost 21,500 in all.' }] }, { at: '09:10', ...SAFARI, window: 'Harbor Bakery ovens for sale', url: 'https://shop.example/a', text: ['Two decks'] }, { at: '09:12', ...SAFARI, window: 'Sourdough at home', url: 'https://bread.example/a', text: ['Flour'] }, END('09:20')], { plan: { lines: ['Harbor Bakery plan', 'Ovens cost 18,000 in all.'] } });
  assert.deepEqual(r.items.map((i) => [i.doing, i.part]), [['writing', 'working'], ['reading', 'lookup'], ['reading', 'other']]);
});
test('steady with a glance away, then switching, and a short look is neither', () => {
  const r = make([BAKE('09:00'), TAX('09:10'), BAKE('09:11'), END('09:25'), TAX('10:00'), BAKE('10:02'), TAX('10:04'), BAKE('10:06'), TAX('10:08'), BAKE('10:10'), END('10:12'), TAX('11:00'), END('11:05')]);
  assert.deepEqual(r.focus.map((f) => [f.state, f.place, f.minutes]), [['steady', 'p-harbor', 25], ['switching', null, 12]]); assert.equal(r.focus[0].switches, 2);
});
test('time for each place, by day, and up to its domain', () => {
  const r = make([BAKE('12:00'), TAX('12:30'), BAKE('12:40'), END('12:45')]), at = (id) => r.time.find((t) => t.id === id);
  assert.equal(at('p-harbor').minutes, 35); assert.equal(at('p-harbor').visits, 2); assert.equal(at('p-tax').minutes, 10); assert.equal(at('d-work').minutes, 45); assert.deepEqual(Object.values(at('p-harbor').days), [35]);
});
test('a promise is somebody saying they will do something for someone', () => {
  const yes = promisesIn(["You: I'll send it Thursday", 'Nell: leave it with me', 'Nell: can do the drawings by Friday', 'will ring you after lunch']);
  assert.deepEqual(yes.map((p) => [p.who, p.due]), [['me', 'Thursday'], ['them', null], ['them', 'by Friday'], [null, 'after lunch']]);
  assert.deepEqual(promisesIn(['Nell: can you send it by Friday?', "We'll save you 20% until Sunday", '> I will send it Monday', 'I might call you Friday', 'You: sent it to you this morning', "I'll believe it when I see it", 'Will you be there tomorrow']), []);
  assert.deepEqual(promisesIn(['To: Nell <n@x.example>', "I'll send the plan on Monday", 'From: Nell <n@x.example>', "I'll check with you on Friday"], { mail: true }).map((p) => p.who), ['me', 'them']);
});
test('a promise is handed over only when mail was asked for, and never leaves', () => {
  const r = make([{ at: '09:00', ...SLACK, window: 'Nell - Kestrel - Slack', text: ["Nell: I'll send SECRETPLAN on Friday"] }, END('09:05')]); assert.equal(r.items[0].promises.length, 1);
  assert.ok(!/SECRET/.test(JSON.stringify(publish(r)))); assert.ok(!/SECRET/.test(JSON.stringify(publish(r, { gist: true })))); assert.ok(!/SECRET|promises/.test(JSON.stringify(summary(r)))); assert.equal(publish(r, { mail: true }).items[0].promises[0].due, 'on Friday');
  assert.ok(summary(r).time && summary(r).focus);
});
