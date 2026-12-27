import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { answer, readRequest } from '../src/index.js';
import { ahead, bundleOf, canonical, copyFor, handsFrom, linkId, plain, revOf, toRecords, uuid5 } from '../src/records.js';
import { play } from './play.js';

const eq = assert.deepEqual, KEY = 'k'.repeat(32), AT = '2026-12-11T09:00:00.000Z';
const CASES = JSON.parse(readFileSync(new URL('./records-cases.json', import.meta.url), 'utf8'));
const MAP = { format: 'presence.map', version: 1, places: [
  { id: 'domain:work', kind: 'domain', name: 'Work' }, { id: 'space:u-bakery', kind: 'space', name: 'Duarte Bakery', in: ['domain:work'] },
  { id: 'project:u-sale', kind: 'project', name: 'Bake sale', in: ['space:u-bakery'], homes: ['file:///Users/[USER]/Sale'] },
  { id: '7', kind: 'curiosity', name: 'Ceramics', also: ['Pottery'], about: 'glaze kiln clay' }] };
const PREVIEW = { app: 'Preview', bundle: 'com.apple.Preview' }, SAFARI = { app: 'Safari', bundle: 'com.apple.Safari' }, ZOOM = { app: 'zoom.us', bundle: 'us.zoom.xos' }, MAIL = { app: 'Mail', bundle: 'com.apple.mail' };
const ACTS = [
  { at: '15:00', ...PREVIEW, window: 'Bake sale poster.pdf', url: 'file:///Users/[USER]/Sale/Bake sale poster.pdf', text: ['Bake sale', 'Sunday the 20th, by the bridge'] },
  { at: '15:20', ...SAFARI, window: 'Rutile glaze MARKTITLE', url: 'https://clay.example/glazes/MARKPATH', text: ['How to glaze a bowl MARKBODY', 'Rutile glaze breaks over clay edges', 'Fire the kiln slowly for this glaze'] },
  { at: '15:40', ...MAIL, window: 'Oven quote MARKSUBJECT', text: ['From: Tom Hale <tom@x.example>', 'Oven quote MARKSUBJECT', "I'll send you the quote for the bake sale oven MARKPROMISE by Monday"] },
  { at: '15:50', app: 'FaceTime', bundle: 'com.apple.FaceTime', window: 'MARKCALL', text: ['MARKCALL'] },
  { at: '16:00', ...ZOOM, window: 'Oven repair call', text: ['Tom Hale', 'Nell'] }, { at: '16:25', locked: true }];
async function ask({ acts = ACTS, map = MAP, hands = {}, mail = true } = {}) {
  const p = play({ zone: 'Z', docs: {}, days: [{ date: '2026-12-10', acts }] }); eq(p.problems, []);
  const rows = p.observations.map((o, i) => ({ presence_capture_untrusted: { provenance: { capture_id: `cap_${i}`, sequence: i, captured_at: o.at, source_app: o.bundle, source_url: o.url ?? null, capture_type: { screen: 'screen_text', activity: 'activity' }[o.kind], extraction: o.extraction }, content: o.kind === 'activity' ? JSON.stringify({ app: o.app, window: o.window, state: o.state }) : o.text } }));
  return answer(readRequest(JSON.stringify({ format: 'presence.work.request', version: 1, from: '2026-12-10T00:00:00Z', to: '2026-12-11T00:00:00Z', map, hands, mail })), async () => rows);
}
const made = (a, more = {}) => toRecords(a, { key: KEY, at: AT, map: MAP, asker: 'notes', ...more });
const work = (...items) => ({ format: 'presence.work', version: 1, from: '2026-12-10T00:00:00.000Z', to: '2026-12-11T00:00:00.000Z', items });
const item = (more = {}) => ({ id: 'w_1', kind: 'page', title: 'Rutile', app: 'Safari', address: null, from: null, to: null, minutes: 2, stretches: [], changes: [], reading: null, links: [], sources: [], ...more });
const thing = (r, title) => r.records.find((x) => x.name === title), tags = (r, id) => r.records.filter((x) => x.from === id && x.role === 'about');
const count = (r, words) => r.left.find((l) => l.what.includes(words))?.count ?? 0;

