/** Through a real store, its gate and the reference server: what the person hid was never there to leave out. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openStore, parseExclusionList } from '@presence-capture/schema';
import { createGate } from '../../schema/src/gate.js';
import { connect, openCapture, publish, summary, workRecord } from '../src/index.js';
import { play } from './play.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const NOTES = { app: 'Pages', bundle: 'com.apple.iWork.Pages', window: 'Harbor Bakery plan', doc: 'plan' };
const person = {
  zone: 'Z',
  docs: { plan: { lines: ['Harbor Bakery plan', 'Costs', 'Ovens cost 18,000 in all.', 'Rent is 3,200 a month.', 'People', 'Two bakers to start.'] } },
  days: [{ date: '2026-09-15', acts: [
    { at: '09:00', ...NOTES, do: [{ wait: 30 }, { edit: 'Ovens', to: 'Ovens cost 21,500 in all.' }] },
    { at: '09:20', app: 'Safari', bundle: 'com.apple.Safari', window: 'Accounts | Moth Bank', url: 'https://moth.example/a', text: ['Balance MARKEXCLUDED'] },
    { at: '09:30', ...NOTES, do: [{ add: 'Password: MARKSECRET99x', after: 'end' }, { wait: 20 }, { cut: 'Password' }] },
    { at: '09:40', ...NOTES, do: [{ wait: 20 }, { edit: 'Rent', to: 'Rent is MARKFORGOTTEN a month.' }] },
    { at: '10:00', app: 'Mail', bundle: 'com.apple.mail', window: 'Re: MARKMAIL', text: ['MARKMAIL body'] },
    { at: '10:05', locked: true },
  ] }],
};
const MAP = { places: [{ id: 'p', kind: 'project', name: 'Harbor Bakery' }] };

async function fixture(t, observations, { exclude = '' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pcap-work-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const key = randomBytes(32), path = join(dir, 's.sqlite'), keyFile = join(dir, 'key');
  writeFileSync(keyFile, key.toString('hex'), { mode: 0o600 });
  const store = openStore(path, { masterKey: key });
  t.after(() => store.close());
  const gate = createGate(store, { fragments: parseExclusionList(exclude) });
  for (const o of observations) gate.ingest(o);
  const grant = store.issueGrant({ clientId: 'work-test', expiresAt: '2099-01-01T00:00:00Z' });
  const args = ['--no-warnings', here('../../mcp/src/stdio.js'), '--store', path, '--grant', grant, '--master-key-file', keyFile];
  const read = async (from, to) => { const c = await openCapture({ command: process.execPath, args }); try { return await c.rows(from, to); } finally { c.close(); } };
  return { store, args, read, dir };
}

test('hidden words reach neither the record nor the summary, and forgetting changes the next answer', async (t) => {
  const { observations, problems } = play(person);
  assert.deepEqual(problems, []);
  const { store, read } = await fixture(t, observations, { exclude: 'Moth Bank' });
  const span = ['2026-09-15T08:00:00Z', '2026-09-15T11:00:00Z'];
  const work = async () => connect(workRecord(await read(...span)), MAP);

  const before = await work(), text = JSON.stringify(publish(before));
  assert.ok(text.includes('MARKFORGOTTEN'));
  assert.deepEqual(before.items.find((i) => i.kind === 'document').changes[0].after, 'Ovens cost 21,500 in all.');
  assert.doesNotMatch(text, /MARKEXCLUDED|MARKSECRET|MARKMAIL|moth\.example/i);

  store.revoke({ scopeKind: 'time_range', scopeValue: '2026-09-15T09:40:00.000Z/2026-09-15T09:59:59.000Z' });
  const after = await work();
  assert.doesNotMatch(JSON.stringify(publish(after)), /MARKFORGOTTEN/);
  assert.doesNotMatch(JSON.stringify(summary(after)), /MARK|Ovens|Rent is/);
});

test('a span longer than one page is read whole, whether or not the server pages', async (t) => {
  const observations = Array.from({ length: 257 }, (_, i) => ({ at: new Date(Date.parse('2026-09-15T09:00:00Z') + i * 5000).toISOString(), kind: 'screen', app: 'Pages', bundle: 'com.apple.iWork.Pages', window: 'Plan', extraction: 'accessibility', text: `Line ${i}` }));
  const { read } = await fixture(t, observations);
  const rows = await read('2026-09-15T08:00:00Z', '2026-09-15T12:00:00Z');
  assert.equal(new Set(rows.map((r) => r.presence_capture_untrusted.provenance.capture_id)).size, 257);
});

test('the command prints the record, or the summary alone', async (t) => {
  const { args, dir } = await fixture(t, play(person).observations, { exclude: 'Moth Bank' });
  writeFileSync(join(dir, 'map.json'), JSON.stringify(MAP));
  const run = (...extra) => JSON.parse(execFileSync(process.execPath, [here('../bin/work.js'), '--from', '2026-09-15T08:00:00Z', '--to', '2026-09-15T11:00:00Z', '--map', join(dir, 'map.json'), ...extra, '--', process.execPath, ...args], { encoding: 'utf8' }));
  assert.equal(run().format, 'presence.work');
  const short = run('--summary');
  assert.equal(short.format, 'presence.work.summary');
  assert.ok(short.items.some((i) => i.links.some((l) => l.name === 'Harbor Bakery')));
});

test('a request answers on stdout, and what goes wrong is one line with no word from the screen', async (t) => {
  const { args } = await fixture(t, play(person).observations, { exclude: 'Moth Bank' });
  const ask = (input, server = [process.execPath, ...args]) => spawnSync(process.execPath, [here('../bin/work.js'), '--request', '--', ...server], { encoding: 'utf8', input });
  const request = { format: 'presence.work.request', version: 1, from: '2026-09-15T08:00:00Z', to: '2026-09-15T11:00:00Z', map: { format: 'presence.map', version: 1, ...MAP } };
  const first = ask(JSON.stringify(request)); assert.equal(first.status, 0); assert.equal(first.stderr, '');
  const plan = JSON.parse(first.stdout).items.find((i) => i.kind === 'document'); assert.deepEqual(plan.links.map((l) => [l.id, l.state, l.by]), [['p', 'sure', 'name']]);
  const second = ask(JSON.stringify({ ...request, hands: { [plan.id]: { no: ['p'] } } })); assert.deepEqual(JSON.parse(second.stdout).items.find((i) => i.id === plan.id).links, []);
  for (const r of [ask('MARK'), ask(JSON.stringify(request), [process.execPath, '-e', "console.error('MARKSERVER'); process.exit(3)"]), ask(JSON.stringify(request), ['/nowhere/MARKSERVER']), ask(JSON.stringify(request), [process.execPath, '-e', "console.log('MARK not json')"])]) {
    assert.notEqual(r.status, 0); assert.equal(r.stdout, ''); assert.match(r.stderr, /^[^\n]+\n$/); assert.doesNotMatch(r.stderr, /MARK/);
  }
});
