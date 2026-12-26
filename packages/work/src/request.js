/**
 * One question from an app that keeps the person's map: what was worked on in this span, and which of their places does
 * each thing belong to? JSON in, JSON out, and nothing kept. The answer holds words from the screen, so it is for the
 * app that asked, on this computer. FORMAT.md has both shapes.
 */
import { layers } from './layers.js';
import { connect, KINDS } from './links.js';
import { publish, workRecord } from './record.js';

const DAY = 24 * 60 * 60_000;
export const MOST_BYTES = 8 * 1024 * 1024;
const MOST_PLACES = 5000, MOST_HANDS = 20_000;

/** Said in our own words, so it can go to a log: a parser's or a server's message can quote what was on screen. */
export class RequestError extends Error {}
const must = (ok, message) => { if (!ok) throw new RequestError(message); };
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const strings = (x) => (Array.isArray(x) ? x.filter((s) => typeof s === 'string' && s !== '') : []);

/** @param {string} text  what came in */
export function readRequest(text) {
  let r; try { r = JSON.parse(text); } catch { throw new RequestError('the request is not JSON'); }
  must(object(r) && r.format === 'presence.work.request', 'the request is not a presence.work.request');
  must(r.version === 1, 'only version 1 of the request is known');
  const from = Date.parse(r.from), to = Date.parse(r.to);
  must(typeof r.from === 'string' && typeof r.to === 'string' && from < to, 'from and to are needed, as times, from before to');
  must(to - from <= 7 * DAY, 'a request covers 7 days at most');
  must(object(r.map) && r.map.format === 'presence.map' && r.map.version === 1 && Array.isArray(r.map.places), 'the map is not a presence.map, version 1');
  must(r.map.places.length <= MOST_PLACES, 'the map has too many places');
  must(r.hands === undefined || object(r.hands), 'hands is not an object');
  const places = r.map.places.filter((p) => object(p) && typeof p.id === 'string' && p.id !== '' && KINDS.includes(p.kind) && typeof p.name === 'string' && p.name.trim() !== '')
    .map((p) => ({ id: p.id, kind: p.kind, name: p.name, also: strings(p.also), about: typeof p.about === 'string' ? p.about : '', in: strings(p.in), homes: strings(p.homes) }));
  const hands = Object.entries(r.hands ?? {}); must(hands.length <= MOST_HANDS, 'too many hands');
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), mail: r.mail === true, map: { places }, hands: Object.fromEntries(hands.filter(([, h]) => object(h)).map(([id, h]) => [id, { yes: strings(h.yes), no: strings(h.no) }])) };
}

/** @param {ReturnType<typeof readRequest>} request @param {(from: string, to: string) => Promise<object[]>} rows */
export async function answer({ from, to, mail = false, map, hands }, rows) {
  return publish(layers(connect(workRecord(await rows(from, to), { from, to, messages: mail }), map, { hands })), { gist: true, mail });
}
