import test from 'node:test'; import assert from 'node:assert/strict';
import { play } from './play.js'; import { workRecord, publish, summary } from '../src/record.js'; import { connect } from '../src/links.js'; import { answer, readRequest } from '../src/request.js';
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
const guessed = (it, k) => it.links.filter((l) => l.state === 'guess' && (!k || l.kind === k)).map((l) => l.id);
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
const END = { at: '11:00', locked: true };
const AWAY = (at) => ({ at, locked: true }), MAIL = { app: 'Mail', bundle: 'com.apple.mail' }, CHAT = { app: 'WhatsApp', bundle: 'net.whatsapp.WhatsApp', window: 'WhatsApp' };
test('mail and messages are tagged like the rest, and not a word of them is handed over', () => {
  const r = make([{ at: '09:00', ...MAIL, window: 'Re: SECRETSUBJECT ovens', text: ['From: SECRETNAME <a@secret.example>', 'The rent and the lease for the bakery are SECRETBODY'] }, { at: '09:04', ...SAFARI, window: 'Re: SECRETTITLE', url: 'https://mail.google.com/mail/u/0', text: ['SECRETWEB marathon training plan', 'A long run on Sunday'] }, AWAY('09:06')], {}, MAP);
  assert.deepEqual(r.items.map((i) => [i.kind, i.app, i.minutes, i.title, i.address]), [['mail', 'Mail', 4, null, null], ['mail', 'Safari', 2, null, null]]);
  assert.deepEqual(r.items.map((i) => guessed(i, 'project')), [['p-harbor'], ['p-run']]);
  const out = JSON.stringify(publish(r)); assert.ok(!/secret/i.test(out)); assert.ok(publish(r).items.every((i) => i.links.every((l) => !l.evidence?.words))); assert.ok(!/secret/i.test(JSON.stringify(summary(r))));
});
test('one chat window beside the same list is one item a chat, and the list tags none of them', () => {
  const list = ['Chats', 'Nell  see you at the bakery lease', 'Run club  long run Sunday', 'Mum  call me'], one = [...list, 'Ovens', 'Can we go to 21,500?', 'If the baker agrees', 'She does'], two = [...list, 'Club', 'Marathon training moves to eight', 'Bring water this time', 'And a hat'];
  const r = make([{ at: '09:00', ...CHAT, text: one }, { at: '09:02', ...CHAT, text: two }, { at: '09:04', ...CHAT, text: [...one, 'Then yes'] }, AWAY('09:06')], {}, MAP);
  assert.deepEqual(r.items.map((i) => [i.minutes, guessed(i, 'project')]), [[4, ['p-harbor']], [2, ['p-run']]]);
});
test('password apps and calls: minutes, and nothing else', () => {
  const r = make([{ at: '09:00', app: '1Password', bundle: 'com.1password.1password', window: 'SECRETVAULT', text: ['SECRET Harbor Bakery'] }, { at: '09:03', ...NOTES, window: 'Harbor Bakery plan', doc: 'plan' }, END], PLAN, MAP);
  assert.deepEqual([r.items[0].kind, r.items[0].minutes, r.items[0].links], ['private', 3, []]); assert.ok(!JSON.stringify(r).includes('SECRET'));
});
test('a project in the title brings its goal, space and domain, and the task its change is about', () => {
  const r = make([{ at: '09:00', ...NOTES, window: 'Harbor Bakery plan', doc: 'plan', do: [{ edit: 'Ovens', to: 'Oven costs are 21,500 in all.' }] }, { at: '09:10', locked: true }], PLAN, MAP);
  assert.deepEqual(sure(r.items[0]).sort(), ['d-work', 'g-open', 'p-harbor', 's-bake']); assert.deepEqual(guessed(r.items[0]), ['t-ovens']);
  assert.ok(r.items[0].links.every((l) => l.why && l.by && l.evidence));
});
test('an address tied to a project is enough, whatever the title says', () => assert.deepEqual(sure(make([{ at: '09:00', ...SAFARI, window: 'Sheet 4', url: 'https://docs.google.com/spreadsheets/d/harbor1/edit', text: ['Numbers'] }, { at: '09:10', locked: true }], {}, MAP).items[0], 'project'), ['p-harbor']));
test('shared words are a guess, and marked as one', () => {
  const r = make([{ at: '09:00', ...SAFARI, window: 'Training for a long run', url: 'https://run.example/a', text: ['A long run each week is the heart of marathon training.'] }, { at: '09:10', locked: true }], {}, MAP);
  assert.deepEqual(sure(r.items[0]), []); assert.equal(r.items[0].links.find((l) => l.id === 'p-run').by, 'words'); assert.ok(r.items[0].links.every((l) => l.state === 'guess'));
});
const PAGE = (at, window, url, ...text) => ({ at, ...SAFARI, window, url, text }), FILE = (at, name, path, ...text) => ({ at, app: 'TextEdit', bundle: 'com.apple.TextEdit', window: name, url: `file:///Users/[USER]/${path}`, text });
test('a word said once in passing tags nothing', () => assert.deepEqual(make([PAGE('09:00', 'Why seals bask', 'https://sea.example/seals', 'They rest near the lease of a rock.'), END], {}, MAP).items[0].links, []));
test('a word of a place in the title is enough for a guess', () => assert.deepEqual(guessed(make([PAGE('09:00', 'Harbor seals of the north', 'https://sea.example/seals', 'Seals rest on rocks.'), END], {}, MAP).items[0], 'project'), ['p-harbor']));
test('no place, but words for a part of life: its domain, as a guess', () => assert.deepEqual(guessed(make([PAGE('09:00', 'When knee pain needs a doctor', 'https://well.example/a', 'See a clinic if it swells.'), END], {}, MAP).items[0]), ['d-health']));
test('what is kept beside something known is guessed to be the same, one thing at most of a kind', () => {
  const r = make([FILE('09:00', 'Harbor Bakery offer.txt', 'Documents/Client K/Harbor Bakery offer.txt', 'Dear all'), AWAY('09:05'), FILE('09:40', 'v2 final.txt', 'Documents/Client K/sent/v2 final.txt', 'See attached'), AWAY('09:45'), FILE('10:20', 'v2 final.txt', 'Downloads/v2 final.txt', 'See attached'), END], {}, MAP);
  const [offer, inside, loose] = r.items; assert.deepEqual(sure(offer, 'project'), ['p-harbor']);
  assert.deepEqual(guessed(inside, 'project'), ['p-harbor']); assert.equal(inside.links.find((l) => l.id === 'p-harbor').by, 'beside'); assert.deepEqual(loose.links, []); // Downloads holds everything
});
test('a hand puts one place on and takes one off, and the other tags stay', () => {
  const acts = [{ at: '09:00', ...NOTES, window: 'Harbor Bakery plan', doc: 'plan' }, END]; const { id } = make(acts, PLAN).items[0]; const at = (h) => make(acts, PLAN, MAP, { hands: { [id]: h } }).items[0];
  const on = at({ yes: ['k-book'] }); assert.equal(on.links.find((l) => l.id === 'k-book').by, 'hand'); assert.ok(sure(on).includes('p-harbor'));
  assert.ok(!at({ no: ['g-open'] }).links.some((l) => l.id === 'g-open')); assert.ok(sure(at({ no: ['g-open'] })).includes('p-harbor'));
  assert.ok(!at({ no: ['p-harbor'] }).links.some((l) => l.id === 'p-harbor')); assert.ok(!at({ yes: ['nowhere'] }).links.some((l) => l.id === 'nowhere'));
});
test('a home takes everything under it, the longest first, and a whole name in the title beats it', () => {
  const map = { places: [...MAP.places.filter((p) => !['p-harbor', 'p-run'].includes(p.id)), { id: 'p-run', kind: 'project', name: 'Autumn half marathon', homes: ['file:///Users/[USER]/Work/K%61y/'] }, { id: 'p-harbor', kind: 'project', name: 'Harbor Bakery', homes: ['file:///Users/[USER]/Work/Kay/ovens', 'https://shop.example/tins'] }] };
  const r = make([FILE('09:00', 'a.txt', 'Work/Kay/a.txt', 'x'), FILE('09:10', 'b.txt', 'Work/Kay/ovens/b.txt', 'x'), FILE('09:20', 'c.txt', 'Work/Kayak/c.txt', 'x'), PAGE('09:30', 'Small tin', 'https://www.shop.example/tins/small', 'x'), FILE('09:40', 'Harbor Bakery.txt', 'Work/Kay/Harbor Bakery.txt', 'x'), END], {}, map);
  assert.deepEqual(r.items.map((i) => sure(i, 'project')), [['p-run'], ['p-harbor'], [], ['p-harbor'], ['p-harbor']]);
  assert.deepEqual(guessed(r.items[4], 'project'), ['p-run']); assert.equal(r.items[0].links.find((l) => l.id === 'p-run').by, 'home');
});
test('two videos of one site are two things, though Capture keeps one address for both', () => {
  const r = make([PAGE('09:00', 'Sourdough starter, day one - YouTube', 'https://www.youtube.com/watch', 'x'), PAGE('09:10', 'Goals of the week - YouTube', 'https://www.youtube.com/watch', 'y'), END], {}, MAP);
  assert.equal(r.items.length, 2); assert.deepEqual(r.items.map((i) => sure(i, 'curiosity')), [['c-sour'], []]);
});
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
const CALC = (at) => ({ at, ...NOTES, window: 'Untitled 7', text: ['412 x 18', '7,416'] }), BAKE = (at) => ({ at, ...NOTES, window: 'Harbor Bakery plan', doc: 'plan' });
test('a thing with no word to go on is guessed from what was open around it, and says so', () => {
  const [, calc] = make([BAKE('09:00'), CALC('09:10'), BAKE('09:12'), AWAY('09:20')], PLAN, MAP).items;
  const l = calc.links.find((x) => x.id === 'p-harbor'); assert.deepEqual([l.state, l.by, l.why], ['guess', 'around', 'you opened it while working on it']); assert.ok(calc.links.some((x) => x.id === 'g-open'));
});
test('nothing near in time says nothing', () => assert.deepEqual(make([BAKE('09:00'), AWAY('09:10'), CALC('10:00'), AWAY('10:05')], PLAN, MAP).items[1].links, []));
test('an interruption keeps what its own words say', () => {
  const [, run] = make([BAKE('09:00'), PAGE('09:10', 'Training for a long run', 'https://run.example/a', 'A long run each week is the heart of marathon training.'), BAKE('09:12'), AWAY('09:20')], PLAN, MAP).items;
  assert.deepEqual(guessed(run, 'project'), ['p-run']);
});
test('what is around a thing changes nothing that is sure, and a no holds', () => {
  const acts = [BAKE('09:00'), CALC('09:10'), BAKE('09:12'), AWAY('09:20')], [plan, calc] = make(acts, PLAN, MAP).items; assert.deepEqual(sure(plan, 'project'), ['p-harbor']);
  const [, after] = make(acts, PLAN, MAP, { hands: { [calc.id]: { no: ['p-harbor'] } } }).items; assert.ok(!after.links.some((l) => l.id === 'p-harbor'));
});
test('a code that lets someone in, and a bare list of mail, stay private', () => {
  const r = make([{ at: '09:00', ...MAIL, window: 'Welcome back', text: ['From: Oven Club <x@oven.example>', 'Your sign-in code is 482913', 'Harbor Bakery'] }, { at: '09:02', ...MAIL, window: 'Inbox - iCloud (4 messages)', text: ['SECRETNAME  Harbor Bakery lease', 'SECRETTWO  Ovens'] }, AWAY('09:04')], {}, MAP);
  assert.deepEqual(r.items.map((i) => [i.kind, i.minutes, i.links]), [['private', 4, []]]); assert.ok(!/482913|SECRET|Oven/.test(JSON.stringify(r)));
});
test('an app that asks for mail gets the subject, one name and a few words, and one that does not gets the minutes', async () => {
  const p = play(person([{ at: '09:00', ...MAIL, window: 'Re: the lease', text: ['From: Nell Arden <nell@rents.example>', 'The bakery lease runs three years', 'Rent stays the same'] }, PAGE('09:05', 'Ovens', 'https://shop.example/o', 'Two deck ovens for a small bakery'), AWAY('09:10')]));
  const ask = (extra) => answer(readRequest(JSON.stringify({ format: 'presence.work.request', version: 1, from: '2026-09-15T00:00:00Z', to: '2026-09-16T00:00:00Z', map: { format: 'presence.map', version: 1, places: MAP.places }, ...extra })), async () => rows(p.observations));
  const [mail, page] = (await ask({ mail: true })).items; assert.deepEqual([mail.kind, mail.title, mail.who], ['mail', 'Re: the lease', 'Nell Arden']); assert.ok(mail.gist.includes('three years') && mail.gist.length <= 400); assert.ok(guessed(mail).includes('p-harbor')); assert.equal(page.gist, 'Two deck ovens for a small bakery');
  const web = play(person([PAGE('09:00', 'Re: the lease - part 2 - me@home.example - Gmail', 'https://mail.google.com/mail/u/0', 'From: Nell Arden <nell@rents.example>', 'Three years'), PAGE('09:05', ` - ${'!@'.repeat(400)}`, 'https://mail.google.com/mail/u/0', 'Nothing here to read'), AWAY('09:10')])), t = Date.now();
  assert.equal(publish(workRecord(rows(web.observations)), { mail: true }).items[0].title, 'Re: the lease - part 2'); assert.ok(Date.now() - t < 1000);
  for (const no of [{}, { mail: false }, { mail: 'yes' }]) { const [m] = (await ask(no)).items; assert.deepEqual([m.kind, m.links], ['private', []]); assert.ok(!/Nell|lease|Rent/.test(JSON.stringify(m))); }
});
test('what is kept for matching is not handed over', () => {
  const out = publish(make([BAKE('09:00'), AWAY('09:20')], PLAN, MAP)); for (const k of ['words', 'looks', 'lead', 'thread', 'newest', 'gist', 'who']) assert.ok(!(k in out.items[0]));
});
const TWO = { places: [{ id: 'p-wood', kind: 'project', name: 'Woodwork', about: 'boxes, varnish, dovetail' }, { id: 'p-nan', kind: 'project', name: "Nan's 80th", about: 'party, cake, guests, present' }, { id: 'c-moss', kind: 'curiosity', name: 'Mosses' }] };
const GIFT = PAGE('09:00', 'A box as a present', 'https://wood.example/gift', 'Pick a varnish for the box', 'Cut each dovetail by hand', 'A present for a party of guests');
test('one thing can be about several places, each as much as the other', () => {
  const [gift] = make([GIFT, AWAY('09:10')], {}, TWO).items; assert.deepEqual(guessed(gift, 'project').sort(), ['p-nan', 'p-wood']);
  const [named] = make([PAGE('09:00', "Woodwork for Nan's 80th", 'https://wood.example/b', 'Some ideas'), AWAY('09:10')], {}, TWO).items; assert.deepEqual(sure(named, 'project').sort(), ['p-nan', 'p-wood']);
});
test('a yes adds to its tags, several at once, and only a no takes one off', () => {
  const [gift] = make([GIFT, AWAY('09:10')], {}, TWO).items, ids = (hand) => make([GIFT, AWAY('09:10')], {}, TWO, { hands: { [gift.id]: hand } }).items[0].links.map((l) => `${l.id} ${l.state}`).sort();
  assert.deepEqual(ids({ yes: ['p-nan', 'p-wood'] }), ['p-nan sure', 'p-wood sure']); assert.deepEqual(ids({ yes: ['c-moss'] }), ['c-moss sure', 'p-nan guess', 'p-wood guess']);
  assert.deepEqual(ids({ yes: ['p-wood'] }), ['p-nan guess', 'p-wood sure']); assert.deepEqual(ids({ yes: ['p-wood'], no: ['p-nan'] }), ['p-wood sure']);
});
test('a folder tied to two places puts what is in it in both', () => {
  const at = 'https://wood.example/gifts', map = { places: TWO.places.map((p) => (p.kind === 'project' ? { ...p, homes: [at] } : p)) };
  assert.deepEqual(sure(make([PAGE('09:00', 'Untitled', `${at}/1`, 'Nothing much'), AWAY('09:10')], {}, map).items[0], 'project').sort(), ['p-nan', 'p-wood']);
});
