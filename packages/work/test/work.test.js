import test from 'node:test'; import assert from 'node:assert/strict';
import { play } from './play.js'; import { workRecord, publish, summary } from '../src/record.js'; import { connect } from '../src/links.js';
const rows = (obs) => obs.map((o, i) => ({ presence_capture_untrusted: { provenance: { capture_id: `cap_${i}`, sequence: i, captured_at: o.at, source_app: o.kind === 'audio' ? o.device : o.bundle, source_url: o.url ?? null, capture_type: { screen: 'screen_text', activity: 'activity', audio: 'audio_transcript' }[o.kind], extraction: o.extraction }, content: o.kind === 'activity' ? JSON.stringify({ app: o.app, window: o.window, state: o.state }) : o.text ?? o.transcript } }));
const NOTES = { app: 'Pages', bundle: 'com.apple.iWork.Pages' }, SAFARI = { app: 'Safari', bundle: 'com.apple.Safari' };
const person = (acts, docs = {}) => ({ zone: 'Z', docs, days: [{ date: '2026-09-15', acts }] });
const make = (acts, docs, map, opt) => { const p = play(person(acts, docs)); assert.deepEqual(p.problems, []); const r = workRecord(rows(p.observations)); return map ? connect(r, map, opt) : r; };
const PLAN = { plan: { lines: ['Harbor Bakery plan', 'Costs', 'Ovens cost 18,000 in all.', 'Rent is 3,200 a month.', 'People', 'Two bakers to start.'] } };
const MAP = { places: [
  { id: 'd-work', kind: 'domain', name: 'Work' }, { id: 'd-health', kind: 'domain', name: 'Health' },
  { id: 'g-open', kind: 'goal', name: 'Open the bakery by spring', in: ['d-work'] },
  { id: 's-bake', kind: 'space', name: 'Baking', in: ['d-work'] },
  { id: 'p-harbor', kind: 'project', name: 'Harbor Bakery', about: 'ovens rent lease bakers', in: ['g-open', 's-bake'], homes: ['https://docs.google.com/spreadsheets/d/harbor1'] },
  { id: 'p-run', kind: 'project', name: 'Autumn half marathon', about: 'running training long run', in: ['d-health'] },
  { id: 't-ovens', kind: 'task', name: 'Get the oven costs right', in: ['p-harbor'] },
  { id: 'k-book', kind: 'skill', name: 'Bookkeeping', about: 'ledger invoices balance' },
  { id: 'c-sour', kind: 'curiosity', name: 'Sourdough', about: 'starter hydration crumb', in: ['s-bake'] } ] };
const sure = (it, k) => it.links.filter((l) => l.state === 'sure' && (!k || l.kind === k)).map((l) => l.id);

