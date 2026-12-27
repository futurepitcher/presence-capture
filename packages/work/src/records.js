/**
 * The work record in a shape other apps can read too: `presence.records`, version 1. And the way back: what the person
 * said about it, as the `hands` a request takes. Pure, in memory, and nothing starts it. RECORDS.md has the shape.
 *
 * What the answer withheld stays withheld, because only the answer is read here. Every word that was on screen is in a
 * part named by `privacy.hold`, or in a record marked `keep: 'memory'`: neither is ever written down.
 */
import { createHash, createHmac } from 'node:crypto';
import { KINDS } from './links.js';

const APP = 'capture', METHOD = 'presence.work/1';
const DOMAINS = ['self', 'health', 'home', 'work', 'money', 'relationships', 'fun', 'creativity', 'spirit', 'purpose'];
/** Kinds the person writes themselves. They may go to the person's other devices. Any other kind stays on this one. */
const OWN_KINDS = [...KINDS, 'link'];
const OTHERS = ['mail', 'message', 'conversation'];
/** Of Capture's own fields, the ones with no word from the screen: what the summary has of a thing too. The rest stay in memory. */
const PLAIN = ['kind', 'app', 'from', 'minutes', 'doing', 'part'];

const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const list = (x) => (Array.isArray(x) ? x : typeof x === 'string' ? [x] : []);
const text = (x) => (typeof x === 'string' && x.trim() !== '' ? x.slice(0, 2000) : undefined);
const empty = (x) => x === undefined || x === null || (Array.isArray(x) && !x.length) || (object(x) && !Object.keys(x).length);
/** Without what is empty, but for the fields where null says something. */
const tidy = (o, told = []) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !empty(v) || (told.includes(k) && v === null)));
const instant = (x) => { const ms = typeof x === 'string' ? Date.parse(x) : NaN; return Number.isNaN(ms) ? undefined : new Date(ms).toISOString(); };
/** A day stays a day: nobody said what time it was. */
const moment = (x) => (/^\d{4}-\d\d-\d\d$/.test(x) ? (instant(x)?.startsWith(x) ? x : undefined) : instant(x));

// Ids and versions, the same in every app that writes this shape.

const NS = Buffer.from('8f0c7c0e5b7a4c1a9d3e2b6f51a7c0de', 'hex');
const uuid = (hash, version) => {
  const h = Buffer.from(hash.subarray(0, 16)); h[6] = (h[6] & 0x0f) | (version << 4); h[8] = (h[8] & 0x3f) | 0x80;
  return h.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
};
export const plain = (s) => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const uuid5 = (key) => uuid(createHash('sha1').update(NS).update(key.normalize('NFC')).digest(), 5);
export const linkId = (l) => `link:${uuid5(['link', l.from, l.role, l.to ?? `name=${plain(l.name)}`, ''].join('\n'))}`;
/** Sorted keys and no spaces, so the same content is the same text. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x ?? null)).join(',')}]`;
  if (object(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
/** The version, from the content. `found` and `engaged` only drift, so they don't make a new one. */
export function revOf({ rev, history, when, ...content }) {
  const { found, engaged, ...dates } = when ?? {};
  return `r_${createHash('sha256').update(canonical({ ...content, ...(Object.keys(dates).length && { when: dates }) })).digest('hex').slice(0, 16)}`;
}
const time = (at) => { const ms = typeof at === 'string' ? Date.parse(at) : NaN; return Number.isNaN(ms) ? -Infinity : ms; };
/** How many times the person has spoken on a record, as far as its writer knew. */
export const wordOf = (r) => r.rev?.word ?? (r.rev?.by === 'you' ? r.rev.n ?? 1 : 0);
/**
 * Which of two copies of one record stands. The person's Forget is final. Then the copy that knew more of what they
 * said, so a choice they took back stays taken back. Then their yes or no, then a rule or a model, then their `open`.
 */
