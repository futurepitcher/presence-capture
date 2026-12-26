/**
 * Turns Capture's rows into a record of the work: which documents changed and how, which pages were read and for how
 * long, and time by app. Pure and in memory. Give it only rows a grant returned, so an app hidden in Capture, a
 * forgotten stretch or an excluded window was never here to leave out.
 */
import { createHash } from 'node:crypto';
import { DocumentTrail, linesOf } from './changes.js';

/** Capture writes an unchanged screen again every 10 minutes. A longer silence means it was paused or asleep. */
const SILENCE_MS = 11 * 60_000;
/** Away from a page for this long, and coming back is another visit. */
const NEW_VISIT_MS = 5 * 60_000;
/** Mail, messages and password apps: time only. What is on them is mostly other people's words, or secrets. */
export const QUIET_APPS = ['com.apple.mail', 'com.microsoft.outlook', 'com.readdle.smartemail-mac', 'com.superhuman.electron', 'com.apple.mobilesms',
  'net.whatsapp.whatsapp', 'org.whispersystems.signal-desktop', 'ru.keepcoder.telegram', 'com.hnc.discord', 'com.facebook.archon', 'com.apple.facetime',
  'com.1password.1password', 'com.bitwarden.desktop', 'com.apple.passwords', 'com.apple.keychainaccess'];
export const QUIET_SITES = ['mail.google.com', 'outlook.live.com', 'outlook.office.com', 'web.whatsapp.com', 'messages.google.com', 'web.telegram.org', 'discord.com', 'www.messenger.com', 'my.1password.com', 'vault.bitwarden.com'];
const BROWSERS = /^(?:com\.apple\.safari|com\.google\.chrome|company\.thebrowser\.|org\.mozilla\.|com\.microsoft\.edgemac|com\.brave\.browser|com\.operasoftware|com\.vivaldi|com\.kagi)/i;
/** Pages that are documents: what changes on them was most likely changed here. */
const EDITORS = /^https?:\/\/(?:docs\.google\.com\/(?:document|spreadsheets|presentation)|(?:www\.)?notion\.so|(?:www\.)?figma\.com\/(?:design|file|board|slides)|[^/]*\.sharepoint\.com|(?:www\.)?canva\.com\/design|coda\.io\/d|[^/]*\.atlassian\.net\/wiki|linear\.app|miro\.com\/app|paper\.dropbox\.com)/i;

/** Capture keeps no query, so on these every video, search or thread has one address. The title tells them apart. */
const ONE_ADDRESS = /^https?:\/\/[^/]+\/(?:.*\/)?(?:watch|search|results|item|view|viewer|thread|[^/]+\.(?:php|aspx?|jsp|cgi))\/?$/i;

/** Talk with other people: time and with whom, but a new message is not an edit. */
const TALK_APPS = /^(?:com\.tinyspeck\.slackmacgap|com\.microsoft\.teams2?|us\.zoom\.xos|com\.cisco\.webex.*|com\.google\.meet)$/i;
const TALK_SITES = /^(?:app\.slack\.com|teams\.(?:microsoft|live)\.com|meet\.google\.com|[^/]*\.zoom\.us)$/i;
/** Apps that show things and hold no document of their own. */
const PLAIN_APPS = /^com\.apple\.(?:ical|finder|systempreferences|systemsettings|weather|maps|music|tv|podcasts|photos|appstore|activitymonitor|calculator|clock|home|findmy|dock)$/i;

