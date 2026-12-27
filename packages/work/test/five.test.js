import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { answer, five, publish, readRequest, summary, workRecord } from '../src/index.js';
import { bornAt } from '../src/request.js';

const SAFARI = { app: 'Safari', bundle: 'com.apple.Safari' }, MAIL = { app: 'Mail', bundle: 'com.apple.mail' }, CHAT = { app: 'Messages', bundle: 'com.apple.MobileSMS' }, SLACK = { app: 'Slack', bundle: 'com.tinyspeck.slackmacgap' };
const day = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
/** Each look lasts `mins` minutes, one after another. */
const rowsOf = (looks) => { let t = new Date(2026, 9, 5, 9).getTime(), n = 0; const out = [], put = (at, x, type, content) => out.push({ presence_capture_untrusted: { provenance: { capture_id: `cap_${n}`, sequence: n++, captured_at: new Date(at).toISOString(), source_app: x.bundle, source_url: type === 'screen_text' ? x.url ?? null : null, capture_type: type, extraction: 'accessibility' }, content } });
  for (const x of looks) { put(t, x, 'activity', JSON.stringify({ app: x.app, window: x.window, state: 'active' })); put(t + 1000, x, 'screen_text', x.text.join('\n')); t += (x.mins ?? 2) * 60_000; } put(t, { bundle: 'com.apple.loginwindow' }, 'activity', JSON.stringify({ app: 'loginwindow', window: '', state: 'locked' })); return out; };
const facts = (looks, o = { mail: true }) => five(workRecord(rowsOf(looks), { messages: o.mail === true }), o).items;
const one = (x) => facts([x]).find((i) => i.five).five, who = (f) => f.who.map((w) => `${w.role} ${w.name}`);

