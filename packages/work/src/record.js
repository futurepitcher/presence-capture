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
/** Password apps and calls: time only. */
export const QUIET_APPS = ['com.apple.facetime', 'com.1password.1password', 'com.bitwarden.desktop', 'com.apple.passwords', 'com.apple.keychainaccess'];
export const QUIET_SITES = ['my.1password.com', 'vault.bitwarden.com'];
/** Mail and messages: read to find what they are about, then only that, the app and the time are handed over. */
export const MESSAGE_APPS = ['com.apple.mail', 'com.microsoft.outlook', 'com.readdle.smartemail-mac', 'com.superhuman.electron', 'com.apple.mobilesms', 'net.whatsapp.whatsapp',
  'org.whispersystems.signal-desktop', 'ru.keepcoder.telegram', 'com.hnc.discord', 'com.facebook.archon'];
export const MESSAGE_SITES = ['mail.google.com', 'outlook.live.com', 'outlook.office.com', 'web.whatsapp.com', 'messages.google.com', 'web.telegram.org', 'discord.com', 'www.messenger.com'];
const BROWSERS = /^(?:com\.apple\.safari|com\.google\.chrome|company\.thebrowser\.|org\.mozilla\.|com\.microsoft\.edgemac|com\.brave\.browser|com\.operasoftware|com\.vivaldi|com\.kagi)/i;
/** Pages that are documents: what changes on them was most likely changed here. */
const EDITORS = /^https?:\/\/(?:docs\.google\.com\/(?:document|spreadsheets|presentation)|(?:www\.)?notion\.so|(?:www\.)?figma\.com\/(?:design|file|board|slides)|[^/]*\.sharepoint\.com|(?:www\.)?canva\.com\/design|coda\.io\/d|[^/]*\.atlassian\.net\/wiki|linear\.app|miro\.com\/app|paper\.dropbox\.com)/i;

/** Capture keeps no query, so on these every video, search or thread has one address. The title tells them apart. */
const ONE_ADDRESS = /^https?:\/\/[^/]+\/(?:.*\/)?(?:watch|search|results|item|view|viewer|thread|[^/]+\.(?:php|aspx?|jsp|cgi))\/?$/i;

const MAIL = /^(?:com\.apple\.mail|com\.microsoft\.outlook|com\.readdle\.smartemail-mac|com\.superhuman\.electron|mail\.google\.com|outlook\.(?:live|office)\.com)$/i;
/** A window named after a mailbox shows the list, and a message only if part of the screen changes beside it. */
const MAILBOX = /^(?:all )?(?:inbox|inboxes|sent|drafts?|archive|junk|spam|trash|bin|starred|important|all mail|outbox|flagged|vip)\b/i;
/** A code or a link that lets someone in. What holds one gives the app and the minutes, and nothing else. */
const LETS_IN = /\b(?:verification|security|sign[- ]?in|log[- ]?in|login|one[- ]?time|access|confirmation|authentication|2fa|two[- ]factor)[ -](?:code|link|pass(?:code|word)|pin)\b|\b(?:code|passcode) is:? ?[a-z0-9]|\breset your password\b|\b\d{4,8} is your\b/i;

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
 * @param {{from?: string, to?: string, quietApps?: string[], quietSites?: string[], messageApps?: string[], messageSites?: string[], messages?: boolean}} [options]
 *   messages: false leaves mail and messages as the app and the minutes
 */
