/**
 * What was open around a thing. Work comes in stretches, so a calculator opened between two looks at one project's sheets
 * was most likely opened for that project. This gives, for each item, the others that were in front near it in time, and
 * how much each of them counts.
 */
const NEAR_MS = 20 * 60_000, FADE_MS = 3 * 60_000, GLANCE_MS = 30_000, MOST = 40, KEPT = 30;

/** @param {{id: string, looks: {from: string, to: string}[]}[]} items @returns {Map<string, Map<string, number>>} each item's neighbours, their shares adding up to 1 */
export function aroundOf(items) {
  const looks = items.flatMap((it) => (it.looks ?? []).map((l) => ({ id: it.id, from: Date.parse(l.from), to: Date.parse(l.to) }))).sort((a, b) => a.from - b.from);
  const out = new Map(items.map((it) => [it.id, new Map()]));
  const long = (l) => Math.min(1, (l.to - l.from) / GLANCE_MS); // a glance says less, of what is around it and to it
  looks.forEach((a, i) => {
    const m = out.get(a.id), see = (b, gap) => { if (b.id !== a.id) m.set(b.id, (m.get(b.id) ?? 0) + Math.exp(-Math.max(0, gap) / FADE_MS) * long(b) * long(a)); };
    for (let j = i - 1; j >= 0 && i - j <= MOST && a.from - looks[j].to <= NEAR_MS; j--) see(looks[j], a.from - looks[j].to);
    for (let j = i + 1; j < looks.length && j - i <= MOST && looks[j].from - a.to <= NEAR_MS; j++) see(looks[j], looks[j].from - a.to);
  });
  return new Map([...out].map(([id, m]) => {
    const top = [...m].filter(([, x]) => x > 0).sort((a, b) => b[1] - a[1]).slice(0, KEPT), all = top.reduce((n, [, x]) => n + x, 0);
    return [id, new Map(top.map(([k, x]) => [k, x / all]))];
  }));
}
