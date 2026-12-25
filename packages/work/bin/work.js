#!/usr/bin/env node
/**
 * Prints the work record for a span, read through a grant like any agent's.
 *
 *   presence-capture-work --from <time> --to <time> [--map <file>] [--summary] -- <command that starts the MCP server>
 *
 * --summary prints the only shape meant to leave the computer: no title, address or word that was on screen.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { connect, openCapture, publish, summary, workRecord } from '../src/index.js';

const USAGE = 'usage: presence-capture-work --from <time> --to <time> [--map <file>] [--summary] -- <server command>\n';
const split = process.argv.indexOf('--');
let o;
try {
  if (split < 0) throw new Error('no server command');
  o = parseArgs({ args: process.argv.slice(2, split), options: { from: { type: 'string' }, to: { type: 'string' }, map: { type: 'string' }, summary: { type: 'boolean' } } }).values;
  if (!o.from || !o.to || !process.argv[split + 1]) throw new Error('--from, --to and a server command are needed');
} catch (err) {
  process.stderr.write(`${err.message}\n${USAGE}`);
  process.exit(2);
}
const map = o.map ? JSON.parse(readFileSync(o.map, 'utf8')) : { places: [] };
const [command, ...args] = process.argv.slice(split + 1);
const capture = await openCapture({ command, args });
try {
  const record = connect(workRecord(await capture.rows(o.from, o.to), { from: o.from, to: o.to }), map);
  process.stdout.write(`${JSON.stringify(o.summary ? summary(record) : publish(record), null, 2)}\n`);
} finally {
  capture.close();
}
