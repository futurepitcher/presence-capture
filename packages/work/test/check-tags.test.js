import test from 'node:test'; import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process'; import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url';
const BIN = fileURLToPath(new URL('../bin/check-tags.js', import.meta.url));
const row = (n, at, app, type, content, url = null) => ({ presence_capture_untrusted: { provenance: { capture_id: `cap_${n}`, sequence: n, captured_at: `2026-09-15T${at}Z`, source_app: app, source_url: url, capture_type: type, extraction: 'accessibility' }, content } });
const look = (n, at, app, name, window, text) => [row(n, `${at}:00.000`, app, 'activity', JSON.stringify({ app: name, window, state: 'active' })), row(n + 1, `${at}:05.000`, app, 'screen_text', text)];
const ROWS = [...look(0, '09:00', 'com.apple.iWork.Pages', 'Pages', 'Harbor Bakery SECRETPLAN', 'SECRETLINE one</script><script>alert(1)'), ...look(2, '09:05', 'com.apple.TextEdit', 'TextEdit', 'Untitled SECRETSHEET', '412 x 18'), ...look(4, '09:07', 'com.apple.mail', 'Mail', 'Re: SECRETSUBJECT', 'SECRETMAIL'),
  row(6, '09:09:00.000', 'com.apple.loginwindow', 'activity', JSON.stringify({ app: 'loginwindow', window: '', state: 'locked' }))];
const SERVER = `require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/call' ? { content: [{ type: 'text', text: process.env.ROWS }] } : {} })); });`;

test('the page is for the person alone, what is printed is counts, and a correction is counted on the others', () => {
  const dir = mkdtempSync(join(tmpdir(), 'check-')), run = (step, mail, server = SERVER) => spawnSync(process.execPath, [BIN, step, dir, '2026-09-15T00:00:00Z', '2026-09-16T00:00:00Z', mail, process.execPath, '-e', server], { encoding: 'utf8', env: { ...process.env, ROWS: JSON.stringify(ROWS) } });
  try {
    writeFileSync(join(dir, 'map.json'), JSON.stringify({ format: 'presence.map', version: 1, places: [{ id: 'p-harbor', kind: 'project', name: 'Harbor Bakery' }, { id: 'p-tax', kind: 'project', name: 'Tax' }] }));
    const page = () => readFileSync(join(dir, 'check.html'), 'utf8'), data = () => JSON.parse(page().split('id="data">')[1].split('</script>')[0]);
    let r = run('page', 'no-mail'); assert.equal(r.status, 0); assert.ok(!/SECRET/.test(r.stdout + r.stderr)); assert.equal(statSync(join(dir, 'check.html')).mode & 0o077, 0);
    assert.ok(!page().includes('alert(1)')); assert.equal(data().items.length, 2);
    r = run('page', 'mail'); assert.equal(data().items.length, 3); assert.ok(!/SECRETSUBJECT|SECRETMAIL/.test(page())); assert.ok(data().items.some((i) => i.what === 'Mail (a mail or a chat)'));
    const [, sheet] = data().items.sort((a, b) => a.at.localeCompare(b.at)); assert.equal(sheet.tags[0].id, 'p-harbor');
    writeFileSync(join(dir, 'answers.json'), JSON.stringify({ truth: { [data().items.find((i) => /PLAN/.test(i.what)).id]: ['p-harbor'], [sheet.id]: ['p-tax'] }, edits: { right: 0, wrong: 0, missed: 0 } }));
    r = run('score', 'mail'); assert.equal(r.status, 0); assert.match(r.stdout, /tags: '1 of 2 right, 1 with every place'/); assert.match(r.stdout, /corrections: 1/); assert.match(r.stdout, /othersAfter: '1 of 1 right, 1 with every place'/); assert.ok(!/SECRET/.test(r.stdout + r.stderr));
    r = run('page', 'mail', "console.log('SECRETODD'); console.error('SECRETERR')"); assert.equal(r.status, 1); assert.ok(!/SECRET/.test(r.stdout + r.stderr));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
