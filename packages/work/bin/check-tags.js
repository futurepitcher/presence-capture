#!/usr/bin/env node
/**
 * Lets a person check the tags on their own work, and says how many were right. Everything stays on this computer, and it
 * prints counts, never a word from the screen.
 *
 *   node bin/check-tags.js page  <folder> <from> <to> <mail|no-mail> <command that starts the MCP server>
 *   node bin/check-tags.js score <folder> <from> <to> <mail|no-mail> <the same command>
 *
 * The folder holds the person's `map.json` (FORMAT.md). `page` writes `check.html` there, for the person alone to open: it
 * shows what was on screen. Its button saves `tag-answers.json`, with ids and counts only. Move it into the folder as
 * `answers.json`, and `score` counts them, corrects up to three things and counts the others again.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect, openCapture, publish, workRecord } from '../src/index.js';
const [step, dir, from, to, mail, ...server] = process.argv.slice(2);
if (!['page', 'score'].includes(step) || !['mail', 'no-mail'].includes(mail) || !server.length) {
  process.stderr.write('usage: check-tags (page|score) <folder> <from> <to> (mail|no-mail) <server command>\n');
  process.exit(2);
}
const file = (n) => join(dir, n), save = (n, x) => writeFileSync(file(n), x, { mode: 0o600 });
const n = (a, f) => a.reduce((o, x) => ((o[f(x)] = (o[f(x)] ?? 0) + 1), o), {});
const own = (i) => i.links.filter((l) => l.by !== 'through' && l.kind !== 'task');
/** Every place it was for: `whole`. At least one of them: `fits`. */
const whole = (i, truth) => (truth.length ? truth.every((id) => i.links.some((l) => l.id === id)) : !own(i).length);
const fits = (i, truth) => (truth.length ? i.links.some((l) => truth.includes(l.id)) : !own(i).length);
let capture;
try {
  const map = JSON.parse(readFileSync(file('map.json'), 'utf8'));
  capture = await openCapture({ command: server[0], args: server.slice(1), quiet: true });
  const record = workRecord(await capture.rows(from, to), { from, to, messages: mail === 'mail' }), tag = (hands) => publish(connect(record, map, { hands })).items;
  const items = tag({}), shown = items.filter((i) => i.kind !== 'app' && i.kind !== 'private' && i.minutes >= 0.2).sort((a, b) => b.minutes - a.minutes).slice(0, 30);
  if (step === 'page') {
    const edits = items.flatMap((i) => i.changes.map((c) => ({ in: i.title, what: c.what, before: c.before, after: c.after })));
    const data = JSON.stringify({ places: map.places.filter((p) => p.kind !== 'task').map((p) => ({ id: p.id, name: p.name })), edits, items: shown.map((i) => ({ id: i.id, what: i.title ?? `${i.app} (a mail or a chat)`, at: i.from, minutes: i.minutes, tags: own(i).map((l) => ({ id: l.id, name: l.name, why: l.why })) })) }).replace(/</g, '\\u003c');
    save('check.html', `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><title>Check my tags</title>
<style>body{font:16px system-ui;max-width:720px;margin:32px auto;padding:0 16px;background:#0d0b14;color:#eee}section{border-top:1px solid #333;padding:12px 0}small{color:#aaa;display:block}select,input,button{font:inherit;margin-top:6px}label{display:inline-block;margin:4px 14px 0 0}</style>
<h1>Check my tags</h1><p>This page stays on this computer. Tick everything each thing was for, one place or several, then press Save at the end.</p><div id="list"></div><h2>Edits</h2><div id="edits"></div>
<p><label>Edits it missed: <input id="missed" type="number" min="0" value="0"></label></p><button id="save">Save my answers</button><p id="done"></p>
<script type="application/json" id="data">${data}</script><script>
const d=JSON.parse(document.getElementById('data').textContent),el=(t,x)=>{const e=document.createElement(t);if(x!=null)e.textContent=x;return e},pick=(o)=>{const s=el('select');for(const [v,t] of o){const p=el('option',t);p.value=v;s.append(p)}return s};
const rows=d.items.map(i=>{const s=el('section');s.append(el('b',i.what),el('small',new Date(i.at).toLocaleTimeString()+', '+i.minutes+' min'),el('div',i.tags.length?'Tagged: '+i.tags.map(t=>t.name+' ('+t.why+')').join(', '):'No tag'));
const box=(id,text,on)=>{const l=el('label'),c=el('input');c.type='checkbox';c.value=id;c.checked=on;l.append(c,' '+text);s.append(l);return c};const had=i.tags.map(t=>t.id),b=d.places.map(p=>box(p.id,p.name,had.includes(p.id))),ok=box('','I checked this one',false);for(const c of b)c.onchange=()=>{ok.checked=true};list.append(s);return[i,b,ok]});
const ed=d.edits.map(c=>{const s=el('section');s.append(el('b',c.what+(c.in?' in '+c.in:'')),el('small','Before: '+(c.before||'nothing')),el('small','After: '+(c.after||'nothing')));const q=pick([['','Not checked'],['right','I did that'],['wrong','I did not do that']]);s.append(q);edits.append(s);return q});
save.onclick=()=>{const truth={};for(const[i,b,ok]of rows)if(ok.checked)truth[i.id]=b.filter(c=>c.checked).map(c=>c.value);const e=ed.map(q=>q.value).filter(Boolean);
const a=el('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({truth,edits:{right:e.filter(x=>x==='right').length,wrong:e.filter(x=>x==='wrong').length,missed:+missed.value||0}})],{type:'application/json'}));a.download='tag-answers.json';a.click();done.textContent='Saved to your Downloads. You can close this page.'};
</script>`);
    console.log({ things: n(items, (i) => i.kind), edits: edits.length, tags: n(items.flatMap((i) => i.links), (l) => l.state), reasons: n(items.flatMap(own), (l) => l.by), withNoTag: shown.filter((i) => !own(i).length).length, toCheck: shown.length });
  } else {
    const { truth, edits } = JSON.parse(readFileSync(file('answers.json'), 'utf8')), asked = shown.filter((i) => Object.hasOwn(truth, i.id));
    const score = (list, skip = []) => { const l = list.filter((i) => Object.hasOwn(truth, i.id) && !skip.includes(i.id)); return `${l.filter((i) => fits(i, truth[i.id])).length} of ${l.length} right, ${l.filter((i) => whole(i, truth[i.id])).length} with every place`; };
    const by = {}; for (const i of asked) for (const l of own(i)) (by[l.by] ??= { right: 0, wrong: 0 })[truth[i.id].includes(l.id) ? 'right' : 'wrong']++;
    const talk = asked.filter((i) => i.kind === 'mail' || i.kind === 'message'), hands = {}; let now = items;
    for (let k = 0; k < 3; k++) { const i = now.filter((x) => asked.some((a) => a.id === x.id) && !hands[x.id] && !whole(x, truth[x.id])).sort((a, b) => b.minutes - a.minutes)[0]; if (!i) break; hands[i.id] = { yes: truth[i.id], no: own(i).map((l) => l.id).filter((id) => !truth[i.id].includes(id)) }; now = tag(hands); }
    const fixed = Object.keys(hands);
    console.log({ checked: asked.length, tags: score(items), mailAndMessages: talk.length ? score(talk) : 'none checked', byReason: by, corrections: fixed.length, othersBefore: score(items, fixed), othersAfter: score(now, fixed), edits });
  }
} catch (err) { console.log('It stopped:', ['ENOENT', 'EACCES'].includes(err?.code) ? err.code : 'Capture could not be read, or a file was not as expected'); process.exitCode = 1; } finally { capture?.close(); }
