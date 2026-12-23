#!/usr/bin/env node
/**
 * The soak: what the app costs to leave running, on a real Mac. Every minute it notes the app's CPU
 * time and memory, the store's size on disk and how many captures it holds; then it says what that
 * comes to. It reads counts and sizes, never what was captured, and changes nothing.
 *
 *   node scripts/soak.mjs --days 7                 # note until then; Ctrl-C stops it, and says so far
 *   node scripts/soak.mjs --report soak.jsonl      # say again what was noted
 *
 * Run again with the same --out (soak.jsonl by default), it goes on from there. Leave it in a
 * Terminal window, or under `caffeinate -i` to keep the Mac from sleeping (sleep isn't counted
 * otherwise). --store names another store, --process another program, --every other seconds.
 * No dependencies.
 */

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const KNOWN = ['days', 'every', 'out', 'store', 'process', 'report'];
const options = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const [name, value] = [process.argv[i].replace(/^--/, ''), process.argv[i + 1]];
  if (!process.argv[i].startsWith('--') || !KNOWN.includes(name) || value === undefined) {
    process.stderr.write(`usage: soak.mjs [${KNOWN.map((n) => `--${n} …`).join('] [')}]\n`);
    process.exit(2);
  }
  options[name] = value;
}
const number = (name, fallback) => {
  const value = Number(options[name] ?? fallback);
  if (!(value > 0)) { process.stderr.write(`--${name} must be a number above 0\n`); process.exit(2); }
  return value;
};

/** CPU time as ps writes it, in seconds: [[days-]hours:]minutes:seconds, with a fraction on a Mac. */
function seconds(text) {
  const [days, clock] = text.includes('-') ? text.split('-') : ['0', text];
  return clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) + Number(days) * 86_400;
}

/** Running programs with this name: pid, CPU seconds so far, and memory in bytes. */
function running(name) {
  const { stdout, status } = spawnSync('ps', ['-axo', 'pid=,time=,rss=,comm='], { encoding: 'utf8' });
  if (status !== 0) throw new Error('ps failed');
  return stdout.split('\n').map((line) => line.match(/^\s*(\d+)\s+(\S+)\s+(\d+)\s+(.*)$/)).filter(Boolean)
    .filter((m) => basename(m[4].trim()) === name)
    .map((m) => ({ pid: Number(m[1]), cpu: seconds(m[2]), rss: Number(m[3]) * 1024 }));
}

/** Every file under the store's folder: the store, its log, and anything else it keeps. */
const sizeOf = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .reduce((sum, f) => {
    try { return sum + statSync(join(f.parentPath, f.name)).size; } catch { return sum; /* gone meanwhile */ }
  }, 0);

function sample(name, store) {
  // Opened for this moment only, so it never holds up the app's own housekeeping.
  const db = new DatabaseSync(store, { readOnly: true });
  let captures;
  try {
    captures = Object.fromEntries(db.prepare('SELECT capture_type AS t, COUNT(*) AS n FROM capture_event GROUP BY capture_type').all().map((r) => [r.t, r.n]));
  } finally {
    db.close();
  }
  const [app] = running(name);
  return { at: new Date().toISOString(), app: app ?? null, bytes: sizeOf(dirname(store)), captures };
}

const MB = 1024 * 1024;
const total = (captures) => Object.values(captures).reduce((sum, n) => sum + n, 0);

/** What the samples come to. Only time the app was seen at both ends of counts; a longer gap (asleep, this not running) doesn't. */
function report(samples, longest) {
  let [observed, cpu] = [0, 0];
  for (let i = 1; i < samples.length; i++) {
    const [a, b] = [samples[i - 1], samples[i]];
    const elapsed = (Date.parse(b.at) - Date.parse(a.at)) / 1000;
    if (!a.app || !b.app || a.app.pid !== b.app.pid || elapsed > longest) continue;
    observed += elapsed;
    cpu += b.app.cpu - a.app.cpu;
  }
  const memory = samples.filter((s) => s.app).map((s) => s.app.rss).sort((x, y) => x - y);
  const [first, last] = [samples[0], samples.at(-1)];
  const days = (Date.parse(last.at) - Date.parse(first.at)) / 86_400_000;
  return {
    days, observedHours: observed / 3600,
    cpuPercent: observed ? (100 * cpu) / observed : null,
    memoryMedian: memory[Math.floor(memory.length / 2)] ?? null, memoryMost: memory.at(-1) ?? null,
    bytesStart: first.bytes, bytesEnd: last.bytes, bytesPerMonth: days >= 1 ? ((last.bytes - first.bytes) / days) * 30 : null,
    capturesPerDay: days >= 1 ? (total(last.captures) - total(first.captures)) / days : null,
  };
}

function say(samples, every) {
  if (samples.length < 2) { process.stdout.write('Too little noted to say anything yet.\n'); return; }
  const r = report(samples, every * 3);
  const mb = (bytes) => (bytes === null ? 'not seen' : `${(bytes / MB).toFixed(0)} MB`);
  process.stdout.write(`
Over ${r.days.toFixed(1)} days, ${r.observedHours.toFixed(1)} hours of them with the app running and the Mac awake:

| What | Measured | Budget |
|---|---|---|
| CPU, average, of one core | ${r.cpuPercent === null ? 'not seen' : `${r.cpuPercent.toFixed(1)}%`} | none set |
| Memory, median and most | ${mb(r.memoryMedian)}, ${mb(r.memoryMost)} | 250 MB |
| Store on disk, start and end | ${mb(r.bytesStart)}, ${mb(r.bytesEnd)} | |
| Growth, at this rate | ${r.bytesPerMonth === null ? 'not known before a day has passed' : `${mb(r.bytesPerMonth)} a month`} | 1,024 MB a month |
| Captures a day | ${r.capturesPerDay === null ? 'not known before a day has passed' : Math.round(r.capturesPerDay).toLocaleString('en-US')} | |
`);
}

function main() {
  const every = number('every', 60);
  const out = resolve(options.report ?? options.out ?? 'soak.jsonl');
  const samples = existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  if (options.report) return say(samples, every);

  const store = resolve(options.store ?? join(homedir(), 'Library/Application Support/Presence Capture/store.sqlite'));
  if (!existsSync(store)) { process.stderr.write(`there's no store at ${store}: open Presence Capture first, or name one with --store\n`); process.exit(2); }
  const name = options.process ?? 'Presence Capture';
  if (running(name).length === 0) { process.stderr.write(`${name} isn't running: open it first\n`); process.exit(2); }

  const end = Date.now() + number('days', 7) * 86_400_000;
  const note = () => {
    try {
      const s = sample(name, store);
      appendFileSync(out, `${JSON.stringify(s)}\n`, { mode: 0o600 });
      samples.push(s);
    } catch (err) {
      // The store can be busy for a moment: the next minute will do.
      process.stderr.write(`missed one: ${err.message}\n`);
    }
  };
  const stop = () => { clearInterval(timer); say(samples, every); process.exit(0); };
  process.stdout.write(`Noting ${name} every ${every} s, in ${out}. Ctrl-C to stop.\n`);
  note();
  const timer = setInterval(() => { note(); if (Date.now() >= end) stop(); }, every * 1000);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main();