test('an edit is on the document it was made in, with its time and heading', () => {
  const r = make([{ at: '09:00', ...NOTES, window: 'Harbor Bakery plan', doc: 'plan', do: [{ wait: 60 }, { edit: 'Ovens', to: 'Ovens cost 21,500 in all.' }] }, { at: '09:10', locked: true }], PLAN);
  assert.equal(r.items.length, 1); const [d] = r.items; assert.equal(d.kind, 'document'); assert.equal(d.minutes, 10);
  assert.deepEqual(d.changes.map(({ what, before, after, near, sure: s }) => ({ what, before, after, near, s })), [{ what: 'changed', before: 'Ovens cost 18,000 in all.', after: 'Ovens cost 21,500 in all.', near: 'Costs', s: 'sure' }]);
});
test('a page has visits, minutes and lines read, and never an edit', () => {
  const page = { page: { lines: Array.from({ length: 40 }, (_, i) => `Line ${i} about bread and ${'abcdefgh'[i % 8]}${i}.`) } }; const P = { ...SAFARI, window: 'How a starter works', url: 'https://bread.example/starter', doc: 'page' };
  const r = make([{ at: '09:00', ...P, do: [{ wait: 60 }, { scroll: 10 }] }, { at: '09:05', ...NOTES, window: 'Plan', doc: 'plan' }, { at: '09:30', ...P, do: [{ wait: 20 }] }, { at: '09:32', locked: true }], { ...page, ...PLAN });
  const it = r.items.find((i) => i.kind === 'page'); assert.equal(it.reading.visits, 2); assert.equal(it.minutes, 7); assert.equal(it.reading.lines_seen, 24); assert.deepEqual(it.changes, []);
});
test('time away and asleep is not time on a document', () => {
  const r = make([{ at: '09:00', ...NOTES, window: 'Plan', doc: 'plan' }, { at: '09:10', idle: true, ...NOTES, window: 'Plan' }, { at: '10:00', ...NOTES, window: 'Plan', doc: 'plan' }, { at: '10:05', locked: true }], PLAN);
  assert.equal(r.items[0].minutes, 15); assert.equal(r.items[0].stretches.length, 2);
});
test('mail and messages: minutes, and not a word', () => {
  const r = make([{ at: '09:00', app: 'Mail', bundle: 'com.apple.mail', window: 'Re: SECRETSUBJECT', text: ['SECRETBODY'] }, { at: '09:04', ...SAFARI, window: 'Inbox SECRETTITLE', url: 'https://mail.google.com/mail/u/0', text: ['SECRETWEB'] }, { at: '09:06', locked: true }]);
  assert.deepEqual(r.items.map((i) => [i.kind, i.minutes]), [['private', 4], ['private', 2]]); assert.ok(!JSON.stringify(r).includes('SECRET'));
});
test('a project in the title brings its goal, space and domain, and the task its change is about', () => {
  const r = make([{ at: '09:00', ...NOTES, window: 'Harbor Bakery plan', doc: 'plan', do: [{ edit: 'Ovens', to: 'Oven costs are 21,500 in all.' }] }, { at: '09:10', locked: true }], PLAN, MAP);
  assert.deepEqual(sure(r.items[0]).sort(), ['d-work', 'g-open', 'p-harbor', 's-bake', 't-ovens']);
  assert.ok(r.items[0].links.every((l) => l.why && l.evidence));
});
test('an address tied to a project is enough, whatever the title says', () => assert.deepEqual(sure(make([{ at: '09:00', ...SAFARI, window: 'Sheet 4', url: 'https://docs.google.com/spreadsheets/d/harbor1/edit', text: ['Numbers'] }, { at: '09:10', locked: true }], {}, MAP).items[0], 'project'), ['p-harbor']));
test('shared words only ask', () => {
  const r = make([{ at: '09:00', ...SAFARI, window: 'Training for a long run', url: 'https://run.example/a', text: ['A long run each week is the heart of marathon training.'] }, { at: '09:10', locked: true }], {}, MAP);
  assert.deepEqual(sure(r.items[0]), []); assert.equal(r.items[0].links.find((l) => l.id === 'p-run').state, 'ask');
});
test('a stray word tags nothing', () => assert.deepEqual(make([{ at: '09:00', ...SAFARI, window: 'Harbor seals of the north', url: 'https://sea.example/seals', text: ['Seals rest on rocks near the harbor.'] }, { at: '09:10', locked: true }], {}, MAP).items[0].links, []));
test('their own choice wins, for a place or for none', () => {
  const acts = [{ at: '09:00', ...NOTES, window: 'Harbor Bakery plan', doc: 'plan' }, { at: '09:10', locked: true }]; const id = make(acts, PLAN).items[0].id;
  assert.deepEqual(sure(make(acts, PLAN, MAP, { choices: { [id]: ['p-run'] } }).items[0]), ['d-health', 'p-run']); assert.deepEqual(make(acts, PLAN, MAP, { choices: { [id]: null } }).items[0].links, []);
});
test('three pages on a subject no place covers: a curiosity to accept, never one added', () => {
  const pg = (at, w, n) => ({ at, ...SAFARI, window: w, url: `https://b.example/${n}`, text: [w] });
  const r = make([pg('09:00', 'Why octopus arms think', 1), pg('09:05', 'Octopus sleep and dreams', 2), pg('09:10', 'Keeping an octopus', 3), { at: '09:15', locked: true }], {}, MAP);
  assert.deepEqual(r.suggestions.map((s) => [s.name, s.state, s.items.length]), [['octopus', 'ask', 3]]); assert.ok(!MAP.places.some((p) => p.name === 'octopus'));
});
test('the summary that may leave holds no title, address or word from the screen', () => {
  const r = make([{ at: '09:00', ...NOTES, window: 'Harbor Bakery MARKTITLE', doc: 'plan', do: [{ edit: 'Ovens', to: 'MARKWORDS ovens' }] }, { at: '09:10', ...SAFARI, window: 'MARKPAGE', url: 'https://markaddress.example/x', text: ['MARKTEXT'] }, { at: '09:15', locked: true }], PLAN, MAP);
  const s = JSON.stringify(summary(r)); assert.ok(!/MARK|markaddress/.test(s)); assert.ok(s.includes('Harbor Bakery')); assert.ok(!('words' in publish(r).items[0]));
});
test('a title made to be slow to read is not', () => {
  const r = Date.now(); const acts = (w) => make([{ at: '09:00', ...NOTES, window: w, text: ['Words'] }, { at: '09:10', locked: true }]);
  acts(`Plan${' '.repeat(200_000)}x`); acts(`Plan${'- '.repeat(100_000)}x`);
  assert.ok(Date.now() - r < 1000); assert.equal(acts('Plan   v2 - Edited').items[0].title, 'Plan v2');
});