export function ahead(a, b) {
  const forgot = (r) => r.kind === 'forgotten' && r.reason === 'person', aged = (r) => r.kind === 'forgotten';
  if (forgot(a) || forgot(b)) return !forgot(b) ? a : !forgot(a) ? b : time(a.at) <= time(b.at) ? a : b;
  const rank = (r) => (r.rev?.by !== 'you' ? 1 : r.state === 'open' ? 0 : 2);
  const [x, y] = [a, b].map((r) => (aged(r) ? [0, 1, r.n ?? Infinity, time(r.at), '~'] : [wordOf(r), rank(r), r.rev?.n ?? 1, time(r.rev?.at), r.rev?.id ?? revOf(r)]));
  const i = x.findIndex((v, k) => v !== y[k]);
  return i < 0 || x[i] > y[i] ? a : b;
}

/**
 * The work record's own ids are plain hashes of an address, so anyone who holds one can test it against a page they
 * guess. These are made with a secret the asking app keeps. Without one it stops: an id marked "for this computer only"
 * would still be a hash that can be tested, in every copy that ignores the mark, and would change once there is a key.
 */
const keyed = (key, ...parts) => uuid(createHmac('sha256', key).update(JSON.stringify(['presence.records', 1, ...parts])).digest(), 8);
const needKey = (key) => {
  if (!(typeof key === 'string' || key instanceof Uint8Array) || Buffer.byteLength(key) < 32) throw new Error('a key is needed: 32 random bytes or more, kept by the asking app');
};
const uidOf = (id) => String(id).slice(String(id).indexOf(':') + 1);
/** The asking app's own id where it has the right form. Otherwise one made from it. Null for what this shape can't hold. */
function placeId(p, key) {
  if (!/^[a-z][a-z_]{0,30}$/.test(p.kind)) return null;
  if (p.kind === 'domain') {
    const d = [uidOf(p.id), plain(p.name)].find((x) => DOMAINS.includes(x));
    return d ? `domain:${d}` : null;
  }
  return p.id.startsWith(`${p.kind}:`) && /^[A-Za-z0-9._~-]{1,100}$/.test(uidOf(p.id)) ? p.id : `${p.kind}:${keyed(key, 'place', p.kind, p.id)}`;
}
const placesOf = (map) => (Array.isArray(map?.places) ? map.places : []).filter((p) => object(p) && typeof p.id === 'string' && p.id !== '' && typeof p.kind === 'string');

/**
 * @param {object} answer  a `presence.work`, version 1, as `answer()` gives it
 * @param {{key: string | Uint8Array, at: string, map?: object, hands?: Record<string, {yes?: string[], no?: string[]}>, spoken?: Record<string, number>, asker?: string}} options
 *   key: a secret the asking app keeps on this computer, 32 bytes or more. The same one each time, or every id changes
 *   at: when this was asked
 *   map, hands: as they were in the request. With the map, its places are in the records too, as copies
 *   spoken: how many times the person has spoken on a tag, by its id, as `handsFrom` counts it. Without it, a guess they let be made again loses to their old choice
 *   asker: the name of the asking app, for what it calls its own places
 * @returns {{records: object[], left: {what: string, count: number}[]}}  left: what isn't in the records, in plain words
 */
