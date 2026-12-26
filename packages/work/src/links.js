/**
 * Connects a work record to the person's own map: domains, goals, spaces, projects, tasks, skills and curiosities.
 *
 * A tag that is wrong takes the person one tap to fix, and a missing one is never seen. So everything with a word to go
 * on gets a tag, and says whether it is `sure` or a `guess`. The rules, in order:
 *   1. their own yes or no wins, always;
 *   2. a place's whole name in a title, on a folder or at the top: sure;
 *   3. a folder or an address they tied to a place: sure, unless a title names another;
 *   4. nothing sure: the best guess there is, from a name further down, shared words, what it is kept beside, or what was
 *      open around it;
 *   5. no place at all: the nearest domain, as a guess, where the words give a reason for one.
 * It never makes a new place. A new curiosity is suggested, and added only by the person. Domains, goals and spaces follow
 * from the project. Every tag says why, and points at what it was read from.
 */
import { AREA_WORDS } from './areas.js';
import { wordsOf } from './changes.js';
import { foldersOf, withinOf } from './within.js';

export const KINDS = ['domain', 'goal', 'space', 'project', 'task', 'skill', 'curiosity'];
const COMMON = new Set(('he she him her his hers old full number numbers size sizes a about after again all also am an and any are as at back be because been before best better between both but by can change check come day days did do does doing done down draft each edit email end every few file finish first fix for from get give go good great had has have help here home how i idea ideas if in into is it its job just keep know last learn let life like line list little live long look make many may me meet meeting more most much my need new next no not note notes now of off on one only open or other our out over own page part people place plan plans project put read ready review right run same save say see send set should show side small so some start stop take task tasks team than that the their them then there these they thing things this three through time to today too try two up update us use very want was way we week weeks well were what when where which who why will with work working write year years you your guide tips things nothing without since once properly turn four five six seven eight nine ten monday tuesday wednesday thursday friday morning evening hour hours minute minutes month months january february march april june july august september october november december else ever yet both such another around instead rather').split(' '));
const stem = (w) => w.replace(/['’]s$/, '').replace(/(?:ies)$/, 'y').replace(/(?<=[^s])s$/, '').replace(/(?<=.{4})(?:ing|ed)$/, '');
const telling = (s) => wordsOf(String(s ?? '')).filter((w) => /^\p{L}{3,}/u.test(w) && !COMMON.has(w)).map(stem).filter((w) => !COMMON.has(w));
const flat = (s) => ` ${wordsOf(String(s ?? '')).join(' ')} `;
const holds = (text, name) => { const n = flat(name); return n.trim().length > 2 && text.includes(n); };
/** A file's title may end in its kind ("Harbor Bakery.txt"), which is no part of its name. */
const nameOf = (it) => (it.address?.startsWith('file:') ? String(it.title ?? '').replace(/\.[a-z0-9]{1,8}$/i, '') : it.title ?? '');
const under = (address, home) => {
  const norm = (s) => { let t = s; try { t = decodeURIComponent(s); } catch { /* as it is */ } return t.toLowerCase().replace(/^(?:https?|file):\/\//, '').replace(/^www\./, '').replace(/\/$/, ''); };
  const a = norm(address), h = norm(home); return h !== '' && (a === h || a.startsWith(`${h}/`));
};

/** One of these at most is guessed, and one of those: a thing is rarely about two projects. */
const PLACE = ['project', 'goal', 'space'], INTEREST = ['skill', 'curiosity'];
/** Above this, a guess stands on words of its own. Below it, it is only the best there is. */
const FLOOR = { place: 2, interest: 1.75 };

/**
 * @param {ReturnType<import('./record.js').workRecord>} record
 * @param {{places: {id: string, kind: string, name: string, also?: string[], about?: string, in?: string[], homes?: string[]}[]}} map
 * @param {{hands?: Record<string, {yes?: string[], no?: string[]}>, choices?: Record<string, string[] | null>}} [options]
 *   hands: what the person put on or took off an item, by item id. Its other tags stay.
 *   choices: everything an item belongs to, by item id, in place of what would be found: place ids, or null for none.
 */
export function connect(record, map, { hands = {}, choices = {} } = {}) {
  const all = map.places.filter((p) => KINDS.includes(p.kind));
  const byId = new Map(all.map((p) => [p.id, p]));
  const up = (p, out = []) => { for (const id of p.in ?? []) { const q = byId.get(id); if (q && q !== p && !out.includes(q)) { out.push(q); up(q, out); } } return out; };
  const names = (p) => [p.name, ...(p.also ?? [])];
  // A one-word name made of an everyday word ("Home") claims half the web, so it needs a second reason.
  const strong = (n) => telling(n).length >= 2 || (wordsOf(n).length === 1 && telling(n).length === 1 && n.length >= 5);
  const about = new Map(all.map((p) => [p.id, new Set(telling(`${names(p).join(' ')} ${p.about ?? ''}`))]));
  const share = new Map(); for (const p of all) if (p.kind !== 'domain') for (const w of about.get(p.id)) share.set(`${p.kind}\0${w}`, (share.get(`${p.kind}\0${w}`) ?? 0) + 1);
  const chosen = (it) => Object.hasOwn(choices, it.id), said = (it) => (Object.hasOwn(hands, it.id) ? hands[it.id] ?? {} : {});
  const no = (it, id) => (said(it).no ?? []).includes(id);

  const words = new Map(record.items.map((it) => {
    const count = new Map(); for (const l of it.words) for (const w of new Set(telling(l))) count.set(w, (count.get(w) ?? 0) + 1);
    return [it.id, { title: new Set(telling(`${nameOf(it)} ${it.address?.startsWith('file:') ? foldersOf(it.address).join(' ') : decode(it.address)}`)), body: count, text: flat(it.words.join(' \n ')) }];
  }));
  /** What only a few items hold says more than what most hold. */
  const held = new Map(); for (const w of words.values()) for (const x of new Set([...w.title, ...w.body.keys()])) held.set(x, (held.get(x) ?? 0) + 1);
  const rare = (w) => (held.get(w) ?? 0) <= Math.max(3, record.items.length * 0.2);

  // First, what is sure by a hand, a name or a home, and what is named further down.
  const first = new Map(record.items.map((it) => [it.id, plainly(it)]));
  const sures = (it, kinds) => [...first.get(it.id).values()].filter((l) => l.state === 'sure' && kinds.includes(l.kind));
  // Then the words of what is sure teach what each project's things are about, on this computer, for this record.
  const learned = new Map();
  for (const it of record.items) if (it.kind === 'document') for (const l of sures(it, ['project'])) {
    const m = learned.get(l.id) ?? new Map(); learned.set(l.id, m);
    for (const [w, n] of words.get(it.id).body) if (w.length >= 4 && n >= 2 && rare(w)) m.set(w, (m.get(w) ?? 0) + 1);
  }
  const only = (id, w) => [...learned].every(([k, m]) => k === id || !m.has(w));
  // Then, by folder and site, what the things kept there are.
  const kept = new Map(), where = new Map(record.items.map((it) => [it.id, it.kind === 'private' ? [] : withinOf(it.address)]));
  const keep = (it, id, weight) => { for (const g of where.get(it.id)) { const m = kept.get(g) ?? new Map(); kept.set(g, m); const v = m.get(id) ?? new Map(); m.set(id, v); v.set(it.id, Math.max(v.get(it.id) ?? 0, weight)); } };
  for (const it of record.items) for (const l of sures(it, [...PLACE, ...INTEREST])) keep(it, l.id, 1);

  const begun = record.items.flatMap((it) => it.stretches.map((x) => ({ it, from: Date.parse(x.from), to: Date.parse(x.to) }))).sort((a, b) => a.from - b.from), ended = [...begun].sort((a, b) => a.to - b.to);
  const weighed = new Map(record.items.map((it) => [it.id, it.kind === 'private' || chosen(it) ? [] : weigh(it)]));
  // What stands on words of its own says something of the things beside it too, though less.
  for (const it of record.items) if (!sures(it, [...PLACE, ...INTEREST]).length) { const [x] = weighed.get(it.id).filter((x) => x.firm); if (x) keep(it, x.p.id, 0.5); }

  const pooled = new Map();
  const faint = new Set(); // tagged only for want of anything better: still free to be a new subject
  const items = record.items.map((it) => {
    if (it.kind === 'private') return { ...it, links: [] };
    const found = first.get(it.id), src = it.sources[0] ?? null;
    const add = (p, state, by, why, evidence) => { if (!found.has(p.id) && !no(it, p.id)) found.set(p.id, link(p, state, by, why, evidence)); };
    if (!chosen(it)) {
      guess(it, found, add, src);
      tasks(it, found, add, src);
    }
    // Upward from what is there: a task's project; a project's goal, space and domain.
    for (const l of [...found.values()].sort((a, b) => (a.state === 'sure' ? 0 : 1) - (b.state === 'sure' ? 0 : 1))) for (const q of up(byId.get(l.id))) {
      const had = found.get(q.id); if (no(it, q.id) || (had && (had.state === 'sure' || l.state === 'guess'))) continue;
      if (q.kind === 'project' && [...found.values()].some((x) => x.kind === 'project' && x.id !== q.id && x.state === 'sure')) continue;
      found.set(q.id, link(q, l.state, 'through', `through ${l.name}`, l.evidence));
    }
    if (!chosen(it) && !found.size && it.kind !== 'app') { const d = nearest(it); if (d) { faint.add(it.id); add(d.p, 'guess', 'words', 'its words lean that way', { capture: src, words: d.hit.slice(0, 5).join(', ') }); } }
    return { ...it, links: order([...found.values()]) };
  });
  return { ...record, items, suggestions: suggest(items, faint) };

  function plainly(it) {
    const found = new Map(); if (it.kind === 'private') return found;
    const src = it.sources[0] ?? null, put = (p, state, by, why, evidence) => { if (!no(it, p.id)) found.set(p.id, link(p, state, by, why, evidence)); };
    if (chosen(it)) { for (const id of choices[it.id] ?? []) if (byId.has(id)) put(byId.get(id), 'sure', 'hand', 'you chose it', null); return found; }
    const title = flat(nameOf(it)), folders = foldersOf(it.address).map(flat), text = words.get(it.id).text, down = [];
    // A home covers what is under it, and the longest one is the most exact.
    const homes = new Map();
    if (it.address) for (const p of all) for (const h of p.homes ?? []) if (under(it.address, h)) { const had = homes.get(p.kind); if (!had || h.length > had.h.length) homes.set(p.kind, { h, ps: [p] }); else if (h.length === had.h.length && !had.ps.includes(p)) had.ps.push(p); }
    for (const id of said(it).yes ?? []) if (byId.has(id)) found.set(id, link(byId.get(id), 'sure', 'hand', 'you put it there', null));
    for (const p of all) {
      if (p.kind === 'domain' || found.has(p.id)) continue;
      const n = names(p).filter(strong).find((x) => holds(title, x));
      if (n) { put(p, 'sure', 'name', 'its name is in the title', { capture: src, words: n }); continue; }
      const f = names(p).filter(strong).find((x) => folders.some((d) => holds(d, x)));
      if (f) { put(p, 'sure', 'name', 'its name is on the folder', { capture: src, words: f }); continue; }
      const m = p.kind === 'project' && names(p).filter((x) => telling(x).length >= 2 || (telling(x).length === 1 && wordsOf(x).length > 1 && rare(telling(x)[0]) && /\p{Lu}/u.test(x.slice(1)))).find((x) => holds(text, x));
      // Named once somewhere inside, it may only be mentioned. At the top, it is what this is about.
      if (m) { const lines = it.words.map((l) => holds(flat(l), m)); down.push({ p, m, top: lines.slice(0, 3).some(Boolean), n: lines.filter(Boolean).length }); }
    }
    for (const [kind, { h, ps }] of homes) {
      const named = [...found.values()].some((l) => l.kind === kind && l.by === 'name' && l.why === 'its name is in the title' && !ps.some((p) => p.id === l.id));
      for (const p of ps) if (!found.has(p.id) || found.get(p.id).by === 'name') put(p, named ? 'guess' : 'sure', 'home', 'you tied this address to it', { capture: src, words: h });
    }
    // Two projects named inside one thing: not clear which, so the one named most is a guess.
    const known = [...found.values()].some((l) => l.kind === 'project'), left = down.filter(({ p }) => !found.has(p.id) && !no(it, p.id)).sort((a, b) => b.top - a.top || b.n - a.n);
    if (left.length && !known) put(left[0].p, left[0].top && left.length === 1 ? 'sure' : 'guess', left[0].top && left.length === 1 ? 'name' : 'mention', it.kind === 'document' ? 'its name is in the document' : 'its name is on the page', { capture: src, words: left[0].m });
    return found;
  }

  /** Every place it shares a word with, the best first. */
  function weigh(it) {
    const w = words.get(it.id), has = (x) => w.title.has(x) || w.body.has(x), beside = besides(it);
    return all.filter((p) => (PLACE.includes(p.kind) || INTEREST.includes(p.kind)) && !no(it, p.id)).map((p) => {
      // A word of its name counts double; so does one in the title. A word many places share, or many items hold, counts little.
      const own = new Set(names(p).flatMap(telling)); let n = 0; const hit = [];
      for (const x of about.get(p.id)) if (has(x)) {
        const by = share.get(`${p.kind}\0${x}`) === 1 ? 1 : 0.4;
        n += by * (own.has(x) ? 1.5 : 1) * (rare(x) ? 1 : 0.4) * (w.title.has(x) ? 2 : 1) * Math.min(2, 1 + (w.body.get(x) ?? 0) / 8); hit.push(x);
      }
      let taught = 0;
      for (const [x] of learned.get(p.id) ?? []) if (!about.get(p.id).has(x) && has(x) && only(p.id, x)) { taught += w.title.has(x) ? 1 : 0.35; if (hit.length < 6) hit.push(x); }
      n += Math.min(3, taught);
      // Opened in the middle of work on a project, it is more likely about it.
      const near = beside.has(p.id); if (near && hit.length) n += 1;
      // One shared word of a longer name is chance ("Harbor seals"). A subject with a one-word name ("Lichens") has only that.
      const firm = (hit.length >= 2 || names(p).some((m) => telling(m).length === 1 && hit.includes(telling(m)[0]))) && n >= (INTEREST.includes(p.kind) ? FLOOR.interest : FLOOR.place);
      return { p, n, hit, near, firm };
    }).filter((x) => x.hit.length || x.near).sort((a, b) => b.firm - a.firm || b.n - a.n);
  }

  function guess(it, found, add, src) {
    if (it.kind === 'app') return;
    const has = (kinds, state) => [...found.values()].some((l) => kinds.includes(l.kind) && (!state || l.state === state));
    const list = weighed.get(it.id).filter((x) => !found.has(x.p.id));
    const words_ = (x) => add(x.p, 'guess', 'words', x.near ? 'it shares words with it, and you opened it while working on it' : 'it shares words with it', { capture: src, words: x.hit.slice(0, 5).join(', ') });
    const settled = it.kind === 'page' && has(INTEREST, 'sure'); // a lesson they tied to a skill is about that
    const place = list.find((x) => PLACE.includes(x.p.kind)), interest = list.find((x) => INTEREST.includes(x.p.kind));
    if (place?.firm && !settled && !has(PLACE)) words_(place);
    if (interest?.firm && !has(INTEREST)) words_(interest);
    if (has([...PLACE, ...INTEREST])) return;
    // Nothing stands on its own. What it is kept with is the next best reason, then any word at all, then what was open around it.
    const mates = beside(it);
    if (mates) { add(mates.p, 'guess', 'beside', mates.why, { capture: src, words: null }); return; }
    faint.add(it.id);
    const whole = together(it);
    if (whole) { add(whole.p, 'guess', 'words', whole.why, { capture: src, words: whole.hit.slice(0, 5).join(', ') }); return; }
    // A word said once in passing ("half", "park") is no reason. One of its name, one in the title, two, or one repeated is.
    const w = words.get(it.id), any = list.filter((x) => x.hit.length >= 2 || x.hit.some((h) => w.title.has(h) || w.body.get(h) >= 2 || names(x.p).flatMap(telling).includes(h)))[0];
    if (any) { words_(any); return; }
    const lean = nearest(it); if (lean) return;
    const near = list.find((x) => x.near); if (near) add(near.p, 'guess', 'beside', 'you opened it while working on it', { capture: src, words: null });
  }

  /** What most of the things kept beside it are: its own folder first, then the one above, or the site. */
  function beside(it) {
    for (const g of where.get(it.id)) {
      const votes = [...(kept.get(g) ?? [])].map(([id, v]) => ({ p: byId.get(id), n: [...v].reduce((n, [from, w]) => n + (from === it.id ? 0 : w), 0) })).filter((x) => x.n && !no(it, x.p.id)).sort((a, b) => b.n - a.n || KINDS.indexOf(b.p.kind) - KINDS.indexOf(a.p.kind));
      if (votes.length) return { p: votes[0].p, why: g.startsWith('file/') ? 'other things in its folder are about it' : 'other pages of this site are about it' };
    }
    return null;
  }

  /** One quote says little, and a folder of them says more: the words of everything kept with it, taken as one. */
  function together(it) {
    for (const g of where.get(it.id)) {
      if (!pooled.has(g)) {
        const inside = record.items.filter((o) => where.get(o.id).includes(g)); let best = null;
        if (inside.length > 1) for (const p of all.filter((x) => PLACE.includes(x.kind) || INTEREST.includes(x.kind))) {
          const own = new Set(names(p).flatMap(telling)); let n = 0; const hit = [];
          for (const x of about.get(p.id)) {
            const k = inside.filter((o) => words.get(o.id).title.has(x) || words.get(o.id).body.has(x)).length; if (!k) continue;
            // A word found here and hardly anywhere else is what this folder is about.
            n += (share.get(`${p.kind}\0${x}`) === 1 ? 1 : 0.4) * (own.has(x) ? 1.5 : 1) * (k / held.get(x)) * Math.min(3, k); hit.push(x);
          }
          if (n >= 1 && (!best || n > best.n)) best = { p, n, hit, why: g.startsWith('file/') ? 'its folder shares words with it' : 'this site shares words with it' };
        }
        pooled.set(g, best);
      }
      const b = pooled.get(g); if (b && !no(it, b.p.id)) return b;
    }
    return null;
  }

  function tasks(it, found, add, src) {
    const w = words.get(it.id), has = (x) => w.title.has(x) || w.body.has(x);
    // A task is worked on when what changed is about it, or what was read is, inside its own project.
    const inside = (p) => (p.in ?? []).map((id) => found.get(id)).find((l) => l?.kind === 'project');
    const changed = it.changes.map((c) => ({ c, words: new Set(telling(`${c.before ?? ''} ${c.after ?? ''} ${c.near ?? ''}`)) }));
    for (const p of all.filter((x) => x.kind === 'task' && !found.has(x.id))) {
      const mine = [...about.get(p.id)], project = inside(p); if (!mine.length) continue;
      const hit = changed.map((c) => ({ c: c.c, n: mine.filter((x) => c.words.has(x)) })).filter((x) => x.n.length).sort((x, y) => y.n.length - x.n.length)[0];
      const shared = mine.filter(has);
      if (hit && (project || hit.n.length >= 2)) add(p, 'guess', 'words', 'you changed words about it', { capture: hit.c.sources[0], at: hit.c.at, words: hit.n.join(', ') });
      else if (shared.length && (project ? shared.some((x) => w.title.has(x)) || shared.length >= Math.min(2, mine.length) : shared.length >= 2 && shared.length >= mine.length * 0.6 && shared.some((x) => w.title.has(x)))) add(p, 'guess', 'words', 'it shares words with it', { capture: src, words: shared.join(', ') });
    }
  }

  /** The domain its words lean to: by the places in it, and by everyday words for that part of life. */
  function nearest(it) {
    const w = words.get(it.id);
    return all.filter((p) => p.kind === 'domain' && !no(it, p.id)).map((p) => {
      const mine = new Set([...about.get(p.id), ...telling((AREA_WORDS[p.name.toLowerCase()] ?? []).join(' '))]);
      for (const q of all) if (up(q).includes(p)) for (const x of about.get(q.id)) mine.add(x);
      const hit = [...mine].filter((x) => w.title.has(x) || w.body.has(x));
      return { p, hit, n: hit.reduce((n, x) => n + (w.title.has(x) ? 2 : 1), 0) };
    }).filter((x) => x.n >= 2).sort((a, b) => b.n - a.n)[0];
  }

  /** The projects this was opened in the middle of: work on one just before and just after, or up to ten minutes before. */
  function besides(it) {
    const out = new Set();
    const at = (list, key, time) => { let lo = 0, hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid][key] <= time) lo = mid + 1; else hi = mid; } return lo; };
    for (const s of it.stretches) {
      const from = Date.parse(s.from), to = Date.parse(s.to), near = [];
      for (let i = at(ended, 'to', from + 1000) - 1; i >= 0 && from - ended[i].to < 10 * 60_000; i--) if (ended[i].it !== it) { near.push(ended[i]); break; }
      for (let i = at(begun, 'from', to - 1001); i < begun.length && begun[i].from - to < 10 * 60_000; i++) if (begun[i].it !== it) { near.push(begun[i]); break; }
      for (const n of near) for (const l of sures(n.it, ['project'])) out.add(l.id);
    }
    return out;
  }
}
const link = (p, state, by, why, evidence) => ({ kind: p.kind, id: p.id, name: p.name, state, by, why, evidence });
const order = (ls) => ls.sort((a, b) => (a.state === b.state ? 0 : a.state === 'sure' ? -1 : 1) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
const decode = (u) => { try { return decodeURIComponent((u ?? '').replace(/^\w+:\/\/[^/]+/, '')).replace(/[-_/+.]/g, ' '); } catch { return ''; } };

/** A subject they keep reading about that nothing in their map covers: three pages or more, offered as a curiosity. */
function suggest(items, faint) {
  const free = items.filter((i) => i.kind === 'page' && (!i.links.length || faint.has(i.id)) && i.minutes >= 0.5);
  const by = new Map(), form = new Map(), other = new Map();
  const mostly = (i) => { // the words a page keeps coming back to, or has in its title
    const n = new Map(); for (const l of [i.title ?? '', i.title ?? '', ...i.words]) for (const w of new Set(wordsOf(l))) { const [s] = telling(w); if (s) { n.set(s, (n.get(s) ?? 0) + 1); if (!form.has(s) || w.length < form.get(s).length) form.set(s, w); } }
    return [...n].filter(([, c]) => c >= 3).map(([w]) => w); };
  for (const i of items) if (!free.includes(i)) for (const w of mostly(i)) other.set(w, (other.get(w) ?? 0) + 1);
  for (const i of free) for (const w of mostly(i)) by.set(w, [...(by.get(w) ?? []), i]);
  const out = [], used = new Set(); const time = (l) => l.reduce((n, i) => n + i.minutes, 0);
  for (const [w, list] of [...by].filter(([w]) => (other.get(w) ?? 0) <= 1).sort((a, b) => b[1].length - a[1].length || time(b[1]) - time(a[1]))) {
    const left = list.filter((i) => !used.has(i.id));
    if (left.length < 3) continue;
    left.forEach((i) => used.add(i.id));
    out.push({ kind: 'curiosity', name: form.get(w) ?? w, state: 'ask', why: `${left.length} pages about it, ${Math.round(time(left))} minutes`, items: left.map((i) => i.id) });
  }
  return out;
}