test('a mail: from, to and copied, when it was sent, and not what is quoted below it', () => {
  const f = one({ ...MAIL, window: 'Oven quote', text: ['Nell Hart', 'Oven quote', '2 October 2026 at 08:12', 'To: Ada Quill', 'Cc: Sam Oduya', 'The bricks come on 9 October 2026.', 'On 30 Sep 2026, at 17:02, Ada Quill wrote:', '> When do they come?'] });
  assert.deepEqual(who(f), ['from Nell Hart', 'to Ada Quill', 'to Sam Oduya']); assert.deepEqual(f.what, { type: 'mail', format: null, state: 'sure' });
  assert.deepEqual(f.when.made, { at: day(2026, 10, 2, 8, 12), from: 'mail' }); assert.ok(f.who.every((w) => w.id === null));
});
test('a firm that writes is nobody, and an address or a number is never a name', () => {
  const f = one({ ...MAIL, window: 'Your order', text: ['From: Harbor Bakery Orders <orders@harbor.example>', 'Subject: Your order', 'Date: 1 October 2026 at 06:05', 'Two loaves, 01632 960118'] });
  assert.deepEqual(f.who, []); assert.equal(f.when.made.at, day(2026, 10, 1, 6, 5));
});
test('the person whose screen it is is left out once their mail shows who they are', () => {
  const mail = (from, n) => ({ ...MAIL, window: `Bricks ${n}`, text: [from, `Bricks ${n}`, `${n} October 2026 at 08:00`, 'To: Ada Quill', `Load ${n} is in.`] });
  assert.deepEqual(facts([mail('Nell Hart', 1), mail('Sam Oduya', 2), mail('Ingrid Øverland', 3)]).filter((i) => i.five).map((i) => who(i.five)), [['from Nell Hart'], ['from Sam Oduya'], ['from Ingrid Øverland']]);
});
test('a chat and a call: the others in it', () => {
  assert.deepEqual(who(one({ ...CHAT, window: 'Chloé Park', text: ['Chloé Park', 'Thu, 1 Oct 2026 at 09:12', 'Is the kiln free?', 'It is'] })), ['with Chloé Park']);
  assert.deepEqual(who(one({ ...SLACK, window: 'Huddle with Nell Hart - Kiln club - Slack', text: ['Huddle with Nell Hart', 'Mute', 'Leave huddle'] })), ['with Nell Hart']);
  assert.equal(one({ ...CHAT, window: 'Chloé Park', text: ['Chloé Park', 'Thursday, 1 October', 'Is the kiln free?', 'It is'] }).when.made.at, day(2026, 10, 1));
});
test('a page: who wrote it, what it is, and the day it came out and not another', () => {
  const f = one({ ...SAFARI, window: 'Why bricks crack', url: 'https://kilnpost.example/guides/why-bricks-crack', text: ['Kiln Post', 'Why bricks crack', 'By Nora Ní Fhloinn, Science Editor', 'Published 5 March 2024 Updated 9 April 2025', '4 min read', 'Heat them slowly.', 'Read next', 'Glazes, by Cal Brandt, 1 May 2026'] });
  assert.deepEqual(who(f), ['by Nora Ní Fhloinn']); assert.equal(f.what.type, 'article'); assert.deepEqual(f.when.made, { at: day(2024, 3, 5), from: 'page' });
  assert.deepEqual(one({ ...SAFARI, window: 'Walks', url: 'https://walks.example/a', text: ['Walks', 'By the river', 'By using this site you agree', 'From: £20'] }).who, []);
});
test('an event, a form and a shop have no day of their own', () => {
  for (const [url, text, type] of [['https://hall.example/events/kiln-night', ['Kiln night', 'Friday 2 October 2026, 7pm', 'Tickets from £8', 'Book now'], 'event'], ['https://hall.example/forms/hire', ['Hire the hall', '* Indicates required', 'Name *', 'Submit', 'Closes 1 October 2026'], 'form'], ['https://bricks.example/shop/fire-brick', ['Fire brick', '£3.20', 'Add to basket', 'Price from 1 October 2026'], 'product']]) {
    const f = one({ ...SAFARI, window: text[0], url, text }); assert.equal(f.what.type, type); assert.equal(f.when.made, null);
  }
});
test('days as 03/11 follow the dates on screen that can be read one way', () => {
  const table = (other) => facts([{ app: 'Pages', bundle: 'com.apple.iWork.Pages', window: 'Letter', text: ['Dated 03/09/2026', 'Dear Nell,', `Then ${other}`] }])[0].five.when.made.at;
  assert.equal(table('25/08/2026'), day(2026, 9, 3)); assert.equal(table('08/25/2026'), day(2026, 3, 9));
});
test('a file: its type, its ending and its folders, nearest first', () => {
  const f = one({ app: 'Microsoft Excel', bundle: 'com.microsoft.Excel', window: 'Quote v2.xlsx', url: 'file:///Users/[USER]/Documents/Studio/Kiln%20room/Quote%20v2.xlsx', text: ['Bricks', '400'] });
  assert.deepEqual(f.what, { type: 'spreadsheet', format: 'xlsx', state: 'sure' });
  assert.deepEqual(f.where.map((w) => [w.name, w.address]), [['Kiln room', 'file:///Users/[USER]/Documents/Studio/Kiln%20room/Quote%20v2.xlsx'], ['Kiln room', 'file:///Users/[USER]/Documents/Studio/Kiln%20room/'], ['Studio', 'file:///Users/[USER]/Documents/Studio/']]);
});
test('a glance is not use, and a minute is', () => {
  const at = (mins) => one({ ...SAFARI, window: 'Bricks', url: 'https://bricks.example/a', text: ['Bricks'], mins }).when;
  assert.equal(at(0.5).engaged, null); assert.ok(at(3).engaged > at(3).found);
});
test('a name plain in one thing is known in another, and a month or a place is not somebody', () => {
  const [, page] = facts([{ ...CHAT, window: 'June Fenwick', text: ['June Fenwick', 'Is the kiln free?', 'It is'] }, { ...SAFARI, window: 'Plan', url: 'https://plans.example/a', text: ['Kiln plan', 'June Fenwick brings the bricks', 'June has the key', 'We meet in Harrow Bay in June 2027'] }]);
  assert.deepEqual(page.five.who, [{ name: 'June Fenwick', role: 'named', id: null, state: 'sure' }]);
});