export function toRecords(answer, { key, at, map, hands = {}, spoken = {}, asker = 'asker' } = {}) {
  needKey(key);
  if (!object(answer) || answer.format !== 'presence.work' || answer.version !== 1) throw new Error('this is not a presence.work, version 1');
  const now = instant(at); if (!now) throw new Error('at is needed: when this was asked');

  const records = new Map(), missed = new Map();
  const left = (what, count = 1) => { if (count) missed.set(what, (missed.get(what) ?? 0) + count); };
  const put = (r) => {
    const made = tidy(r); if (r.kind === 'link') made.id = linkId(r);
    if (records.has(made.id)) return;
    // A version is a plain hash of the content. On words that stay in memory it could be tested against a guess, so there is none.
    if (!made.privacy?.hold && made.privacy?.keep !== 'memory') made.rev = { ...made.rev, id: revOf(made) };
    records.set(made.id, made);
  };
  const rule = (by = 'rule') => ({ n: 1, at: now, by, app: APP, method: METHOD });
  // What the asking app sent came with no date, so it has none here, and any dated copy stands over it.
  const sent = (by, app) => ({ n: 1, at: null, by, app });
  /** A tag, with how often the person has spoken on it. */
  const tag = (l) => {
    const made = { kind: 'link', role: 'about', ...l }, n = Object.hasOwn(spoken ?? {}, linkId(made)) ? spoken[linkId(made)] : 0, word = Math.max(Number.isSafeInteger(n) ? n : 0, l.by === 'you' ? 1 : 0);
    put({ ...made, rev: { ...l.rev, ...(word > 0 && { word }) } });
  };
  const memory = { keep: 'memory', model: 'none', theirs: true };

  const places = new Map(); // the asking app's id: the record's
  const know = (p) => { if (!places.has(p.id)) places.set(p.id, placeId(p, key)); return places.get(p.id); };
  const mapped = placesOf(map); mapped.forEach(know);
  for (const p of mapped) {
    const id = places.get(p.id), { id: theirs, kind, name, also, in: up, ...more } = p;
    if (!id) { left('places of a kind or a part of life this shape does not have'); continue; }
    const own = tidy(more), rev = sent('import', APP);
    put({ id, kind, name: text(name), also: list(also).filter(text).map((x) => ({ name: x })), keys: id === theirs ? null : [{ in: asker, id: theirs }],
      ...(!empty(own) && { privacy: { hold: ['ext'] }, ext: { [APP]: own } }), rev });
    for (const x of list(up)) {
      const to = places.get(x);
      if (!to) left('places above that are not in the map'); else if (to !== id) put({ kind: 'link', from: id, role: 'in', to, state: 'sure', by: 'import', rev });
    }
  }

  const seen = new Set();
  for (const it of Array.isArray(answer.items) ? answer.items : []) {
    if (!object(it) || !text(it.id) || seen.has(it.id)) { left('things with no id, or one that was used already'); continue; }
    seen.add(it.id);
    const { id: theirs, kind, title, address, links, who, promises, five, ...rest } = it;
    const { who: names, what, where, when, ...facts } = object(five) ? five : {};
    const talk = OTHERS.includes(kind), call = kind === 'conversation' && rest.doing === 'meeting', hidden = kind === 'private', dates = whenOf(when, rest, call);
    const id = `${call ? 'event' : 'item'}:${keyed(key, 'item', theirs)}`;

    // `found` is the first look in the span that was asked for, which isn't when they first had it.
    const unsaid = tidy({ found: when?.found, made: dates.made ? null : when?.made });
    const own = tidy({ id: theirs, kind, ...rest, who: Array.isArray(names) ? who : null, five: tidy({ ...facts, when: unsaid }) }), words = tidy({ name: text(title), where: whereOf(where, address) });
    put({ id, kind: call ? 'event' : 'item', ...words, what: whatOf(what, kind, address, call), when: dates, ext: { [APP]: own },
      privacy: tidy({ keep: hidden ? 'memory' : 'device', model: 'none', hold: [...Object.keys(words), ...holdIn(own)], theirs: talk || null }), rev: rule() });

    // `five` leaves out firms and the person whose screen it is. Without it there is one name on a mail or a chat, and a chat's may be a group's.
    const shown = Array.isArray(names) ? names : text(who) ? [{ name: who, role: kind === 'mail' ? 'from' : 'with', state: kind === 'mail' ? 'sure' : 'guess' }] : [];
    for (const n of shown) {
      if (!object(n) || !text(n.name)) continue;
      if (n.name.includes('@') || (/\d/.test(n.name) && !/\p{L}/u.test(n.name))) { left('people shown only as an address or a number'); continue; }
      const to = /^(?:person|organization):[A-Za-z0-9._~-]{1,100}$/.test(n.id) ? n.id : null, role = /^[a-z_]{1,30}$/.test(n.role) ? n.role : 'named', whole = to || /\S\s+\S/.test(n.name.trim());
      put({ kind: 'link', from: id, role, to, name: text(n.name.trim()), state: n.state === 'sure' && whole && role !== 'named' ? 'sure' : 'guess', // a first name alone, or someone only mentioned, is never sure
        by: whole ? 'name' : role === 'named' ? 'mention' : 'guess', privacy: memory, rev: rule() });
    }

    for (const p of Array.isArray(promises) ? promises : []) {
      if (!object(p) || !text(p.line)) continue;
      const { line, due, who: whose, ...more } = p, pid = `promise:${keyed(key, 'promise', theirs, line)}`;
      put({ id: pid, kind: 'promise', data: tidy({ words: text(line), due_said: text(due), status: 'proposed' }), made_from: [{ id }], privacy: memory, ext: { [APP]: tidy({ who: whose, ...more }) }, rev: rule() });
      if (whose === 'me') put({ kind: 'link', from: pid, role: 'owner', to: 'person:me', state: 'guess', by: 'guess', privacy: memory, rev: rule() });
    }

    const tags = (Array.isArray(links) ? links : []).filter((l) => object(l) && typeof l.id === 'string' && typeof l.kind === 'string');
    tags.forEach(know);
    // The person's word goes in first, and nothing below replaces it.
    const said = Object.hasOwn(hands ?? {}, theirs) && object(hands[theirs]) ? hands[theirs] : {}, byHand = (l) => l.by === 'hand' || l.by === 'you';
    for (const [state, ids] of [['sure', [...list(said.yes), ...tags.filter(byHand).map((l) => l.id)]], ['no', list(said.no)]]) for (const x of ids) {
      const to = places.get(x) ?? null;
      if (!to) left('choices about a place that is not in the map'); else tag({ from: id, to, state, by: 'you', privacy: { keep: 'device', model: 'none' }, rev: sent('you', asker) });
    }
    for (const { kind: k, id: x, name, state, by, why, ...more } of tags) {
      if (byHand({ by })) continue;
      if (by === 'through') { left('tags that only follow from another tag: read them upward from it'); continue; }
      const to = places.get(x), own = tidy(more);
      if (!to) { left('tags on a place this shape does not have'); continue; }
      tag({ from: id, to, state: state === 'sure' ? 'sure' : 'guess', by: text(by) ?? 'guess', because: text(why)?.slice(0, 500),
        privacy: tidy({ keep: 'device', model: 'none', hold: empty(own) ? null : ['ext'] }), ext: empty(own) ? null : { [APP]: own }, rev: rule(['meaning', 'model'].includes(by) ? 'model' : 'rule') });
    }
  }

  left('choices about things that are not in this answer', Object.keys(hands ?? {}).filter((x) => !seen.has(x)).length);
  left('subjects to suggest: the person has not said yes to them', list(answer.suggestions).length);
  left('stretches of steady work or switching: worked out each time', list(answer.focus).length);
  left('times for each place: worked out each time', list(answer.time).length);
  left('other fields of the answer', Object.keys(answer).filter((k) => !['format', 'version', 'from', 'to', 'items', 'suggestions', 'focus', 'time'].includes(k)).length);
  return { records: [...records.values()], left: [...missed].map(([what, count]) => ({ what, count })) };
}