export function workRecord(rows, { from, to, quietApps = QUIET_APPS, quietSites = QUIET_SITES, messageApps = MESSAGE_APPS, messageSites = MESSAGE_SITES, messages = true } = {}) {
  const caps = rows.map(parse).filter((c) => c.at).sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  const quietApp = new Set(quietApps.map((a) => a.toLowerCase())), quietSite = new Set(quietSites.map((s) => s.toLowerCase()));
  const messageApp = new Set(messageApps.map((a) => a.toLowerCase())), messageSite = new Set(messageSites.map((s) => s.toLowerCase()));
  const isMessage = (f) => messageApp.has((f.app ?? '').toLowerCase()) || messageSite.has(siteOf(f.url) ?? '');
  const items = new Map();
  let focus = null;    // what is in front: {app, name, window, url, state}
  let last = null;     // the time of the row before

  const itemFor = (f, at) => {
    const site = siteOf(f.url);
    const quiet = quietApp.has((f.app ?? '').toLowerCase()) || (site && quietSite.has(site)) || (!messages && isMessage(f));
    const title = quiet ? null : cleanTitle(f.window, f.name);
    const browser = BROWSERS.test(f.app ?? '');
    // The address names a page or a file best. With none, the app and the window's title do.
    const message = !quiet && isMessage(f), talk = TALK_APPS.test(f.app ?? '') || TALK_SITES.test(site ?? ''), plain = PLAIN_APPS.test(f.app ?? '');
    const key = f.part ? f.part : quiet ? `quiet\0${site ?? f.app}` : f.url ? `url\0${f.url.replace(/\/$/, '')}${title && ONE_ADDRESS.test(f.url) ? `\0${title}` : ''}` : `win\0${f.app}\0${title}`;
    let it = items.get(key);
    if (!it) {
      const kind = quiet ? 'private' : message ? (MAIL.test(site ?? '') || MAIL.test(f.app ?? '') ? 'mail' : 'message') : talk ? 'conversation' : plain ? 'app' : f.part ? 'document' : browser ? (f.url && EDITORS.test(f.url) ? 'document' : 'page') : title ? 'document' : 'app';
      items.set(key, it = { key, kind, title, app: f.name ?? f.app, address: quiet || message ? null : f.url ?? null, ms: 0, stretches: [], looks: [], sources: [], trail: quiet ? null : new DocumentTrail(), texts: [] });
    }
    if (title && !f.part) it.title = title;
    if (f.name) it.app = f.name;
    const s = it.stretches.at(-1);
    if (!s || Date.parse(at) - Date.parse(s.to) >= NEW_VISIT_MS) it.stretches.push({ from: at, to: at, ms: 0 });
    return it;
  };
  /** A window titled only with its app's name ("Notes") holds many documents: they are told apart by their words. */
  const nameless = (f) => (isMessage(f) ? messages : !f.url && !BROWSERS.test(f.app ?? '') && !PLAIN_APPS.test(f.app ?? '') && !TALK_APPS.test(f.app ?? '') && !quietApp.has((f.app ?? '').toLowerCase()) && !cleanTitle(f.window, f.name));
  const partOf = (f, lines) => {
    if (isMessage(f)) return messageOf(f, lines);
    const mine = [...items.values()].filter((i) => i.key.startsWith(`part\0${f.app}\0`));
    const own = lines.filter((l) => l.length > 3); let best = null, most = 0;
    for (const i of mine) { const n = own.filter((l) => i.trail.seen.has(l)).length; if (n > most) { best = i; most = n; } }
    if (best && most >= Math.min(2, own.length)) return best.key;
    // Scrolled far in the document already in front: nothing shared, but no new first line under the same window either.
    return `part\0${f.app}\0${mine.length}\0${lines[0] ?? ''}`;
  };
  /**
   * One mail window or chat app shows one message after another beside the same list. What most of the screen shares with
   * a message seen before is that message again. If it isn't, the lines the two share are the list, and belong to neither.
   */
  const lists = new Map();
  const messageOf = (f, lines) => {
    const place = `message\0${siteOf(f.url) ?? f.app}\0${cleanTitle(f.window, f.name) ?? ''}\0`;
    const list = lists.get(place) ?? new Set(); lists.set(place, list);
    // A mail in a window named after its subject is one thread, also while it's being written.
    const title = cleanTitle(f.window, f.name); if (title && !MAILBOX.test(title) && (MAIL.test(f.app ?? '') || MAIL.test(siteOf(f.url) ?? ''))) return `${place}0`;
    const own = lines.filter((l) => !list.has(l)), mine = [...items.values()].filter((i) => i.key.startsWith(place)); let best = null, most = 0;
    for (const i of mine) { const n = own.filter((l) => i.trail.seen.has(l)).length; if (n > most) { best = i; most = n; } }
    if (best && most >= own.length * 0.6) return best.key;
    if (!own.length && mine.length) return mine.at(-1).key;
    for (const i of mine) for (const l of own) if (i.trail.seen.has(l)) list.add(l);
    return `${place}${mine.length}`;
  };
  const spend = (until) => {
    if (focus?.waiting) return;
    if (!focus || focus.state !== 'active' || focus.excluded || last == null) return;
    const ms = Date.parse(until) - Date.parse(last);
    if (ms <= 0 || ms > SILENCE_MS) return;
    const it = itemFor(focus, last), s = it.stretches.at(-1);
    it.ms += ms; s.ms += ms; s.to = until;
    const look = it.looks.at(-1); if (look && look.to === last) look.to = until; else it.looks.push({ from: last, to: until });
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
      it.texts.push({ at: c.at, id: c.id, lines, rows: rowsOf(c.content) });
    }
  }

  const out = [], hidden = new Map();
  /** One item for all an app hides, as if its words had never been read. */
  const hide = (it) => {
    const h = hidden.get(it.app); if (!h) return void hidden.set(it.app, { app: it.app, ms: it.ms, stretches: [...it.stretches], sources: [...it.sources] });
    h.ms += it.ms; h.stretches.push(...it.stretches); h.sources.push(...it.sources);
  };
  for (const it of items.values()) {
    if (it.ms === 0 && !it.texts.length) continue;
    // A message is told by its words, which don't change, not by its place in the day.
    const sent = it.kind === 'mail' || it.kind === 'message', list = sent ? lists.get(it.key.slice(0, it.key.lastIndexOf('\0') + 1)) : null, told = list ? it.key.replace(/\0\d+$/, '') + [...it.trail.seen].filter((l) => !list.has(l)).slice(0, 3).join('\0') : it.key;
    const changes = it.kind === 'document' ? it.trail.settled() : [];
    const seen = [...(it.trail?.seen ?? [])].filter((l) => !list?.has(l));
    if (sent && (LETS_IN.test(`${it.title ?? ''}\n${seen.join('\n')}`) || (MAILBOX.test(it.title ?? '') && !list.size))) { hide(it); continue; }
    const thread = sent && (!it.title || MAILBOX.test(it.title)) ? /^subject: ?(.+)/im.exec(seen.join('\n'))?.[1] ?? seen[0] ?? null : it.title;
    out.push({
      id: `w_${createHash('sha256').update(told).digest('hex').slice(0, 12)}`,
      kind: it.kind, title: sent ? null : it.title, app: it.app, address: it.address,
      from: it.stretches[0].from, to: it.stretches.at(-1).to, minutes: minutes(it.ms),
      stretches: it.stretches.map((s) => ({ from: s.from, to: s.to, minutes: minutes(s.ms) })),
      changes: changes.map(({ at, until, what, before, after, near, sure, sources }) => ({ at, until, what, before, after, near, sure: sure ? 'sure' : 'maybe', sources })),
      reading: it.kind === 'page' ? { visits: it.stretches.length, lines_seen: seen.length, words_seen: seen.reduce((n, l) => n + l.split(' ').length, 0) } : null,
      links: [], sources: [...new Set(it.sources)],
      words: seen, looks: it.looks,    // for matching only: `publish` leaves them out
      shown: shownOf(it.texts, list, sent || it.kind === 'conversation'),
      thread: sent ? thread : null, newest: sent || it.kind === 'conversation' ? (it.texts.at(-1)?.lines ?? []).filter((l) => !list?.has(l)) : null,
    });
  }
  for (const h of hidden.values()) {
    const s = h.stretches.sort((a, b) => a.from.localeCompare(b.from));
    out.push({ id: `w_${createHash('sha256').update(`quiet\0${h.app}`).digest('hex').slice(0, 12)}`, kind: 'private', title: null, app: h.app, address: null, from: s[0].from, to: s.at(-1).to, minutes: minutes(h.ms),
      stretches: s.map((x) => ({ from: x.from, to: x.to, minutes: minutes(x.ms) })), changes: [], reading: null, links: [], sources: [...new Set(h.sources)], words: [], looks: [], thread: null, newest: null });
  }
  out.sort((a, b) => a.from.localeCompare(b.from));
  return { format: 'presence.work', version: 1, from: from ?? caps[0]?.at ?? null, to: to ?? caps.at(-1)?.at ?? null, items: out, suggestions: [] };
}