const parse = (row) => {
  const e = row.presence_capture_untrusted ?? row; const p = e.provenance ?? e;
  return { id: p.capture_id, seq: p.sequence, at: p.captured_at, app: p.source_app, url: p.source_url, type: p.capture_type, extraction: p.extraction, content: e.content };
};
const siteOf = (url) => /^https?:\/\/([^/?#:]+)/i.exec(url ?? '')?.[1]?.toLowerCase() ?? null;
const cleanTitle = (t, app) => {
  // Anyone can write a page's title, so it's cut short, and single spaces keep the patterns below quick.
  let s = String(t ?? '').slice(0, 1000).replace(/\s+/g, ' ').trim().replace(/^\(\d+\) ?/, '').replace(/^[•●*] ?/, '').replace(/ ?[-–—] ?(?:Edited|Saved|Locked)$/i, '').trim();
  for (const x of [app, 'Google Docs', 'Google Sheets', 'Google Slides', 'Notion', 'Safari', 'Google Chrome', 'Figma'].filter(Boolean)) if (s.toLowerCase().endsWith(x.toLowerCase())) s = s.slice(0, -x.length).replace(/ ?[-–—|·] ?$/, '');
  return s.trim() || null;
};
const minutes = (ms) => Math.round(ms / 6000) / 10;

/**
 * @param {object[]} rows  Capture's envelopes, as `timeline` returns them
 * @param {{from?: string, to?: string, quietApps?: string[], quietSites?: string[]}} [options]
 */
export function workRecord(rows, { from, to, quietApps = QUIET_APPS, quietSites = QUIET_SITES } = {}) {
  const caps = rows.map(parse).filter((c) => c.at).sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  const quietApp = new Set(quietApps.map((a) => a.toLowerCase())), quietSite = new Set(quietSites.map((s) => s.toLowerCase()));
  const items = new Map();
  let focus = null;    // what is in front: {app, name, window, url, state}
  let last = null;     // the time of the row before

  const itemFor = (f, at) => {
    const site = siteOf(f.url);
    const quiet = quietApp.has((f.app ?? '').toLowerCase()) || (site && quietSite.has(site));
    const title = quiet ? null : cleanTitle(f.window, f.name);
    const browser = BROWSERS.test(f.app ?? '');
    // The address names a page or a file best. With none, the app and the window's title do.
    const talk = TALK_APPS.test(f.app ?? '') || TALK_SITES.test(site ?? ''), plain = PLAIN_APPS.test(f.app ?? '');
    const key = f.part ? f.part : quiet ? `quiet\0${site ?? f.app}` : f.url ? `url\0${f.url.replace(/\/$/, '')}${title && ONE_ADDRESS.test(f.url) ? `\0${title}` : ''}` : `win\0${f.app}\0${title}`;
    let it = items.get(key);
    if (!it) {
      const kind = quiet ? 'private' : talk ? 'conversation' : plain ? 'app' : f.part ? 'document' : browser ? (f.url && EDITORS.test(f.url) ? 'document' : 'page') : title ? 'document' : 'app';
      items.set(key, it = { key, kind, title, app: f.name ?? f.app, address: quiet ? null : f.url ?? null, ms: 0, stretches: [], sources: [], trail: quiet ? null : new DocumentTrail(), texts: [] });
    }
    if (title && !f.part) it.title = title;
    if (f.name) it.app = f.name;
    const s = it.stretches.at(-1);
    if (!s || Date.parse(at) - Date.parse(s.to) >= NEW_VISIT_MS) it.stretches.push({ from: at, to: at, ms: 0 });
    return it;
  };
  /** A window titled only with its app's name ("Notes") holds many documents: they are told apart by their words. */
  const nameless = (f) => !f.url && !BROWSERS.test(f.app ?? '') && !PLAIN_APPS.test(f.app ?? '') && !TALK_APPS.test(f.app ?? '') && !quietApp.has((f.app ?? '').toLowerCase()) && !cleanTitle(f.window, f.name);
  const partOf = (f, lines) => {
    const mine = [...items.values()].filter((i) => i.key.startsWith(`part\0${f.app}\0`));
    const own = lines.filter((l) => l.length > 3); let best = null, most = 0;
    for (const i of mine) { const n = own.filter((l) => i.trail.seen.has(l)).length; if (n > most) { best = i; most = n; } }
    if (best && most >= Math.min(2, own.length)) return best.key;
    // Scrolled far in the document already in front: nothing shared, but no new first line under the same window either.
    return `part\0${f.app}\0${mine.length}\0${lines[0] ?? ''}`;
  };
  const spend = (until) => {
    if (focus?.waiting) return;
    if (!focus || focus.state !== 'active' || focus.excluded || last == null) return;
    const ms = Date.parse(until) - Date.parse(last);
    if (ms <= 0 || ms > SILENCE_MS) return;
    const it = itemFor(focus, last), s = it.stretches.at(-1);
    it.ms += ms; s.ms += ms; s.to = until;
  };

  for (const c of caps) {
    if (c.type === 'activity') {
      let a; try { a = JSON.parse(c.content); } catch { continue; }
      spend(c.at);
      const sameWindow = focus && focus.app === c.app && focus.window === a.window;
      focus = { app: c.app, name: a.app, window: a.window, url: sameWindow ? focus.url : null, state: a.state, excluded: a.excluded, fresh: !sameWindow, part: sameWindow ? focus.part : undefined };
      focus.waiting = nameless(focus) && !focus.part && a.state === 'active' && !a.excluded;
      last = c.at;
      if (!a.excluded && a.state === 'active' && a.app && !focus.waiting) { const it = BROWSERS.test(c.app ?? '') && !focus.url ? null : itemFor(focus, c.at); it?.sources.push(c.id); }
    } else if (c.type === 'screen_text') {
      // A screen of another app than the one in front (its row came late, or activity is hidden from this agent).
      if (!focus || focus.app !== c.app) { spend(c.at); focus = { app: c.app, name: null, window: null, url: c.url, state: 'active' }; last = c.at; }
      else if ((c.url ?? null) !== focus.url && c.url) { if (focus.url) spend(c.at); else if (!focus.fresh) spend(c.at); if (focus.url) last = c.at; focus.url = c.url; }
      focus.fresh = false;
      if (nameless(focus)) { const part = partOf(focus, linesOf(c.content)); if (focus.part && focus.part !== part) { spend(c.at); last = c.at; } focus.part = part; focus.waiting = false; }
      spend(c.at);
      const it = itemFor(focus, c.at);
      last = c.at;
      it.sources.push(c.id);
      if (!it.trail) continue;
      const lines = linesOf(c.content);
      // A second window of the same app shares no line with this one and came at the same moment: not this document.
      if (it.lastAt && Math.abs(Date.parse(c.at) - Date.parse(it.lastAt)) < 2000 && !lines.some((l) => it.trail.seen.has(l))) continue;
      it.lastAt = c.at;
      if (focus.part && !it.title) it.title = lines[0]?.slice(0, 80) ?? null;
      it.trail.look({ at: c.at, text: c.content, id: c.id, ocr: c.extraction === 'ocr' });
      it.texts.push({ at: c.at, id: c.id, lines });
    }
  }

  const out = [];
  for (const it of items.values()) {
    if (it.ms === 0 && !it.texts.length) continue;
    const changes = it.kind === 'document' ? it.trail.settled() : [];
    const seen = [...(it.trail?.seen ?? [])];
    out.push({
      id: `w_${createHash('sha256').update(it.key).digest('hex').slice(0, 12)}`,
      kind: it.kind, title: it.title, app: it.app, address: it.address,
      from: it.stretches[0].from, to: it.stretches.at(-1).to, minutes: minutes(it.ms),
      stretches: it.stretches.map((s) => ({ from: s.from, to: s.to, minutes: minutes(s.ms) })),
      changes: changes.map(({ at, until, what, before, after, near, sure, sources }) => ({ at, until, what, before, after, near, sure: sure ? 'sure' : 'maybe', sources })),
      reading: it.kind === 'page' ? { visits: it.stretches.length, lines_seen: seen.length, words_seen: seen.reduce((n, l) => n + l.split(' ').length, 0) } : null,
      links: [], sources: [...new Set(it.sources)],
      words: seen,   // for matching only: `publish` leaves it out
    });
  }
  out.sort((a, b) => a.from.localeCompare(b.from));
  return { format: 'presence.work', version: 1, from: from ?? caps[0]?.at ?? null, to: to ?? caps.at(-1)?.at ?? null, items: out, suggestions: [] };
}

/** The record as it is handed over on this computer: everything but the words kept for matching. */
export const publish = (record) => ({ ...record, items: record.items.map(({ words, ...i }) => i) });

/**
 * The only shape that may leave the computer: names from the person's own map, app names, times and counts. No title,
 * no address, no word that was on screen. What matched nothing in their map goes as an app and its minutes.
 */
export function summary(record) {
  return { format: 'presence.work.summary', version: 1, from: record.from, to: record.to,
    items: record.items.filter((i) => i.minutes >= 1).map((i) => ({ kind: i.kind, app: i.app, from: i.from, minutes: i.minutes,
      changes: i.changes.length, links: i.links.map(({ kind, id, name, state }) => ({ kind, id, name, state })) })) };
}
