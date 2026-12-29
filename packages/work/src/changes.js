/**
 * What changed in a document, worked out from the words that were on screen. Pure and in memory: nothing here is
 * stored, so forgetting a capture changes what is worked out next (Capture's ADR 0008).
 *
 * The hard part is telling an edit from a scroll. Both put new words on screen. So a change counts only when it sits
 * between two lines that were already next to each other, or at the end of a view that has not moved. Words that come
 * into view at an edge that moved are reading, never an edit.
 */

/** A change on the same line within this long is one change: its first words and its last. */
export const SAME_CHANGE_MS = 30 * 60_000;
/** How alike two lines must be to be one line, edited, and not one line out and another in. */
const ALIKE = 0.45;
/** A line that came into view and grew within this long was being typed as the page moved up, not read. */
const TYPING_MS = 15_000;
/** A line that has shown this many different values with the same shape is a clock or a counter. */
const VOLATILE = 4;
/** A screen shows a few hundred lines at most. Past these, text is not a screen anyone read, and lining it up is slow. */
const VIEW_LINES = 500;
const KNOWN_LINES = 10_000;

const tidy = (s) => s.replace(/\s+/g, ' ').trim();
export const linesOf = (text) => String(text ?? '').split(/\r?\n/).map(tidy).filter(Boolean);
export const wordsOf = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+(?:[.,:'’][\p{L}\p{N}]+)*/gu) ?? [];
/** Letters that OCR swaps from one look at a screen to the next. A difference in nothing else is not a change. */
const looks = (s) => s.toLowerCase().replace(/[oO0]/g, '0').replace(/[il1|!]/gi, '1').replace(/[^\p{L}\p{N}]/gu, '');
const shape = (s) => s.toLowerCase().replace(/\d+/g, '#');
const CLOCK = /\b(?:last (?:edit|saved|opened|updated)|saving|saved (?:just|a|\d)|edited (?:just|a|\d)|seconds? ago|minutes? ago|just now|unsaved|syncing|synced|\d+ words?$|\d{1,2}:\d{2}:\d{2})/i;

/** How alike two lines are, 0 to 1: the words they share, or one being the start of the other (still being typed). */
export function alike(a, b) {
  if (a === b) return 1;
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  if (short.length >= 3 && long.startsWith(short)) return 0.9;
  const p = wordsOf(a), q = wordsOf(b);
  if (!p.length || !q.length) return 0;
  const left = new Map();
  for (const w of p) left.set(w, (left.get(w) ?? 0) + 1);
  let n = 0;
  for (const w of q) if (left.get(w) > 0) { n += 1; left.set(w, left.get(w) - 1); }
  return (2 * n) / (p.length + q.length);
}

/** Longest run of lines the two share, in order, as [i, j] pairs. */
function anchors(a, b, same) {
  const n = a.length, m = b.length;
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = same(a[i], b[j]) ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (same(a[i], b[j])) out.push([i++, j++]);
    else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++;
  }
  return out;
}

/** Follows one document from view to view. */
export class DocumentTrail {
  constructor() {
    /** The document as far as it has been seen: {text, change} lines, and `gap: true` where a part was never on screen. */
    this.known = [];
    this.view = null;          // the last view's lines
    this.changes = [];
    this.seen = new Set();     // every distinct line that was on screen
    this.shapes = new Map();
  }

  #volatile(line) {
    if (CLOCK.test(line)) return true;
    return (this.shapes.get(shape(line))?.size ?? 0) >= VOLATILE;
  }

  /** @param {{at: string, text: string, id: string, ocr?: boolean}} view  one capture of this document */
  look({ at, text, id, ocr = false }) {
    if (this.known.length > KNOWN_LINES) this.known.splice(0, this.known.length - KNOWN_LINES);
    const all = linesOf(text).slice(0, VIEW_LINES);
    for (const l of all) {
      if (!/\d/.test(l)) continue;
      const s = shape(l);
      if (!this.shapes.has(s)) this.shapes.set(s, new Set());
      if (this.shapes.get(s).size < VOLATILE) this.shapes.get(s).add(l);
    }
    const now = all.filter((l) => !this.#volatile(l));
    for (const l of now) this.seen.add(l);
    if (!now.length) return;
    const before = this.view;
    this.view = now;
    if (!before) { this.known = now.map((t) => ({ text: t })); return; }

    const same = ocr ? (k, v) => !k.gap && looks(k.text) === looks(v) : (k, v) => !k.gap && k.text === v;
    const pairs = anchors(this.known, now, same);
    const stamp = { at, id };
    if (!pairs.length) {
      // Nothing in common. One short view that turned into another is an edit; anything else is another part of it.
      if (this.known.length === 1 && now.length <= 2 && alike(this.known[0].text, now[0]) >= ALIKE) this.#edit(0, 1, now, stamp, true);
      else this.known.push({ gap: true }, ...now.map((t) => ({ text: t })));
      return;
    }
    const still = before[0] === now[0] || alike(before[0], now[0]) >= 0.9; // the top of the view hasn't moved
    // From the bottom up, so the places above stay where they are.
    const [lastK, lastV] = pairs.at(-1);
    this.#tail(lastK, now.slice(lastV + 1), now, before, still, stamp);
    for (let p = pairs.length - 1; p > 0; p--) {
      const [k0, v0] = pairs[p - 1], [k1, v1] = pairs[p];
      const old = this.known.slice(k0 + 1, k1), fresh = now.slice(v0 + 1, v1);
      if (!old.length && !fresh.length) continue;
      if (old.some((l) => l.gap)) {
        // A part never on screen lies between: these words fill it in. Only what was known and is now gone is news.
        this.known.splice(k0 + 1, k1 - k0 - 1, ...fresh.map((t) => old.find((l) => l.text === t) ?? { text: t }));
        continue;
      }
      this.#edit(k0 + 1, k1, fresh, stamp, true);
    }
    const [firstK, firstV] = pairs[0];
    this.#head(firstK, now.slice(0, firstV), before, still, stamp);
  }

  /** The words above the first line both share. */
  #head(k, fresh, before, still, stamp) {
    if (!fresh.length) return;
    let from = k;
    while (from > 0 && !this.known[from - 1].gap && k - from < fresh.length) from -= 1;
    const old = this.known.slice(from, k);
    if (old.length && old.length === fresh.length && before.includes(old[0].text)) { this.#edit(from, k, fresh, stamp, true); return; }
    if (!old.length) {
      if (still) this.#edit(k, k, fresh, stamp, true);
      else this.known.splice(k, 0, ...fresh.map((t) => ({ text: t })));   // scrolled up
    } else if (old.every((l) => before.includes(l.text))) this.#edit(from, k, fresh, stamp, still);
  }

  /** The words below the last line both share. */
  #tail(k, fresh, now, before, still, stamp) {
    let to = k + 1;
    while (to < this.known.length && !this.known[to].gap && before.includes(this.known[to].text)) to += 1;
    const old = this.known.slice(k + 1, to);
    if (!fresh.length) {
      // Words gone from the bottom: cut only if the view stayed where it was and got shorter. If it is as long as
      // before, a line put in above pushed them out of sight.
      if (old.length && still && to === this.known.length && now.length < before.length) this.#edit(k + 1, to, [], stamp, false);
      return;
    }
    if (old.length && still && now.length >= before.length && !fresh.some((f) => old.some((l) => alike(l.text, f) >= ALIKE))) {
      // The view is as full as before and nothing here is like what was here: put in, pushing the old lines out of sight.
      this.#edit(k + 1, k + 1, fresh, stamp, true); return;
    }
    if (old.length) { this.#edit(k + 1, to, fresh, stamp, still); return; }
    if (this.known[k + 1]?.gap) { this.known.splice(k + 1, 0, ...fresh.map((t) => ({ text: t }))); return; }
    if (this.known[k + 1]) return;                                       // a part seen before, further down
    if (still) {
      // Lines taken out above pull as many up from below: those came into view, the rest was typed at the end.
      const last = before.lastIndexOf(this.known[k].text);
      const pulled = last < 0 ? 0 : Math.max(0, last + 1 - (now.length - fresh.length));
      this.known.splice(k + 1, 0, ...fresh.slice(0, pulled).map((t) => ({ text: t })));
      if (fresh.length > pulled) this.#edit(k + 1 + pulled, k + 1 + pulled, fresh.slice(pulled), stamp, true);
    } else this.known.push(...fresh.map((t, i) => ({ text: t, ...(i === fresh.length - 1 && { came: stamp.at }) }))); // scrolled down
  }

  /** Lines [from, to) of what is known are now `fresh`. */
  #edit(from, to, fresh, { at, id }, sure) {
    const old = this.known.slice(from, to);
    const next = [];
    // Pair each new line with the old line it came from; what is left over was added or taken out.
    const free = new Set(old.keys());
    let floor = -1;
    for (const text of fresh) {
      let best = -1, score = ALIKE;
      for (const i of free) if (i > floor) { const s = alike(old[i].text, text); if (s > score) { best = i; score = s; } }
      if (best < 0) { next.push({ line: { text }, text }); continue; }
      free.delete(best); floor = best;
      next.push({ line: old[best], text, was: best });
    }
    // One line for one line in the same place is that line, rewritten, however little the two share.
    const lone = next.filter((n) => n.was === undefined);
    if (free.size === 1 && lone.length === 1 && old.length === fresh.length) {
      const [i] = free;
      if (next.indexOf(lone[0]) === i) { free.delete(i); lone[0].was = i; lone[0].line = old[i]; }
    }
    const near = this.#near(from);
    for (const i of free) this.#note({ line: old[i], before: old[i].text, after: null, at, id, sure, near });
    for (const n of next) {
      if (n.line.came && n.text !== n.line.text) {
        const typed = Date.parse(at) - Date.parse(n.line.came) <= TYPING_MS && n.text.startsWith(n.line.text);
        if (typed) { this.#note({ line: n.line, before: null, after: n.text, at: n.line.came, id, sure, near }); n.line.change.until = at; n.line.text = n.text; n.line.came = null; continue; }
        n.line.came = null;
      }
      if (n.was === undefined) this.#note({ line: n.line, before: null, after: n.text, at, id, sure, near });
      else if (n.line.text !== n.text && looks(n.line.text) !== looks(n.text)) this.#note({ line: n.line, before: n.line.text, after: n.text, at, id, sure, near });
      else if (n.line.text !== n.text && /\d/.test(n.text) && n.text.replace(/\D/g, '') !== n.line.text.replace(/\D/g, '')) this.#note({ line: n.line, before: n.line.text, after: n.text, at, id, sure, near });
      n.line.text = n.text;
    }
    this.known.splice(from, to - from, ...next.map((n) => n.line));
  }

  /** The closest line above that reads as a heading or a label, to say where a change is. */
  #near(i) {
    for (let j = i - 1; j >= 0 && i - j < 40 && !this.known[j].gap; j--) {
      const t = this.known[j].text;
      if (/^(?:#+ |\d+[.)] \p{Lu})/u.test(t) || (t.length <= 48 && !/[.,;:!?]$/.test(t) && !/^[-•*]/.test(t) && wordsOf(t).length <= 7 && /^\p{Lu}/u.test(t) && !/\d/.test(t))) return t.replace(/^#+ /, '');
    }
    return null;
  }

  #note({ line, before, after, at, id, sure, near }) {
    const c = line.change;
    if (c && Date.parse(at) - Date.parse(c.until) <= SAME_CHANGE_MS) {
      c.after = after; c.until = at; c.sources.push(id); c.sure &&= sure;
      return;
    }
    line.change = { at, until: at, before, after, near, sure, sources: [id] };
    this.changes.push(line.change);
  }

  /** The changes that lasted, oldest first. One that was undone is left out; words cut here and put there are a move. */
  settled() {
    const out = this.changes.filter((c) => c.before !== c.after && (c.before || c.after))
      .map((c) => ({ ...c, what: c.before == null ? 'added' : c.after == null ? 'removed' : 'changed' }));
    for (const r of out.filter((c) => c.what === 'removed')) {
      const a = out.find((c) => c.what === 'added' && c.after === r.before && Math.abs(Date.parse(c.at) - Date.parse(r.at)) <= SAME_CHANGE_MS);
      if (a) { a.what = 'moved'; a.before = r.before; a.sources = [...new Set([...r.sources, ...a.sources])]; r.what = null; }
    }
    return out.filter((c) => c.what).sort((p, q) => p.at.localeCompare(q.at));
  }
}
