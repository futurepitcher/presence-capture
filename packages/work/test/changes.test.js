import test from 'node:test'; import assert from 'node:assert/strict';
import { DocumentTrail } from '../src/changes.js';
const T0 = Date.parse('2026-09-15T09:00:00Z');
const trail = (views, { ocr = false, step = 5000 } = {}) => {
  const d = new DocumentTrail();
  views.forEach((v, i) => d.look({ at: new Date(T0 + i * step).toISOString(), text: Array.isArray(v) ? v.join('\n') : v, id: `cap_${i}`, ocr }));
  return d.settled().map((c) => [c.what, c.before, c.after]);
};
const DOC = ['Supplier plan', 'We open in March with two ovens.', 'Budget', 'Ovens cost 18,000 in all.', 'Staff cost 9,000 a month.', 'Risks', 'The lease is not signed yet.', 'The permit takes six weeks.'];
const w = (...e) => { const d = [...DOC]; for (const [i, t] of e) t === null ? d.splice(i, 1) : d[i] = t; return d; };

test('one number changed is one change, with both values', () => assert.deepEqual(trail([DOC, w([3, 'Ovens cost 21,500 in all.'])]), [['changed', 'Ovens cost 18,000 in all.', 'Ovens cost 21,500 in all.']]));
test('typing over many looks is one change', () => assert.deepEqual(
  trail([DOC, w([4, 'Staff cost 9,000 a month. Add']), w([4, 'Staff cost 9,000 a month. Add a baker']), w([4, 'Staff cost 9,000 a month. Add a baker in May.'])]),
  [['changed', 'Staff cost 9,000 a month.', 'Staff cost 9,000 a month. Add a baker in May.']]));
test('a line put in the middle', () => assert.deepEqual(trail([DOC, [...DOC.slice(0, 5), 'Rent is 3,200 a month.', ...DOC.slice(5)]]), [['added', null, 'Rent is 3,200 a month.']]));
test('a line taken out of the middle', () => assert.deepEqual(trail([DOC, w([4, null])]), [['removed', 'Staff cost 9,000 a month.', null]]));
test('a line typed at the end', () => assert.deepEqual(trail([DOC, [...DOC, 'Ask'], [...DOC, 'Ask Priya about the lease.']]), [['added', null, 'Ask Priya about the lease.']]));
test('undone is no change', () => assert.deepEqual(trail([DOC, w([3, 'Ovens cost 99,000 in all.']), DOC]), []));
test('a line moved is one move', () => assert.deepEqual(trail([DOC, [DOC[0], DOC[1], DOC[2], DOC[4], DOC[3], ...DOC.slice(5)]]).map((c) => c[0]), ['moved']));

const LONG = Array.from({ length: 60 }, (_, i) => `Paragraph ${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'abc'[Math.floor(i / 26)]} says something of its own about ${['ovens', 'rent', 'flour', 'staff', 'permits'][i % 5]} and ${['spring', 'summer', 'autumn', 'winter'][i % 4]}.`);
const at = (i, n = 12, doc = LONG) => doc.slice(i, i + n);
test('scrolling down and back up is no change', () => assert.deepEqual(trail([at(0), at(4), at(11), at(20), at(29), at(20), at(8), at(0)]), []));
test('jumping far away and back is no change', () => assert.deepEqual(trail([at(0), at(40), at(0), at(30), at(42)]), []));
test('an edit made after a scroll is found, and nothing else is', () => {
  const e = [...LONG]; e[25] = 'Paragraph za now says the rent goes up in autumn.';
  assert.deepEqual(trail([at(0), at(9), at(18), at(18, 12, e), at(26, 12, e), at(0, 12, e), at(18, 12, e)]), [['changed', LONG[25], e[25]]]);
});
test('an edit made off screen, seen later, is found', () => {
  const e = [...LONG]; e[5] = 'Paragraph fa was rewritten.';
  assert.deepEqual(trail([at(0), at(8), at(20), at(0, 12, e)]).length >= 1, true);
});
test('clocks and counters are no change', () => assert.deepEqual(trail(['Last edit was 2 minutes ago', 'Last edit was 3 minutes ago', 'Saving', 'Last edit was seconds ago'].map((s, i) => [...DOC, s, `${i + 3} people here`])).filter((c) => /ago|Saving/.test(`${c}`)), []));
test('letters OCR swaps are no change, a digit is', () => {
  assert.deepEqual(trail([DOC, w([1, 'We open in March with tw0 ovens'])], { ocr: true }), []);
  assert.deepEqual(trail([DOC, w([3, 'Ovens cost 18,500 in all.'])], { ocr: true }).length, 1);
});
test('two changes to one line, an hour apart, are two', () => assert.deepEqual(
  trail([DOC, w([3, 'Ovens cost 19,000 in all.']), w([3, 'Ovens cost 22,000 in all.'])], { step: 3600_000 }).map((c) => c[2]), ['Ovens cost 19,000 in all.', 'Ovens cost 22,000 in all.']));
test('text made to be slow to line up is not', () => {
  const big = (k) => Array.from({ length: 30_000 }, (_, i) => `Word${i * k} of a very long page`), t = Date.now();
  trail([big(1), big(3), big(7), big(1)]);
  assert.ok(Date.now() - t < 5000);
});