const tidy = (s) => s.replace(/\s+/g, ' ').trim();
/** A screen's lines, each cut where a wide gap or a tab sets columns apart. */
const rowsOf = (text) => String(text ?? '').split(/\r?\n/).slice(0, 500).map((l) => l.slice(0, 2000).split(/\t| {3,}/).map(tidy).filter(Boolean)).filter((r) => r.length);
/** Every line it showed, once each and in order, clocks and all: a mail's own time is one. A row of columns in a mail or chat window is a menu or the list. */
const shownOf = (texts, list, talk) => { const out = new Set(); for (const t of texts) { for (const r of t.rows) if (!list?.has(r.join(' ')) && !(talk && r.length > 2)) for (const l of r) out.add(l); if (out.size > 400) break; } return [...out]; };
const GIST = 400;
/** Some of a thing's own words, for an app on this computer that matches by meaning: whole lines, the first of a page, the newest of a chat. */
const gistOf = (lines, newest) => {
  const out = []; let left = GIST;
  for (const l of newest ? [...lines].reverse() : lines) { if (!newest && l.split(' ').length < 3) continue; if (l.length > left) { if (!out.length) out.push(l.slice(0, left)); break; } out.push(l); left -= l.length + 1; }
  return (newest ? out.reverse() : out).join('\n') || null;
};
/** A mail site ends its title with the person's own address, and its name. */
const subjectOf = (title) => { const parts = title.split(/ [-–] /), at = parts.findIndex((p, n) => n > 0 && n >= parts.length - 2 && p.includes('@') && !p.includes(' ')); return at < 0 ? title : parts.slice(0, at).join(' - '); };
const from_ = (lines) => /^from: ?([^<\n]+)/im.exec(lines.join('\n'))?.[1].trim() || null;

