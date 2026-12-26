/**
 * Connects a work record to the person's own map: domains, goals, spaces, projects, tasks, skills and curiosities.
 *
 * A tag that is wrong takes the person one tap to fix, and a missing one is never seen. So everything with a word to go
 * on gets a tag, and says whether it is `sure` or a `guess`. The rules, in order:
 *   1. their own yes or no wins, always;
 *   2. a place's whole name in a title, on a folder or at the top: sure;
 *   3. a folder or an address they tied to a place: sure, unless a title names another;
 *   4. nothing sure: the best guess there is, from a name further down, shared words, what it is kept beside, or what was
 *      open around it, all weighed together, and any other place with nearly as much reason;
 *   5. no place at all: the nearest domain, as a guess, where the words give a reason for one.
 * One thing can be about several places at once, and none of its tags stands above another.
 * It never makes a new place. A new curiosity is suggested, and added only by the person. Domains, goals and spaces follow
 * from the project. Every tag says why, and points at what it was read from.
 */
import { AREA_WORDS } from './areas.js';
import { aroundOf } from './around.js';
import { wordsOf } from './changes.js';
import { foldersOf, withinOf } from './within.js';

export const KINDS = ['domain', 'goal', 'space', 'project', 'task', 'skill', 'curiosity'];
const COMMON = new Set(('he she him her his hers old full number numbers size sizes a about after again all also am an and any are as at back be because been before best better between both but by can change check come day days did do does doing done down draft each edit email end every few file finish first fix for from get give go good great had has have help here home how i idea ideas if in into is it its job just keep know last learn let life like line list little live long look make many may me meet meeting more most much my need new next no not note notes now of off on one only open or other our out over own page part people place plan plans project put read ready review right run same save say see send set should show side small so some start stop take task tasks team than that the their them then there these they thing things this three through time to today too try two up update us use very want was way we week weeks well were what when where which who why will with work working write year years you your guide tips things nothing without since once properly turn four five six seven eight nine ten monday tuesday wednesday thursday friday morning evening hour hours minute minutes month months january february march april june july august september october november december else ever yet both such another around instead rather').split(' '));
const stem = (w) => w.replace(/['’]s$/, '').replace(/(?:ies)$/, 'y').replace(/(?<=[^s])s$/, '').replace(/(?<=.{4})(?:ing|ed)$/, '');
const telling = (s) => wordsOf(String(s ?? '')).filter((w) => /^\p{L}{3,}/u.test(w) && !COMMON.has(w)).map(stem).filter((w) => !COMMON.has(w));
const flat = (s) => ` ${wordsOf(String(s ?? '')).join(' ')} `;
const holds = (text, name) => { const n = flat(name); return n.trim().length > 2 && text.includes(n); };
/** A file's title may end in its kind ("Harbor Bakery.txt"), which is no part of its name. */
const nameOf = (it) => { const t = String(it.title ?? it.thread ?? ''); return it.address?.startsWith('file:') ? t.replace(/\.[a-z0-9]{1,8}$/i, '') : t; };
/** Other people's words: a tag may come from them, but not one of them is said again. */
const OTHERS = ['mail', 'message', 'conversation'];
const under = (address, home) => {
  const norm = (s) => { let t = s; try { t = decodeURIComponent(s); } catch { /* as it is */ } return t.toLowerCase().replace(/^(?:https?|file):\/\//, '').replace(/^www\./, '').replace(/\/$/, ''); };
  const a = norm(address), h = norm(home); return h !== '' && (a === h || a.startsWith(`${h}/`));
};

/** What a thing can be about. It can be about several at once, each as much as the others. */
const PLACE = ['project', 'goal', 'space'], INTEREST = ['skill', 'curiosity'];
/** Above this, a guess stands on words of its own. Below it, it is only the best there is. */
const FLOOR = { place: 2, interest: 1.75 };
/** How much each reason weighs, set on made-up people. A thing's own words, when there are enough of them, are not outvoted by what is around it. */
const OWN = 6, AROUND = 5, BESIDE = 1, FAINT = 0.1, LEAN = 0.25, ROUNDS = 5;
/** A crowded place counts less for each thing already in it, and neighbours that disagree count less than ones that agree. */
const CROWD = 0.4, AGREE = 0.6;
/**
 * A thing gets this many guesses at most. Another place its own words name needs this much of the best one's reason. One
 * they only touch on needs WEAK, from everything together. A thing nothing says plainly about gets its one best guess.
 */
const MOST = 3, NEARLY = 0.4, WEAK = 0.4;

/**
 * @param {ReturnType<import('./record.js').workRecord>} record
 * @param {{places: {id: string, kind: string, name: string, also?: string[], about?: string, in?: string[], homes?: string[]}[]}} map
 * @param {{hands?: Record<string, {yes?: string[], no?: string[]}>, choices?: Record<string, string[] | null>}} [options]
 *   hands: what the person put on or took off an item, by item id: as many as they like. Its other tags stay.
 *   choices: everything an item belongs to, by item id, in place of what would be found: place ids, or null for none.
 */
export function connect(record, map, { hands = {}, choices = {} } = {}) {
  const list = (x) => (Array.isArray(x) ? x : x ? [x] : []); // one place above may be written without a list
  const all = map.places.filter((p) => KINDS.includes(p.kind)).map((p) => ({ ...p, in: list(p.in), also: list(p.also), homes: list(p.homes) }));
  const byId = new Map(all.map((p) => [p.id, p]));
  const up = (p, out = []) => { for (const id of p.in ?? []) { const q = byId.get(id); if (q && q !== p && !out.includes(q)) { out.push(q); up(q, out); } } return out; };
  const names = (p) => [p.name, ...(p.also ?? [])];
  // A one-word name made of an everyday word ("Home") claims half the web, so it needs a second reason. A number makes one its own ("Nan's 80th").
  const strong = (n) => telling(n).length >= 2 || (telling(n).length === 1 && /\d/.test(n)) || (wordsOf(n).length === 1 && telling(n).length === 1 && n.length >= 5);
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
  const where = new Map(record.items.map((it) => [it.id, it.kind === 'private' ? [] : withinOf(it.address)]));
  const weighed = new Map(record.items.map((it) => [it.id, it.kind === 'private' || chosen(it) ? [] : weigh(it)]));
  const evidence = around();
  const faint = new Set(); // tagged only for want of anything better: still free to be a new subject
  const leads = new Map(record.items.map((it) => [it.id, []])); // what each is plainly about, to tell one stretch of work from another
  const items = record.items.map((it) => {
    if (it.kind === 'private') return { ...it, links: [], lead: [] };
    const found = first.get(it.id), src = it.sources[0] ?? null;
    const add = (p, state, by, why, evidence) => { if (!found.has(p.id) && !no(it, p.id)) found.set(p.id, link(p, state, by, why, evidence)); };
    if (!chosen(it)) {
      guess(it, found, add, src);
      tasks(it, found, add, src);
    }
    // Upward from what is there: a task's project; a project's goal, space and domain.
    for (const l of [...found.values()].sort((a, b) => (a.state === 'sure' ? 0 : 1) - (b.state === 'sure' ? 0 : 1))) for (const q of up(byId.get(l.id))) {
      const had = found.get(q.id); if (no(it, q.id) || (had && (had.state === 'sure' || l.state === 'guess'))) continue;
      if (q.kind === 'project' && l.state === 'guess' && [...found.values()].some((x) => x.kind === 'project' && x.id !== q.id && x.state === 'sure')) continue;
      found.set(q.id, link(q, l.state, 'through', `through ${l.name}`, l.evidence));
    }
    if (!chosen(it) && !found.size && it.kind !== 'app') { const d = nearest(it); if (d) { faint.add(it.id); add(d.p, 'guess', 'words', 'its words lean that way', { capture: src, words: d.hit.slice(0, 5).join(', ') }); } }
    const quiet = OTHERS.includes(it.kind), links = order([...found.values()]);
    const plain = [...first.get(it.id).values()].filter((l) => l.state === 'sure' && l.by !== 'through' && l.kind !== 'domain' && l.kind !== 'task').map((l) => l.id);
    return { ...it, lead: plain.length ? plain : leads.get(it.id), links: quiet ? links.map((l) => ({ ...l, evidence: l.evidence && { ...l.evidence, words: null } })) : links };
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
    // Named at the top, each of them is what this is about. Named only further down, the one named most may be.
    const known = [...found.values()].some((l) => l.kind === 'project'), left = down.filter(({ p }) => !found.has(p.id) && !no(it, p.id)).sort((a, b) => b.top - a.top || b.n - a.n), top = left.filter((x) => x.top);
    const place_ = it.kind === 'document' ? 'its name is in the document' : 'its name is on the page';
    if (!known) for (const x of top.length ? top.slice(0, MOST) : left.slice(0, 1)) put(x.p, x.top && left.length === 1 ? 'sure' : 'guess', x.top && left.length === 1 ? 'name' : 'mention', place_, { capture: src, words: x.m });
    return found;
  }

  /** Every place it shares a word with, the best first. */
  function weigh(it) {
    const w = words.get(it.id), has = (x) => w.title.has(x) || w.body.has(x);
    return all.filter((p) => (PLACE.includes(p.kind) || INTEREST.includes(p.kind))).map((p) => {
      // A word of its name counts double; so does one in the title. A word many places share, or many items hold, counts little.
      const own = new Set(names(p).flatMap(telling)); let n = 0; const hit = [];
      for (const x of about.get(p.id)) if (has(x)) {
        const by = share.get(`${p.kind}\0${x}`) === 1 ? 1 : 0.4;
        n += by * (own.has(x) ? 1.5 : 1) * (rare(x) ? 1 : 0.4) * (w.title.has(x) ? 2 : 1) * Math.min(2, 1 + (w.body.get(x) ?? 0) / 8); hit.push(x);
      }
      let taught = 0;
      for (const [x] of learned.get(p.id) ?? []) if (!about.get(p.id).has(x) && has(x) && only(p.id, x)) { taught += w.title.has(x) ? 1 : 0.35; if (hit.length < 6) hit.push(x); }
      n += Math.min(3, taught);
      // One shared word of a longer name is chance ("Harbor seals"). A subject with a one-word name ("Lichens") has only that.
      const firm = (hit.length >= 2 || names(p).some((m) => telling(m).length === 1 && hit.includes(telling(m)[0]))) && n >= (INTEREST.includes(p.kind) ? FLOOR.interest : FLOOR.place);
      return { p, n, hit, firm };
    }).filter((x) => x.hit.length).sort((a, b) => b.firm - a.firm || b.n - a.n);
  }

  function guess(it, found, add, src) {
    if (it.kind === 'app') return;
    // A yes from the person adds to a thing's tags. It doesn't take the others off, and after it no new ones are looked for.
    const told = (said(it).yes ?? []).some((id) => byId.has(id)), known = [...found.values()].filter((l) => l.by !== 'hand');
    const has = (kinds, state) => known.some((l) => kinds.includes(l.kind) && (!state || l.state === state));
    const settled = it.kind === 'page' && has(INTEREST, 'sure'); // a lesson they tied to a skill is about that
    const list = [...(evidence.get(it.id) ?? [])].map(([id, r]) => ({ p: byId.get(id), ...r, n: r.words + r.beside + r.around })).filter((x) => !known.some((l) => l.id === x.p.id) && (told || !no(it, x.p.id))).sort((x, y) => y.n - x.n);
    const say = (x, clearly) => {
      if (clearly) leads.get(it.id).push(x.p.id);
      const top = x.words >= x.beside && x.words >= x.around ? 'words' : x.beside >= x.around ? 'beside' : 'around';
      const why = { words: 'it shares words with it', beside: it.address?.startsWith('file:') ? 'other things in its folder are about it' : 'other pages of this site are about it', around: 'you opened it while working on it' }[top];
      add(x.p, 'guess', top, why, { capture: src, words: x.hit?.slice(0, 5).join(', ') || null });
    };
    const picked = known.filter((l) => PLACE.includes(l.kind) || INTEREST.includes(l.kind)).map((l) => byId.get(l.id));
    const apart = (p) => picked.every((q) => q !== p && !up(q).includes(p) && !up(p).includes(q));
    const [best] = list;
    if (!picked.length) {
      // Words for a part of life and nothing more: that part of life, and not a project in it.
      if (!best || (best.lean && best.words > best.beside + best.around)) { faint.add(it.id); return; }
      if (!best.firm) faint.add(it.id);
      say(best, true); picked.push(best.p);
    }
    const bar = known.length ? OWN / 2 : best?.n ?? 0;
    for (const x of list) {
      if (picked.length >= MOST) break;
      if (!apart(x.p) || (x.lean && x.words > x.beside + x.around)) continue;
      const own = x.firm && x.words >= x.beside + x.around;
      // What says plainly what it is about takes another place only where it shares a word with that one too.
      const clear = known.length || best.firm;
      if (own ? x.n >= bar * NEARLY : !settled && clear && x.words > 0 && !x.lean && x.n >= WEAK) { say(x, own); picked.push(x.p); }
    }
  }

  /**
   * Every reason at once: its own words, what it is kept with, and what was open around it. What a thing most likely is
   * lends to its neighbours, in a few rounds, so a sheet nobody could place helps to place the calculator beside it.
   */
  function around() {
    const kinds = [...PLACE, ...INTEREST], near = aroundOf(record.items.filter((it) => it.kind !== 'private'));
    const sum = (m) => { let n = 0; for (const x of m.values()) n += x; return n; }, whole = (m) => { const n = sum(m); return n > 1 ? new Map([...m].map(([k, x]) => [k, x / n])) : m; };
    // What is sure stays as it is: its most exact places, sharing one vote.
    const fixed = new Map(), own = new Map();
    for (const it of record.items) {
      const s = sures(it, kinds), exact = s.filter((l) => !s.some((o) => o !== l && up(byId.get(o.id)).some((q) => q.id === l.id)));
      if (exact.length) fixed.set(it.id, new Map(exact.map((l) => [l.id, 1 / exact.length])));
      own.set(it.id, alone(it));
    }
    const mates = new Map(); for (const it of record.items) for (const g of where.get(it.id)) mates.set(g, [...(mates.get(g) ?? []), it.id]);
    let now = new Map(record.items.map((it) => [it.id, fixed.get(it.id) ?? whole(new Map([...own.get(it.id)].filter(([k]) => !no(it, k)).map(([k, x]) => [k, x.v * (x.firm ? OWN : 1)])))])), parts = new Map();
    for (let r = 0; r < ROUNDS; r++) {
      // A big project is near everything. What says something is being nearer to it than usual.
      const mass = new Map(); for (const m of now.values()) for (const [id, x] of m) mass.set(id, (mass.get(id) ?? 0) + x);
      const kept = new Map([...mates].filter(([, ids]) => ids.length > 1).map(([g, ids]) => { const m = new Map(); for (const o of ids) for (const [id, x] of now.get(o)) m.set(id, (m.get(id) ?? 0) + x); return [g, m]; }));
      const next = new Map(); parts = new Map();
      for (const it of record.items) {
        if (it.kind === 'private') { next.set(it.id, new Map()); continue; }
        const m = new Map(), at = (id) => { let x = m.get(id); if (!x) m.set(id, x = { words: 0, beside: 0, around: 0, hit: [], firm: false }); return x; };
        for (const [id, x] of own.get(it.id)) Object.assign(at(id), { words: x.v * (x.firm ? OWN : 1), hit: x.hit, firm: x.firm, lean: x.lean });
        let part = BESIDE; for (const g of where.get(it.id)) { const n = mates.get(g).length - 1; if (!n) continue; for (const [id, x] of kept.get(g)) { const others = x - (now.get(it.id).get(id) ?? 0); if (others > 1e-9) at(id).beside += part * others / n; } part *= 0.3; }
        for (const [o, w] of near.get(it.id)) for (const [id, x] of now.get(o)) at(id).around += w * x * (1 + mass.get(id)) ** -CROWD;
        // Neighbours that agree say a lot, and a mixed lot of them says little.
        let n = 0, squares = 0; for (const x of m.values()) { n += x.around; squares += x.around ** 2; }
        for (const x of m.values()) x.around *= AROUND * (n ? squares / n ** 2 : 0) ** AGREE;
        parts.set(it.id, m);
        next.set(it.id, fixed.get(it.id) ?? whole(new Map([...m].filter(([k]) => !no(it, k)).map(([k, x]) => [k, x.words + x.beside + x.around]))));
      }
      now = next;
    }
    return parts;
  }

  /** How much its own words say for each place, 0 to 1. Everyday words for a part of life lean a little to what is in it. */
  function alone(it) {
    const w = words.get(it.id), m = new Map(); if (it.kind === 'private') return m;
    for (const x of weighed.get(it.id)) {
      const some = x.hit.length >= 2 || x.hit.some((h) => w.title.has(h) || w.body.get(h) >= 2 || names(x.p).flatMap(telling).includes(h));
      const v = x.firm ? 0.35 + Math.min(1, x.n / 8) * 0.65 : some ? FAINT * Math.min(1, x.n / 2) : 0; if (v) m.set(x.p.id, { v, hit: x.hit, firm: x.firm });
    }
    const d = nearest(it); if (!d) return m;
    const inside = all.filter((p) => (PLACE.includes(p.kind) || INTEREST.includes(p.kind)) && up(p).includes(d.p)), ends = inside.filter((p) => !inside.some((q) => up(q).includes(p)));
    for (const p of ends) { const x = m.get(p.id) ?? { v: 0, hit: d.hit, firm: false, lean: true }; m.set(p.id, { ...x, v: x.v + LEAN * Math.min(1, d.n / 4) / Math.sqrt(ends.length) }); }
    return m;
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
