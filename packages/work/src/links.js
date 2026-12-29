/**
 * Connects a work record to the person's own map: domains, goals, spaces, projects, tasks, skills and curiosities.
 *
 * The rules, in order:
 *   1. their own choice wins, always;
 *   2. a place they tied to a folder or an address, or a place's whole name in a title: sure;
 *   3. words it shares with a place, or where the last ones like it went: only ever a question;
 *   4. nothing: no tag. It never makes a new place. A new curiosity is suggested, and added only by the person.
 * Domains, goals and spaces follow from the project. Every tag says why, and points at what it was read from.
 */
import { wordsOf } from './changes.js';

export const KINDS = ['domain', 'goal', 'space', 'project', 'task', 'skill', 'curiosity'];
const COMMON = new Set(('a about after again all also am an and any are as at back be because been before best better between both but by can change check come day days did do does doing done down draft each edit email end every few file finish first fix for from get give go good great had has have help here home how i idea ideas if in into is it its job just keep know last learn let life like line list little live long look make many may me meet meeting more most much my need new next no not note notes now of off on one only open or other our out over own page part people place plan plans project put read ready review right run same save say see send set should show side small so some start stop take task tasks team than that the their them then there these they thing things this three through time to today too try two up update us use very want was way we week weeks well were what when where which who why will with work working write year years you your guide tips things nothing without since once properly turn four five six seven eight nine ten monday tuesday wednesday thursday friday morning evening hour hours minute minutes month months january february march april june july august september october november december else ever yet both such another around instead rather').split(' '));
const stem = (w) => w.replace(/['’]s$/, '').replace(/(?:ies)$/, 'y').replace(/(?<=[^s])s$/, '').replace(/(?<=.{4})(?:ing|ed)$/, '');
const telling = (s) => wordsOf(String(s ?? '')).filter((w) => /^\p{L}{3,}/u.test(w) && !COMMON.has(w)).map(stem).filter((w) => !COMMON.has(w));
const flat = (s) => ` ${wordsOf(String(s ?? '')).join(' ')} `;
const holds = (text, name) => { const n = flat(name); return n.trim().length > 2 && text.includes(n); };
const under = (address, home) => {
  const norm = (s) => s.toLowerCase().replace(/^(?:https?|file):\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
  const a = norm(address), h = norm(home); return a === h || a.startsWith(`${h}/`);
};

/**
 * @param {ReturnType<import('./record.js').workRecord>} record
 * @param {{places: {id: string, kind: string, name: string, also?: string[], about?: string, in?: string[], homes?: string[]}[]}} map
 * @param {{choices?: Record<string, string[] | null>}} [options]  what the person chose, by item id: place ids, or null for none
 */
export function connect(record, map, { choices = {} } = {}) {
  const byId = new Map(map.places.map((p) => [p.id, p]));
  const up = (p, out = []) => { for (const id of p.in ?? []) { const q = byId.get(id); if (q && !out.includes(q)) { out.push(q); up(q, out); } } return out; };
  const names = (p) => [p.name, ...(p.also ?? [])];
  // A one-word name made of an everyday word ("Home") claims half the web, so it needs a second reason.
  const strong = (n) => telling(n).length >= 2 || (wordsOf(n).length === 1 && telling(n).length === 1 && n.length >= 5);
  const about = new Map(map.places.map((p) => [p.id, new Set(telling(`${names(p).join(' ')} ${p.about ?? ''}`))]));
  const share = new Map(); for (const p of map.places) if (p.kind !== 'domain') for (const w of about.get(p.id)) share.set(`${p.kind}\0${w}`, (share.get(`${p.kind}\0${w}`) ?? 0) + 1);

  const words = new Map(record.items.map((it) => {
    const count = new Map(); for (const l of it.words) for (const w of new Set(telling(l))) count.set(w, (count.get(w) ?? 0) + 1);
    return [it.id, { title: new Set(telling(`${it.title ?? ''} ${decode(it.address)}`)), body: count, text: flat(it.words.join(' \n ')) }];
  }));
  /** What only a few items hold says more than what most hold. */
  const held = new Map(); for (const w of words.values()) for (const x of new Set([...w.title, ...w.body.keys()])) held.set(x, (held.get(x) ?? 0) + 1);
  const rare = (w) => (held.get(w) ?? 0) <= Math.max(3, record.items.length * 0.2);

  // First, what is sure by a name, an address or a choice.
  const first = new Map(record.items.map((it) => [it.id, sureOf(it)]));
  // Then the words of what is sure teach what each project's things are about, on this computer, for this record.
  const learned = new Map();
  for (const it of record.items) if (it.kind === 'document') for (const l of first.get(it.id).values()) if (l.kind === 'project' && l.state === 'sure') {
    const m = learned.get(l.id) ?? new Map(); learned.set(l.id, m);
    for (const [w, n] of words.get(it.id).body) if (w.length >= 4 && n >= 2 && rare(w)) m.set(w, (m.get(w) ?? 0) + 1);
  }
  const only = (id, w) => [...learned].every(([k, m]) => k === id || !m.has(w));

  function sureOf(it) {
    const found = new Map(); if (it.kind === 'private') return found;
    const src = it.sources[0] ?? null;
    const add = (p, state, why, evidence) => found.set(p.id, { kind: p.kind, id: p.id, name: p.name, state, why, evidence });
    if (it.id in choices) { for (const id of choices[it.id] ?? []) { const p = byId.get(id); if (p) add(p, 'sure', 'you chose it', null); } return found; }
    const title = flat(it.title), all = words.get(it.id).text;
    for (const p of map.places) {
      if (p.kind === 'domain') continue;
      const home = it.address && (p.homes ?? []).find((h) => under(it.address, h));
      if (home) { add(p, 'sure', 'you tied this address to it', { capture: src, words: home }); continue; }
      const n = names(p).filter(strong).find((x) => holds(title, x));
      if (n) { add(p, 'sure', 'its name is in the title', { capture: src, words: n }); continue; }
      const m = p.kind === 'project' && names(p).filter((x) => telling(x).length >= 2 || (telling(x).length === 1 && wordsOf(x).length > 1 && rare(telling(x)[0]) && /\p{Lu}/u.test(x.slice(1)))).find((x) => holds(all, x));
      // Named once somewhere inside, it may only be mentioned. At the top, it is what this is about.
      const lines = m ? it.words.map((l) => holds(flat(l), m)) : []; const firmly = lines.slice(0, 3).some(Boolean);
      if (m) add(p, firmly ? 'sure' : 'ask', it.kind === 'document' ? 'its name is in the document' : 'its name is on the page', { capture: src, words: m });
    }
    // Two projects named in one place: not clear which, so both are a question, unless one was tied to it or is in the title.
    const ps = [...found.values()].filter((l) => l.kind === 'project'), firm = ps.filter((l) => l.why !== 'its name is in the document' && l.why !== 'its name is on the page');
    if (ps.length > 1) for (const l of ps) if (firm.length !== 1 || l !== firm[0]) l.state = 'ask';
    return found;
  }

  const items = record.items.map((it) => {
    const found = first.get(it.id);
    const add = (p, state, why, evidence) => { if (!found.has(p.id)) found.set(p.id, { kind: p.kind, id: p.id, name: p.name, state, why, evidence }); };
    if (it.kind === 'private') return { ...it, links: [] };
    if (!(it.id in choices)) {
      const src = it.sources[0] ?? null, w = words.get(it.id), has = (x) => w.title.has(x) || w.body.has(x);
      const places = (k) => [...found.values()].filter((l) => l.kind === k && l.state === 'sure');
      const score = (p) => {
        // A word of its name counts double; so does one in the title. A word many places share, or many items hold, counts little.
        const own = new Set(names(p).flatMap(telling)); let n = 0; const hit = [];
        for (const x of about.get(p.id)) if (has(x)) {
          const by = share.get(`${p.kind}\0${x}`) === 1 ? 1 : 0.4;
          n += by * (own.has(x) ? 1.5 : 1) * (rare(x) ? 1 : 0.4) * (w.title.has(x) ? 2 : 1) * Math.min(2, 1 + (w.body.get(x) ?? 0) / 8); hit.push(x);
        }
        let taught = 0;
        for (const [x] of learned.get(p.id) ?? []) if (!about.get(p.id).has(x) && has(x) && only(p.id, x)) { taught += w.title.has(x) ? 1 : 0.35; if (hit.length < 6) hit.push(x); }
        return { p, n: n + Math.min(3, taught), hit };
      };
      if (it.kind !== 'app') {
        // Opened in the middle of work on a project, it is more likely about it. That alone tags nothing.
        const beside = besides(it);
        const settled = ['skill', 'curiosity'].some((k) => places(k).length) && it.kind === 'page'; // a lesson they tied to a skill is about that
        for (const k of settled ? [] : ['project', 'goal', 'space', 'skill', 'curiosity']) {
          if (places(k).length && !['skill', 'curiosity'].includes(k)) continue;
          const list = map.places.filter((p) => p.kind === k && !found.has(p.id)).map(score).map((x) => ({ ...x, n: x.hit.length && beside.has(x.p.id) ? x.n + 1 : x.n, near: beside.has(x.p.id) }))
            // One shared word of a longer name is chance ("Harbor seals"). A subject with a one-word name ("Lichens") has only that.
            .filter((x) => (x.hit.length >= 2 || names(x.p).some((m) => telling(m).length === 1 && x.hit.includes(telling(m)[0]))) && x.n >= (['skill', 'curiosity'].includes(k) ? 1.75 : 2)).sort((x, y) => y.n - x.n);
          for (const x of list.filter((x) => x === list[0])) add(x.p, 'ask', x.near ? 'it shares words with it, and you opened it while working on it' : 'it shares words with it', { capture: src, words: x.hit.slice(0, 5).join(', ') });
        }
      }
      // A task is worked on when what changed is about it, or what was read is, inside its own project.
      const inside = (p) => (p.in ?? []).map((id) => found.get(id)).find((l) => l?.kind === 'project');
      const changed = it.changes.map((c) => ({ c, words: new Set(telling(`${c.before ?? ''} ${c.after ?? ''} ${c.near ?? ''}`)) }));
      for (const p of map.places.filter((x) => x.kind === 'task' && !found.has(x.id))) {
        const mine = [...about.get(p.id)], project = inside(p); if (!mine.length) continue;
        const hit = changed.map((c) => ({ c: c.c, n: mine.filter((x) => c.words.has(x)) })).filter((x) => x.n.length).sort((x, y) => y.n.length - x.n.length)[0];
        const all = mine.filter(has);
        if (hit && hit.n.length >= Math.min(2, mine.length) && project?.state === 'sure') add(p, 'sure', 'you changed words about it', { capture: hit.c.sources[0], at: hit.c.at, words: hit.n.join(', ') });
        else if (hit && (project || hit.n.length >= 2)) add(p, 'ask', 'you changed words about it', { capture: hit.c.sources[0], at: hit.c.at, words: hit.n.join(', ') });
        else if (all.length && (project ? all.some((x) => w.title.has(x)) || all.length >= Math.min(2, mine.length) : all.length >= 2 && all.length >= mine.length * 0.6 && all.some((x) => w.title.has(x)))) add(p, 'ask', 'it shares words with it', { capture: src, words: all.join(', ') });
      }
    }
    // Upward from what is there: a task's project; a project's goal, space and domain.
    for (const l of [...found.values()].sort((a, b) => (a.state === 'sure' ? 0 : 1) - (b.state === 'sure' ? 0 : 1))) for (const q of up(byId.get(l.id))) {
      const had = found.get(q.id); if (had && (had.state === 'sure' || l.state === 'ask')) continue;
      if (q.kind === 'project' && [...found.values()].some((x) => x.kind === 'project' && x.id !== q.id && x.state === 'sure')) continue;
      found.set(q.id, { kind: q.kind, id: q.id, name: q.name, state: l.state, why: `through ${l.name}`, evidence: l.evidence });
    }
    return { ...it, links: order([...found.values()]) };
  });
  return { ...record, items, suggestions: suggest(items) };

  /** The projects this was opened in the middle of: work on one just before and just after, or up to ten minutes before. */
  function besides(it) {
    const out = new Set();
    for (const s of it.stretches) {
      const near = record.items.filter((o) => o !== it).flatMap((o) => o.stretches.map((x) => ({ o, x })));
      const before = near.filter(({ x }) => Date.parse(s.from) - Date.parse(x.to) >= -1000 && Date.parse(s.from) - Date.parse(x.to) < 10 * 60_000).sort((a, b) => b.x.to.localeCompare(a.x.to))[0];
      const after = near.filter(({ x }) => Date.parse(x.from) - Date.parse(s.to) >= -1000 && Date.parse(x.from) - Date.parse(s.to) < 10 * 60_000).sort((a, b) => a.x.from.localeCompare(b.x.from))[0];
      for (const n of [before, after]) for (const l of n ? first.get(n.o.id).values() : []) if (l.kind === 'project') out.add(l.id);
    }
    return out;
  }
}
const order = (ls) => ls.sort((a, b) => (a.state === b.state ? 0 : a.state === 'sure' ? -1 : 1) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
const decode = (u) => { try { return decodeURIComponent((u ?? '').replace(/^\w+:\/\/[^/]+/, '')).replace(/[-_/+.]/g, ' '); } catch { return ''; } };

/** A subject they keep reading about that nothing in their map covers: three pages or more, offered as a curiosity. */
function suggest(items) {
  const free = items.filter((i) => i.kind === 'page' && !i.links.length && i.minutes >= 0.5);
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