/** The parts of Capture's own fields that stay in memory: every one that isn't known to hold no words, so a new one is held too. */
function holdIn(own) {
  const held = Object.keys(own).filter((k) => !(PLAIN.includes(k) && ['string', 'number'].includes(typeof own[k])));
  return held.every((k) => /^[\w-]+$/.test(k)) ? held.map((k) => `ext.${APP}.${k}`) : ['ext']; // a path can't name a field with a dot in it
}
function whatOf(what, kind, address, call) {
  if (text(what?.type)) return { type: call && what.type === 'conversation' ? 'meeting' : what.type, format: text(what.format) ?? null, state: what.state === 'sure' ? 'sure' : 'guess' };
  const ending = kind === 'document' && typeof address === 'string' ? /^file:.*[^/]\.([a-z0-9]{1,8})$/i.exec(address)?.[1].toLowerCase() : null;
  return text(kind) && { type: call ? 'meeting' : kind, format: ending ?? null, state: 'sure' };
}
function whereOf(where, address) {
  const said = (Array.isArray(where) ? where : []).filter((w) => object(w) && text(w.name))
    .map((w) => ({ kind: w.kind === 'physical' ? 'physical' : 'digital', name: w.name, address: text(w.address) ?? null, state: w.state === 'sure' ? 'sure' : 'guess' }));
  if (said.length || !text(address)) return said;
  // With only an address, it goes by its site or its folder.
  const steps = address.replace(/^[a-z]+:\/\//i, '').split('/'), file = address.startsWith('file:');
  let name = (file ? steps.at(-2) : steps[0]) || address; try { name = decodeURIComponent(name); } catch { /* as it is */ }
  return [{ kind: 'digital', name, address, state: 'sure' }];
}
/** `from` and `to` are the first and last look inside the span that was asked for, so neither is when it was made or found. */
function whenOf(when, it, call) {
  const w = object(when) ? when : {}, made = call ? undefined : madeAt(w.made), stretches = Array.isArray(it.stretches) ? it.stretches.filter(object) : [];
  // Really used: an edit, or a minute or more.
  const used = [...stretches.filter((s) => s.minutes >= 1).map((s) => s.to), ...(Array.isArray(it.changes) ? it.changes : []).filter((c) => c?.sure === 'sure').map((c) => c.until ?? c.at)].map(instant).filter(Boolean).sort().at(-1);
  // The same call each week is one thing with many stretches, and no one start.
  const once = call && stretches.length === 1 ? stretches[0] : {}, starts = instant(once.from), ends = instant(once.to);
  return tidy({ made: made && tidy({ at: made, from: text(w.made.from), state: ['sure', 'guess'].includes(w.made.state) ? w.made.state : null }),
    engaged: moment(w.engaged) ?? used, starts, starts_state: starts && 'guess', ends, ends_state: ends && 'guess', ...(made?.length === 10 && { zone: null }) }, ['zone']);
}
/** A day with no time comes as its midnight on this computer's clock. It goes on as the day it was, in a zone nobody wrote down. */
function madeAt(made) {
  const at = moment(made?.at), d = new Date(at ?? NaN), two = (n) => String(n).padStart(2, '0');
  const day = at?.length > 10 && made.from !== 'file' && !(d.getHours() || d.getMinutes() || d.getSeconds() || d.getMilliseconds());
  return day ? `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}` : at;
}

/** The file other apps read. Everything in it is for this computer's memory until `copyFor` has been over it. */
export const bundleOf = (records, at) => ({ format: 'presence.records', version: 1, from: { app: APP }, at: instant(at), records });

/**
 * What may be written down on this computer ('disk'), or go to the person's other devices ('sync'). A record goes no
 * further than what it came from, and the parts it holds back are gone from the copy.
 * @param {object[]} records @param {'disk' | 'sync'} to
 */
export function copyFor(records, to) {
  const KEEP = ['memory', 'device', 'mine'], need = { disk: 1, sync: 2 }[to], all = new Map(records.map((r) => [r.id, r]));
  if (!need) throw new Error("a copy is for 'disk' or 'sync'");
  const far = (id, path = []) => {
    const r = all.get(id);
    if (!r) return id === 'person:me' || id.startsWith('domain:') ? 2 : 1;
    if (r.kind === 'forgotten') return 2;
    if (path.includes(id)) return 1;
    const own = r.privacy?.keep === undefined ? (OWN_KINDS.includes(r.kind) ? 2 : 1) : Math.max(0, KEEP.indexOf(r.privacy.keep));
    const from = [...(r.made_from ?? []).filter((m) => m.id).map((m) => m.id), ...(r.kind === 'link' ? [r.from, r.to] : [])].filter(Boolean);
    return Math.min(own, ...from.map((x) => far(x, [...path, id])));
  };
  return records.filter((r) => far(r.id) >= need && !(to === 'sync' && r.kind === 'link' && !r.to && r.role !== 'about')).map((r) => {
    const hold = list(r.privacy?.hold); if (!hold.length) return r;
    const { history, ...copy } = structuredClone(r); // what it said before is held too
    for (const path of hold) { const steps = path.split('.'), last = steps.pop(), at = steps.reduce((x, k) => x?.[k], copy); if (at && typeof at === 'object') delete at[last]; }
    if (copy.rev) { delete copy.rev.id; delete copy.rev.after; } // each was a hash of what is gone
    return copy;
  });
}

/**
 * The person's own yes and no, from a file of records, as the `hands` of a request. A choice they took back is in
 * neither, so a guess may be made again: `spoken` tells `toRecords` they were heard, and without it the guess would lose
 * to their old choice. Only their word counts here: what a rule or a model said is worked out anew.
 *
 * A saved record can't say which item it is, because its id is keyed and the item's own id was never written down. So
 * ask once without hands, give that answer here, and ask again with what comes back.
 * @param {object} bundle  `presence.records`, version 1
 * @param {{key: string | Uint8Array, map?: object, answer?: object}} options  the same key; the map and an answer for the span
 * @returns {{hands: Record<string, {yes: string[], no: string[]}>, spoken: Record<string, number>, left: {what: string, count: number}[]}}
 */
export function handsFrom(bundle, { key, map, answer } = {}) {
  needKey(key);
  if (!object(bundle) || bundle.format !== 'presence.records' || bundle.version !== 1 || !Array.isArray(bundle.records)) throw new Error('this is not a presence.records, version 1');
  const records = bundle.records.filter((r) => object(r) && typeof r.id === 'string');
  const items = new Map([...records.map((r) => r.ext?.[APP]?.id), ...(Array.isArray(answer?.items) ? answer.items : []).map((i) => i?.id)].filter(text).map((x) => [keyed(key, 'item', x), x]));
  const places = new Map(); for (const p of placesOf(map)) { const id = placeId(p, key); if (id) places.set(id, [...(places.get(id) ?? []), p.id]); }

  const gone = new Set(records.filter((r) => r.kind === 'forgotten' && r.reason === 'person').map((r) => r.id)), stands = new Map(), spoken = {};
  for (const r of records) if (r.kind === 'link' && r.role === 'about' && object(r.rev) && typeof r.to === 'string') {
    stands.set(r.id, stands.has(r.id) ? ahead(stands.get(r.id), r) : r);
    const n = wordOf(r); if (Number.isSafeInteger(n) && n > (spoken[r.id] ?? 0)) spoken[r.id] = n;
  }

  const hands = new Map(), missed = { things: 0, places: 0 };
  for (const l of stands.values()) {
    if (l.rev.by !== 'you' || gone.has(l.id) || gone.has(l.from) || gone.has(l.to) || !['sure', 'no'].includes(l.state)) continue;
    const item = items.get(uidOf(l.from)), ids = places.get(l.to) ?? (map ? [] : [l.to]);
    if (!item) { missed.things++; continue; }
    if (!ids.length) { missed.places++; continue; }
    const h = hands.get(item) ?? { yes: [], no: [] }; hands.set(item, h);
    h[l.state === 'no' ? 'no' : 'yes'].push(...ids);
  }
  return { hands: Object.fromEntries(hands), spoken, left: [{ what: 'choices about things that are not in this answer', count: missed.things }, { what: 'choices about a place that is not in the map', count: missed.places }].filter((x) => x.count) };
}
