/** Random documents, scrolled, jumped through and edited, with a known answer: edits are found, and none made up. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DocumentTrail } from '../src/changes.js';

const WORDS = 'oven rent flour staff permit lease budget april opening menu price supplier delivery window counter sign bread butter coffee morning team hire train cost week month plan risk note call paint floor light shelf order invoice tax card queue seat wall door'.split(' ');
const VIEW = 14;

function run(seed, ocr) {
  let x = seed;
  const r = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const n = (k) => Math.floor(r() * k);
  const line = () => { const s = Array.from({ length: 5 + n(8) }, () => WORDS[n(WORDS.length)]).join(' '); return `${s[0].toUpperCase()}${s.slice(1)}${r() < 0.3 ? ` ${100 + n(900)}` : ''}.`; };
  const doc = Array.from({ length: 15 + n(60) }, line);
  const trail = new DocumentTrail(), truth = [], touched = new Set();
  let top = 0, t = Date.parse('2026-09-15T09:00:00Z'), id = 0;
  const blur = (s) => (r() < ocr ? s.replace(/o/, '0') : s); // a letter OCR misread this once
  const see = () => trail.look({ at: new Date(t += 5000).toISOString(), id: `c${id++}`, text: doc.slice(top, top + VIEW).map(blur).join('\n'), ocr: ocr > 0 });
  see();
  for (let k = 0; k < 60; k++) {
    const a = r();
    if (a < 0.35) {
      const i = top + n(Math.min(VIEW, doc.length - top)), was = doc[i];
      if (touched.has(was)) continue;
      if (a < 0.175) {
        const w = was.split(' '); w[n(w.length)] = `${WORDS[n(WORDS.length)]}${n(90)}`; const to = w.join(' ');
        if (to === was) continue;
        doc[i] = to; touched.add(to); truth.push(['changed', was, to]);
      } else if (a < 0.28) {
        const to = line(); if (i >= top + VIEW - 1) continue;
        doc.splice(i + 1, 0, to.slice(0, to.length / 2 | 0)); see(); doc[i + 1] = to; touched.add(to); truth.push(['added', null, to]);
      } else { if (doc.length < 12) continue; doc.splice(i, 1); truth.push(['removed', was, null]); }
      see();
    } else {
      const to = a < 0.85 ? top + n(VIEW * 2) - VIEW : n(Math.max(1, doc.length - VIEW));
      top = Math.max(0, Math.min(doc.length - VIEW, to)); see();
    }
  }
  const key = (e) => JSON.stringify(e).replace(/0/g, 'o'), left = truth.map(key), got = trail.settled();
  let hit = 0;
  for (const c of got) { const at = left.indexOf(key([c.what, c.before, c.after])); if (at >= 0) { hit++; left.splice(at, 1); } }
  return { real: truth.length, got: got.length, hit };
}

for (const [name, ocr] of [['read exactly', 0], ['read by OCR, with slips', 0.1]]) {
  test(`random edits are found, ${name}`, () => {
    const sum = { real: 0, got: 0, hit: 0 };
    for (let s = 1; s <= 25; s++) { const o = run(s * 7919, ocr); for (const k in sum) sum[k] += o[k]; }
    assert.ok(sum.real > 300);
    assert.ok(sum.hit / sum.real >= 0.95, `found ${sum.hit} of ${sum.real}`);
    assert.ok(sum.hit / sum.got >= 0.97, `right ${sum.hit} of ${sum.got} reported`);
  });
}
