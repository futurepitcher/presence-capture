#!/usr/bin/env node
/**
 * Prints the work record for a span, read through a grant like any agent's.
 *
 *   presence-capture-work --from <time> --to <time> [--map <file>] [--summary] -- <command that starts the MCP server>
 *   presence-capture-work --request -- <command that starts the MCP server>
 *
 * --summary prints the only shape meant to leave the computer: no title, address or word that was on screen.
 * --request reads one request (FORMAT.md) as JSON from stdin, with the map and the person's yes and no in it. What goes
 * wrong is one line on stderr, with no word from the screen.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { answer, connect, layers, openCapture, publish, readRequest, RequestError, summary, workRecord } from '../src/index.js';
import { MOST_BYTES } from '../src/request.js';

const USAGE = 'usage: presence-capture-work (--from <time> --to <time> [--map <file>] [--summary] | --request) -- <server command>\n';
const split = process.argv.indexOf('--');
let o;
try {
  if (split < 0) throw new Error('no server command');
  o = parseArgs({ args: process.argv.slice(2, split), options: { from: { type: 'string' }, to: { type: 'string' }, map: { type: 'string' }, summary: { type: 'boolean' }, request: { type: 'boolean' } } }).values;
  if (!process.argv[split + 1]) throw new Error('a server command is needed');
  if (o.request ? o.from || o.to || o.map || o.summary : !o.from || !o.to) throw new Error(o.request ? '--request takes no other option' : '--from and --to are needed');
} catch (err) {
  process.stderr.write(`${err.message}\n${USAGE}`);
  process.exit(2);
}
const [command, ...args] = process.argv.slice(split + 1);
const print = (x) => new Promise((ok) => process.stdout.write(`${JSON.stringify(x, null, o.request ? 0 : 2)}\n`, ok));

if (o.request) {
  let capture;
  try {
    const parts = []; let size = 0;
    for await (const part of process.stdin) { size += part.length; if (size > MOST_BYTES) throw new RequestError('the request is too long'); parts.push(part); }
    const request = readRequest(Buffer.concat(parts).toString('utf8'));
    capture = await openCapture({ command, args, quiet: true });
    await print(await answer(request, capture.rows));
  } catch (err) {
    process.stderr.write(`${err instanceof RequestError ? err.message : "Capture couldn't be read"}\n`);
    process.exitCode = 1;
  } finally {
    capture?.close();
  }
} else {
  const map = o.map ? JSON.parse(readFileSync(o.map, 'utf8')) : { places: [] };
  const capture = await openCapture({ command, args });
  try {
    const record = layers(connect(workRecord(await capture.rows(o.from, o.to), { from: o.from, to: o.to }), map));
    await print(o.summary ? summary(record) : publish(record));
  } finally {
    capture.close();
  }
}