/**
 * The record as it is handed over on this computer: everything but what is kept for matching.
 * @param {{gist?: boolean, mail?: boolean}} [options]
 *   gist: with some of the words of each document and page. mail: with the subject, the name, some of the words and the promises of mail, messages and conversations too.
 */
export const publish = (record, { gist = false, mail = false } = {}) => ({ ...record, items: record.items.map(({ words, looks, shown, lead, thread, newest, promises, ...i }) => {
  if (i.kind === 'mail' || i.kind === 'message') return mail ? { ...i, title: thread && subjectOf(thread), who: i.kind === 'mail' ? from_(words) : thread, gist: gistOf(newest, true), ...(promises && { promises }) } : i;
  if (i.kind === 'conversation') return mail ? { ...i, gist: gistOf(newest, true), ...(promises && { promises }) } : i;
  return gist && i.kind !== 'app' && i.kind !== 'private' ? { ...i, gist: gistOf(words, false) } : i;
}) });

/**
 * The only shape that may leave the computer: names from the person's own map, app names, times and counts. No title,
 * no address, no word that was on screen. What matched nothing in their map goes as an app and its minutes.
 */
export function summary(record) {
  return { format: 'presence.work.summary', version: 1, from: record.from, to: record.to,
    items: record.items.filter((i) => i.minutes >= 1).map((i) => ({ kind: i.kind, app: i.app, from: i.from, minutes: i.minutes,
      ...(i.doing !== undefined && { doing: i.doing, part: i.part }), changes: i.changes.length, links: i.links.map(({ kind, id, name, state }) => ({ kind, id, name, state })) })), ...(record.time && { focus: record.focus, time: record.time }) };
}