test('ids, versions and names come out as in the shared cases', () => {
  for (const c of CASES.plain) assert.equal(plain(c.text), c.plain);
  for (const c of CASES.ids.uuid5) assert.equal(uuid5(c.key), c.uuid);
  for (const { id, ...l } of CASES.ids.links) assert.equal(linkId(l), id);
  for (const { record, canonical: said, rev } of CASES.versions) {
    const { rev: _, when, ...content } = record, { found, engaged, ...dates } = when ?? {};
    assert.equal(canonical({ ...content, ...(when && { when: dates }) }), said); assert.equal(revOf(record), rev);
  }
});
test('which of two copies stands comes out as in the shared cases, whichever is asked first', () => {
  assert.ok(CASES.stands.length >= 10);
  for (const { why, a, b, stands } of CASES.stands) for (const got of [ahead(a, b), ahead(b, a)]) assert.equal(got === a ? 'a' : 'b', stands, why);
});
test('without a key it stops, and says so in its own words', async () => {
  for (const key of [undefined, null, '', 'short', 7, new Uint8Array(31)]) { assert.throws(() => toRecords(work(), { at: AT, key }), /a key is needed/); assert.throws(() => handsFrom(bundleOf([], AT), { key }), /a key is needed/); }
  assert.doesNotThrow(() => toRecords(work(), { at: AT, key: new Uint8Array(32) }));
  assert.throws(() => toRecords({ format: 'MARK' }, { at: AT, key: KEY }), (e) => !e.message.includes('MARK')); assert.throws(() => toRecords(work(), { key: KEY }), /at is needed/);
});
test('an id cannot be tested against a guess, and lasts as long as the key', async () => {
  const a = await ask(), one = made(a), again = made(a, { at: '2026-12-12T09:00:00Z' }), other = made(a, { key: 'q'.repeat(32) });
  const ids = (r) => r.records.filter((x) => /^(?:item|event|promise)$/.test(x.kind)).map((x) => x.id);
  eq(ids(one), ids(again)); assert.ok(ids(one).length >= 6); assert.ok(!ids(one).some((x) => ids(other).includes(x)));
  // The work record's own id is a plain hash of the address. It is never written down, and neither is a plain hash of the words.
  const saved = copyFor(one.records, 'disk'), out = JSON.stringify(saved);
  for (const i of a.items) assert.ok(!out.includes(i.id) && !ids(one).some((x) => x.includes(i.id.slice(2))));
  for (const r of one.records) if (r.privacy?.hold || r.privacy?.keep === 'memory') assert.equal(r.rev.id, undefined);
});
test('a day becomes things, tags, people and places, each saying who said so', async () => {
  const a = await ask(), r = made(a), poster = thing(r, 'Bake sale poster.pdf'), call = thing(r, 'Oven repair call'), page = thing(r, 'Rutile glaze MARKTITLE');
  eq(poster.what, { type: 'document', format: 'pdf', state: 'sure' }); eq(poster.where[0].name, 'Sale'); eq(page.where[0].name, 'clay.example');
  eq([call.kind, call.what.type, call.when.starts, call.when.ends_state], ['event', 'meeting', '2026-12-10T16:00:00.000Z', 'guess']);
  eq(tags(r, poster.id).map((l) => [l.to, l.state, l.by, l.rev.by]), [['project:u-sale', 'sure', 'home', 'rule']]);
  const clay = r.records.find((x) => x.kind === 'curiosity'); eq([clay.keys, clay.also], [[{ in: 'notes', id: '7' }], [{ name: 'Pottery' }]]);
  assert.ok(tags(r, page.id).some((l) => l.to === clay.id && l.state === 'guess'));
  eq(r.records.filter((x) => x.role === 'in').map((l) => [l.from, l.to]), [['space:u-bakery', 'domain:work'], ['project:u-sale', 'space:u-bakery']]);
  const from = r.records.find((x) => x.role === 'from'), promise = r.records.find((x) => x.kind === 'promise');
  eq([from.name, from.to, from.state], ['Tom Hale', undefined, 'sure']); eq([promise.data.status, promise.data.due_said, promise.when], ['proposed', 'by Monday', undefined]);
  assert.equal(new Set(r.records.map((x) => x.id)).size, r.records.length); assert.ok(count(r, 'only follow') > 0); assert.ok(count(r, 'times for each place') > 0);
});
test('no word from the screen is ever written down', async () => {
  const r = made(await ask());
  assert.match(JSON.stringify(r.records), /MARKTITLE.*MARKPATH/s); assert.match(JSON.stringify(r.records), /MARKPROMISE/);
  const disk = copyFor(r.records, 'disk'), sync = copyFor(r.records, 'sync');
  for (const copy of [disk, sync]) assert.ok(!/MARK|Tom Hale|Oven|poster|clay\.example|cap_\d|\/Users|\bkiln\b/.test(JSON.stringify(copy)));
  assert.ok(disk.some((x) => x.kind === 'item') && disk.some((x) => x.role === 'about') && !disk.some((x) => x.kind === 'promise' || x.what?.type === 'private'));
  eq([...new Set(sync.map((x) => x.kind))].sort(), ['curiosity', 'domain', 'link', 'project', 'space']); assert.ok(sync.every((x) => x.kind !== 'link' || x.role === 'in'));
  assert.throws(() => copyFor(r.records, 'cloud'), /disk/);
});
test('a copy keeps the app and the minutes, and nothing made from the words it is without', async () => {
  const a = await ask(), r = made(a), page = thing(r, 'Rutile glaze MARKTITLE'), saved = copyFor(r.records, 'disk').find((x) => x.id === page.id), it = a.items.find((i) => i.title === page.name);
  eq(saved.ext, { capture: { kind: 'page', app: 'Safari', from: it.from, minutes: it.minutes, doing: it.doing, part: it.part } }); eq([saved.name, saved.where, saved.rev.id], [undefined, undefined, undefined]); assert.ok(page.ext.capture.gist);
  // A field this package doesn't know may hold words, and a path can't name one with a dot in it.
  const odd = (more) => copyFor(made(work(item(more))).records, 'disk').find((x) => x.kind === 'item').ext?.capture;
  eq(odd({ shade: 'MARK' }), { kind: 'page', app: 'Safari', minutes: 2 }); eq(odd({ 'shade.of': 'MARK' }), undefined); eq(odd({ app: { name: 'MARK' } }), { kind: 'page', minutes: 2 });
  // Another app's record: a path, what it said before, and the versions it came from.
  const theirs = { id: 'task:1', kind: 'task', data: { title: 'MARK', status: 'open' }, colour: 'blue', privacy: { keep: 'device', hold: ['data.title', 'gone.away'] }, history: [{ until: AT, value: 'MARK' }], rev: { n: 2, word: 2, after: ['r_0'], id: 'r_1', at: null, by: 'you', app: 'notes' } }, was = JSON.stringify(theirs);
  const [copy] = copyFor([theirs], 'disk'); eq([copy.data, copy.colour, copy.history, copy.rev], [{ status: 'open' }, 'blue', undefined, { n: 2, word: 2, at: null, by: 'you', app: 'notes' }]); assert.equal(JSON.stringify(theirs), was);
});
test('what the answer withheld stays withheld', async () => {
  const r = made(await ask({ mail: false })), out = JSON.stringify(r.records);
  assert.ok(!/MARKSUBJECT|MARKPROMISE|MARKCALL|Tom Hale/.test(out)); assert.ok(!r.records.some((x) => x.kind === 'promise' || x.role === 'from'));
  for (const x of r.records.filter((y) => y.what?.type === 'private')) { eq(x.privacy.keep, 'memory'); eq([x.name, x.where, tags(r, x.id).length], [undefined, undefined, 0]); }
});
test("the person's no stands over a guess, before and after", async () => {
  const first = await ask(), page = first.items.find((i) => i.title === 'Rutile glaze MARKTITLE');
  assert.ok(page.links.some((l) => l.id === '7' && l.state === 'guess'));
  // Said after the answer was made: the guess in it gives way.
  const r = made(first, { hands: { [page.id]: { no: ['7'], yes: ['project:u-sale'] } } }), id = thing(r, page.title).id, clay = r.records.find((x) => x.kind === 'curiosity').id;
  eq(tags(r, id).filter((l) => l.to === clay).map((l) => [l.state, l.by, l.rev.by, l.rev.app]), [['no', 'you', 'you', 'notes']]);
  eq(tags(r, id).filter((l) => l.rev.by === 'you').map((l) => [l.rev.at, l.rev.word]), [[null, 1], [null, 1]]); // nobody said when
  // Written down, read back the next day, and sent with the next question: it isn't guessed again.
  const saved = JSON.parse(JSON.stringify(bundleOf(copyFor(r.records, 'disk'), AT))), back = handsFrom(saved, { key: KEY, map: MAP, answer: await ask() });
  eq({ hands: back.hands, left: back.left }, { hands: { [page.id]: { yes: ['project:u-sale'], no: ['7'] } }, left: [] });
  const next = await ask({ hands: back.hands }), links = next.items.find((i) => i.id === page.id).links;
  assert.ok(!links.some((l) => l.id === '7')); assert.ok(links.some((l) => l.id === 'project:u-sale' && l.by === 'hand'));
  eq(tags(made(next, { hands: back.hands }), id).filter((l) => l.rev.by === 'you').map((l) => l.state).sort(), ['no', 'sure']);
});
test('a choice they took back is guessed again, and that guess stands', async () => {
  const first = await ask(), page = first.items.find((i) => i.title === 'Rutile glaze MARKTITLE'), saved = copyFor(made(first, { hands: { [page.id]: { no: ['7'] } } }).records, 'disk'), no = saved.find((l) => l.state === 'no');
  const { rev, ...said } = no, open = { ...said, state: 'open', rev: { ...rev, n: 2, word: 2, at: AT } }; delete open.rev.id;
  const back = handsFrom(bundleOf([...saved, open], AT), { key: KEY, map: MAP, answer: await ask() }); eq([back.hands, back.spoken[no.id]], [{}, 2]);
  const again = made(await ask({ hands: back.hands }), { spoken: back.spoken }).records.find((l) => l.id === no.id);
  eq([again.state, again.rev.by, again.rev.word], ['guess', 'rule', 2]); for (const old of [no, open]) eq([ahead(old, again), ahead(again, old)], [again, again]);
  // Without the count it is one more machine that hadn't heard, and their old choice stands.
  const deaf = made(await ask()).records.find((l) => l.id === no.id); eq([deaf.rev.word, ahead(deaf, no).state, ahead(deaf, open).state], [undefined, 'no', 'open']);
  // Said once more, it counts one more. A count that isn't one is passed over.
  const more = (n) => made(first, { hands: { [page.id]: { no: ['7'] } }, spoken: { [no.id]: n } }).records.find((l) => l.id === no.id).rev.word; eq([more(3), more('9'), more(-1), more(null)], [3, 1, 1, 1]);
  // Once a guess was made knowing of the take-back, the old no is not a hand.
  eq(handsFrom(bundleOf([no, again], AT), { key: KEY, map: MAP, answer: first }).hands, {});
});
test('a choice taken back, forgotten or not theirs is not a hand', () => {
  const id = toRecords(work(item()), { key: KEY, at: AT }).records[0].id, ANSWER = work(item());
  const tag = (to, state, n = 1, by = 'you', at = AT) => { const l = { kind: 'link', from: id, role: 'about', to, state, by, rev: { n, at, by, app: 'notes' } }; return { ...l, id: linkId(l) }; };
  const hands = (records, more = {}) => handsFrom(bundleOf(records, AT), { key: KEY, answer: ANSWER, ...more });
  const yes = tag('project:a', 'sure'), open = tag('project:a', 'open', 2);
  eq(hands([yes]).hands, { w_1: { yes: ['project:a'], no: [] } }); eq(hands([yes, open]).hands, {}); eq(hands([open, yes]).hands, {});
  eq(hands([yes, tag('project:a', 'no', 1, 'you', '2026-12-12T09:00:00Z')]).hands, { w_1: { yes: [], no: ['project:a'] } });
  eq(hands([tag('project:a', 'no'), tag('project:a', 'sure', 9, 'rule')]).hands, { w_1: { yes: [], no: ['project:a'] } }); eq(hands([tag('project:a', 'sure', 1, 'rule')]).hands, {});
  for (const x of [id, yes.id, 'project:a']) eq(hands([yes, { id: x, kind: 'forgotten', was: x.split(':')[0], at: AT, reason: 'person' }]).hands, {});
  eq(hands([yes, { id, kind: 'forgotten', was: 'item', at: AT, reason: 'age' }]).hands, { w_1: { yes: ['project:a'], no: [] } });
  eq(hands([yes], { answer: undefined }), { hands: {}, spoken: { [yes.id]: 1 }, left: [{ what: 'choices about things that are not in this answer', count: 1 }] }); eq(hands([yes], { key: 'q'.repeat(32) }).hands, {});
  eq(hands([yes], { map: MAP }).left[0].count, 1); assert.throws(() => handsFrom({ format: 'presence.records', version: 2, records: [] }, { key: KEY }), /version 1/);
  eq(hands([yes, null, { id: 'comet:1', kind: 'comet', tail: 3 }, { ...tag('project:b', 'no'), later: 1 }]).hands, { w_1: { yes: ['project:a'], no: ['project:b'] } });
});
test('who, what, where and when are read where the answer has them, and unknown fields are kept', () => {
  const five = { who: [{ name: 'Maya Okafor', role: 'by', id: null, state: 'sure' }, { name: 'Nell', role: 'with', id: null, state: 'sure' }, { name: 'n@x.example', role: 'to' }, { name: '+1 555 0100', role: 'to' }, { name: '  ' }, null], what: { type: 'article', format: null, state: 'guess' },
    where: [{ kind: 'digital', name: 'Glazes', address: 'https://clay.example/glazes', id: null, state: 'sure' }], when: { made: { at: '2026-12-03', from: 'page' }, found: '2026-12-04T09:00:00Z', engaged: 'soon' }, colour: 'later' };
  const r = made(work(item({ five, shade: 'blue', links: [{ id: 'project:u-sale', kind: 'project', name: 'Bake sale', state: 'ask', by: 'scent', why: 'it smells of it', nose: 1 }] }))), x = thing(r, 'Rutile');
  eq(x.what, five.what); eq(x.where, [{ kind: 'digital', name: 'Glazes', address: 'https://clay.example/glazes', state: 'sure' }]); eq(x.when, { made: { at: '2026-12-03', from: 'page' }, zone: null });
  eq([x.ext.capture.shade, x.ext.capture.five], ['blue', { colour: 'later', when: { found: '2026-12-04T09:00:00Z' } }]);
  eq(r.records.filter((l) => l.kind === 'link' && l.name).map((l) => [l.name, l.role, l.state, l.privacy.keep]), [['Maya Okafor', 'by', 'sure', 'memory'], ['Nell', 'with', 'guess', 'memory']]); assert.equal(count(r, 'address or a number'), 2);
  const [l] = tags(r, x.id); eq([l.state, l.by, l.ext.capture.nose], ['guess', 'scent', 1]);
});
test('five facts as an answer gives them: firms are nobody, a day is a day, and the first look is not when it was found', () => {
  const at = (h) => `2026-12-10T${h}:00.000Z`, look = { from: at('15:40'), to: at('15:43'), minutes: 3 }, here = (...d) => new Date(...d).toISOString(), who = (name, role, state = 'sure') => ({ name, role, id: null, state });
  const mail = item({ id: 'w_m', kind: 'mail', title: 'Oven quote', app: 'Mail', from: at('15:40'), who: 'Harbor Bakery Orders', stretches: [look], five: { who: [who('Tom Hale', 'to'), who('Nell', 'named', 'guess'), who('Iris Stone', 'named')], what: { type: 'mail', format: null, state: 'sure' }, where: [], when: { made: { at: here(2026, 11, 9, 8, 12), from: 'mail' }, found: at('15:40'), engaged: at('15:43') } } });
  const page = item({ id: 'w_p', from: at('16:00'), five: { who: [], what: { type: 'article', format: null, state: 'guess' }, where: [{ kind: 'digital', name: 'clay.example', address: 'https://clay.example/a/b', id: null, state: 'sure' }, { kind: 'digital', name: 'a', address: 'https://clay.example/a', id: null, state: 'sure' }], when: { made: { at: here(2024, 2, 5), from: 'page' }, found: at('16:00'), engaged: null } } });
  const file = item({ id: 'w_f', kind: 'document', title: 'Plan', five: { who: [], where: [], when: { made: { at: here(2026, 0, 2), from: 'file' }, found: at('16:10'), engaged: null } } });
  const call = item({ id: 'w_c', kind: 'conversation', title: 'Oven repair call', doing: 'meeting', stretches: [look], five: { what: { type: 'conversation', format: null, state: 'sure' }, where: [], when: { made: { at: at('15:41'), from: 'mail' }, found: at('15:40'), engaged: at('15:43') } } });
  const r = made(work(mail, page, file, call)), [m, p, f, c] = ['Oven quote', 'Rutile', 'Plan', 'Oven repair call'].map((n) => thing(r, n));
  eq(r.records.filter((l) => l.from === m.id && l.name).map((l) => [l.name, l.role, l.state, l.by]), [['Tom Hale', 'to', 'sure', 'name'], ['Nell', 'named', 'guess', 'mention'], ['Iris Stone', 'named', 'guess', 'name']]); assert.equal(m.ext.capture.who, 'Harbor Bakery Orders');
  eq(m.when, { made: { at: here(2026, 11, 9, 8, 12), from: 'mail' }, engaged: at('15:43') }); eq(p.when, { made: { at: '2024-03-05', from: 'page' }, zone: null }); eq(f.when, { made: { at: here(2026, 0, 2), from: 'file' } });
  eq([c.kind, c.what.type, c.when.made, c.when.starts_state, c.ext.capture.five.when.made.at], ['event', 'meeting', undefined, 'guess', at('15:41')]); eq(p.where.map((w) => w.address), ['https://clay.example/a/b', 'https://clay.example/a']);
  for (const x of [m, p, c]) { eq(x.when.found, undefined); assert.ok(x.ext.capture.five.when.found); }
  assert.ok(!/Harbor|Tom|Nell|Rutile|Oven|clay\.example/.test(JSON.stringify(copyFor(r.records, 'disk'))));
});
test('no date is made up', () => {
  const at = (h) => `2026-12-10T${h}:00.000Z`, glance = { from: at('09:00'), to: at('09:00'), minutes: 0.4 }, look = { from: at('10:00'), to: at('10:05'), minutes: 5 };
  assert.equal(thing(made(work(item({ from: at('09:00'), to: at('09:00'), stretches: [glance] }))), 'Rutile').when, undefined);
  eq(thing(made(work(item({ stretches: [look, glance] }))), 'Rutile').when, { engaged: at('10:05') });
  // The same call twice in a week is one thing, with no one start.
  const call = { kind: 'conversation', doing: 'meeting' }; eq(thing(made(work(item({ ...call, stretches: [look, look] }))), 'Rutile').when, { engaged: at('10:05') });
  eq(thing(made(work(item({ ...call, stretches: [look] }))), 'Rutile').when, { engaged: at('10:05'), starts: at('10:00'), starts_state: 'guess', ends: at('10:05'), ends_state: 'guess' });
  // The map came with no dates of its own.
  for (const x of made(work(item())).records.filter((y) => y.rev.by === 'import')) assert.equal(x.rev.at, null);
});
test('odd input is left out and counted, or kept as it is, and never stops it', () => {
  const places = [{ id: 'a', kind: 'space', name: 'Åsa 🥐', in: ['b'] }, { id: 'b', kind: 'space', name: 'B', in: ['a', 'b', 'gone'] }, { id: 'd1', kind: 'domain', name: 'Money' }, { id: 'domain:pets', kind: 'domain', name: 'Pets' }, { id: 'x', kind: 'planet', name: 'Mars' }, { id: 'y', kind: 'No Kind', name: '?' }, null, 7];
  const r = made(work(null, 7, {}, item(), item(), item({ id: 'w_2', title: null, kind: 'sculpture', links: 'x', who: 7, promises: {}, five: [], stretches: null, changes: 3 })), { map: { places }, hands: { w_1: { no: ['domain:pets', 'nowhere'] }, w_9: { yes: ['a'] }, w_2: null } });
  eq([count(r, 'no id'), count(r, 'this shape does not have'), count(r, 'places above'), count(r, 'about things'), count(r, 'about a place')], [4, 2, 1, 1, 2]);
  assert.ok(r.records.some((x) => x.id === 'domain:money') && r.records.some((x) => x.kind === 'planet' && x.id.startsWith('planet:'))); assert.equal(r.records.filter((x) => x.role === 'in').length, 2);
  assert.equal(r.records.find((x) => x.what?.type === 'sculpture').kind, 'item'); assert.ok(copyFor(r.records, 'sync').length);
  eq(toRecords({ format: 'presence.work', version: 1 }, { key: KEY, at: AT }), { records: [], left: [] });
});
test('two spellings of one name are one tie, and a chat is never sure who it is with', () => {
  const r = made(work(item({ kind: 'message', five: { who: [{ name: '  Fiancée  HART ', role: 'with', state: 'guess' }, { name: 'fiancee hart', role: 'with', state: 'sure' }] } })));
  eq(r.records.filter((x) => x.role === 'with').map((l) => [l.name, l.state]), [['Fiancée  HART', 'guess']]);
});
test('it is off: nothing starts it, and the answer is as it was', async () => {
  for (const dir of ['../src/', '../bin/']) for (const f of readdirSync(new URL(dir, import.meta.url))) if (f !== 'records.js') assert.ok(!readFileSync(new URL(dir + f, import.meta.url), 'utf8').includes('records.js'), f);
  const a = await ask(), before = JSON.stringify(a); made(a, { hands: { [a.items[0].id]: { no: ['7'] } } }); assert.equal(JSON.stringify(a), before); assert.equal(JSON.stringify(await ask()), before);
});