const REQUEST = { format: 'presence.work.request', version: 1, from: '2026-10-01T00:00:00Z', to: '2026-10-07T00:00:00Z', map: { format: 'presence.map', version: 1, places: [] } };
const LOOKS = [{ ...MAIL, window: 'Oven quote', text: ['Nell Hart', 'Oven quote', '2 October 2026 at 08:12', 'To: Ada Quill', 'Secret bricks'] }, { ...SLACK, window: 'Sam Oduya (DM) - Kiln - Slack', text: ['Sam Oduya 9:02 AM', 'Hello'] }, { ...SAFARI, window: 'Bricks', url: 'https://bricks.example/a', text: ['Bricks', 'Nell Hart says no'] }];
test('only when asked, and nobody from mail or a chat unless mail was asked for', async () => {
  const ask = async (more) => answer(readRequest(JSON.stringify({ ...REQUEST, ...more })), async () => rowsOf(LOOKS));
  assert.ok((await ask({})).items.every((i) => !('five' in i) && !('shown' in i)));
  const plain = await ask({ five: true }); assert.ok(!/Sam Oduya","role|"role":"from"|Secret/.test(JSON.stringify(plain))); assert.ok(plain.items.filter((i) => i.kind === 'private').every((i) => !i.five)); assert.ok(plain.items.filter((i) => i.kind === 'conversation').every((i) => !i.five.who));
  assert.match(JSON.stringify(await ask({ five: true, mail: true })), /"role":"from"/);
});
test('nothing of it is in the summary, the only shape that leaves the computer', () => {
  const record = five(workRecord(rowsOf(LOOKS)), { mail: true }); assert.ok(publish(record, { mail: true }).items.some((i) => i.five));
  assert.ok(!/Nell|Sam|five|bricks\.example/.test(JSON.stringify(summary(record))));
});
test('a file\'s date comes from the disk only when asked, inside the home folder, and never through a link', async () => {
  const home = mkdtempSync(join(tmpdir(), 'work-'));
  try {
    mkdirSync(join(home, 'Kiln')); writeFileSync(join(home, 'Kiln', 'Quote 1.txt'), 'x'); symlinkSync('/etc/hosts', join(home, 'link'));
    assert.ok(bornAt('file:///Users/[USER]/Kiln/Quote%201.txt', home) > 0);
    for (const bad of ['file:///Users/[USER]/link', 'file:///Users/[USER]/../x', 'file:///Users/[USER]/%2e%2e/x', 'file:///etc/hosts', 'file://server/Users/[USER]/Kiln/Quote%201.txt', 'https://a.example/Users/[USER]/Kiln', 'file:///Users/[USER]/%ZZ', 'file:///Users/[USER]/gone', 'file:///Volumes/x/y']) assert.equal(bornAt(bad, home), null);
  } finally { rmSync(home, { recursive: true }); }
  const rows = async () => rowsOf([{ app: 'TextEdit', bundle: 'com.apple.TextEdit', window: 'a.txt', url: 'file:///Users/[USER]/a.txt', text: ['Bricks'] }]), asked = []; const born = (a) => { asked.push(a); return Date.UTC(2026, 0, 2); };
  await answer(readRequest(JSON.stringify({ ...REQUEST, five: true })), rows, born); await answer(readRequest(JSON.stringify({ ...REQUEST, files: true })), rows, born); assert.deepEqual(asked, []);
  assert.deepEqual((await answer(readRequest(JSON.stringify({ ...REQUEST, five: true, files: true })), rows, born)).items[0].five.when.made, { at: '2026-01-02T00:00:00.000Z', from: 'file' });
});

test('a screen made to be slow to read is not', () => {
  const at = Date.now(), n = 60_000;
  facts([{ ...SLACK, window: `${'(DM)'.repeat(n)}\n`, text: ['Hello'] }, { ...SLACK, window: `a${' - '.repeat(n)}\n`, text: ['Hello'] }, { ...SAFARI, window: 'Bricks', url: `https://bricks.example/${'#'.repeat(n)}\n`, text: ['Bricks'] }, { ...MAIL, window: 'Bricks', text: ['Nell Hart', 'Bricks', '2 October 2026 at 08:12', `To: ${'<'.repeat(n)}`, `Cc: ${'('.repeat(n)}`] }]);
  assert.ok(Date.now() - at < 5000);
});
