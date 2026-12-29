/**
 * Plays a made-up person's days as Capture would have seen them: one look at the front window every five seconds,
 * kept only when the words changed. Everything in it is invented. The output is Capture's own fixture format.
 *
 * person.json: { name, zone, docs: { <id>: {lines: [...], view?: 14} }, days: [{ date, acts: [act] }] }
 * act: { at: "09:02", app, bundle, window, url?, doc?: <id>, text?: [...], ocr?: true, do?: [step] }
 *   or { at, idle: true } or { at, locked: true } or { at, say: "words", by: "me" | "them", seconds? }
 * step: {wait: seconds} | {scroll: lines} (down, or up when negative) | {top: true} | {edit: "start of a line", to: "whole new line"}
 *   | {add: "whole new line", after: "start of a line" | "end"} | {cut: "start of a line"}
 *   | {move: "start of a line", after: "start of a line"}
 * An act ends when the next one starts. A document keeps its edits from act to act and day to day.
 */
export function play(person) {
  const docs = Object.fromEntries(Object.entries(person.docs ?? {}).map(([id, d]) => [id, { view: 14, ...d, lines: [...d.lines] }]));
  const out = [], truth = [], problems = [];
  for (const day of person.days) {
    const base = Date.parse(`${day.date}T00:00:00${person.zone ?? '-06:00'}`);
    const clock = (hm) => { const [h, m, s = 0] = hm.split(':').map(Number); return base + ((h * 60 + m) * 60 + s) * 1000; };
    day.acts.forEach((a, n) => {
      let t = clock(a.at); const next = day.acts[n + 1] ? clock(day.acts[n + 1].at) : t + 5 * 60_000;
      if (next <= t) problems.push(`${day.date} ${a.at}: the next act does not start later`);
      const at = (ms = t) => new Date(ms).toISOString();
      if (a.say) { out.push({ at: at(), kind: 'audio', id: `${day.date}-${n}`, device: a.by === 'me' ? 'input' : 'output', seconds: a.seconds ?? 8, transcript: a.say }); return; }
      const win = { app: a.app, bundle: a.bundle, window: a.window };
      if (a.idle || a.locked) { out.push({ at: at(), kind: 'activity', app: a.app ?? 'loginwindow', bundle: a.bundle ?? 'com.apple.loginwindow', window: a.window ?? '', state: a.idle ? 'idle' : 'locked' }); return; }
      out.push({ at: at(), kind: 'activity', ...win, state: 'active' });
      const d = a.doc ? docs[a.doc] : { view: 14, lines: a.text ?? [] };
      if (!d) { problems.push(`${day.date} ${a.at}: no document ${a.doc}`); return; }
      let top = 0, last = null, lastAt = 0;
      const look = () => {
        t += 5000;
        const text = d.lines.slice(top, top + d.view).join('\n');
        if (t < next && text && (text !== last || t - lastAt >= 600_000)) { out.push({ at: at(), kind: 'screen', ...win, ...(a.url && { url: a.url }), extraction: a.ocr ? 'ocr' : 'accessibility', text }); last = text; lastAt = t; }
        if (t >= next && text !== last) problems.push(`${day.date} ${a.at}: steps run past the next act`);
      };
      const rest = (s) => { const end = Math.min(t + s * 1000, next - 1); while (lastAt + 600_000 < end) { t = lastAt + 595_000; look(); } t = Math.max(t, end); };
      const find = (start) => { const i = d.lines.findIndex((l) => l.startsWith(start)); if (i < 0) problems.push(`${day.date} ${a.at}: no line starts "${start}"`); return i; };
      const show = (i) => { if (i < top || i >= top + d.view) { top = Math.max(0, Math.min(d.lines.length - d.view, i - 5)); look(); } };
      const type = (i, text) => { // what is typed is seen half way, and when it's done
        const w = text.split(' '); if (w.length > 6) { d.lines[i] = w.slice(0, w.length >> 1).join(' '); look(); } d.lines[i] = text; look(); };
      look();
      for (const s of a.do ?? []) {
        if (s.wait) rest(s.wait);
        else if (s.scroll) { top = Math.max(0, Math.min(Math.max(0, d.lines.length - d.view), top + s.scroll)); look(); }
        else if (s.top) { top = 0; look(); }
        else if (s.edit) { const i = find(s.edit); if (i < 0) continue; show(i); const before = d.lines[i]; const from = at(); d.lines[i] = s.to; look(); truth.push({ doc: a.doc, at: from, what: 'changed', before, after: s.to }); }
        else if (s.add) { const i = s.after === 'end' ? d.lines.length - 1 : find(s.after); if (i < 0) continue; show(i); if (i + 1 >= top + d.view) top += 1; const from = at(); d.lines.splice(i + 1, 0, ''); type(i + 1, s.add); truth.push({ doc: a.doc, at: from, what: 'added', before: null, after: s.add }); }
        else if (s.cut) { const i = find(s.cut); if (i < 0) continue; show(i); const before = d.lines[i]; const from = at(); d.lines.splice(i, 1); look(); truth.push({ doc: a.doc, at: from, what: 'removed', before, after: null }); }
        else if (s.move) { const i = find(s.move); if (i < 0) continue; show(i); const [line] = d.lines.splice(i, 1); const j = find(s.after); d.lines.splice(j + 1, 0, line); show(j); look(); truth.push({ doc: a.doc, at: at(), what: 'moved', before: line, after: line }); }
        else problems.push(`${day.date} ${a.at}: unknown step ${JSON.stringify(s)}`);
      }
      rest(Math.max(0, (next - t) / 1000));
    });
  }
  out.sort((x, y) => x.at.localeCompare(y.at));
  return { observations: out, truth, problems };
}
