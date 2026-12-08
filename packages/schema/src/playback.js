/**
 * Protected playback: while a streaming service is on screen (Netflix, Prime Video, Disney+ and
 * the like), nothing is captured at all, screen, audio, activity or sensors, and what was heard
 * while it played is never kept. `cases/playback.json` holds every implementation to the same
 * answers.
 *
 * The list is the person's: one rule a line, `kind: value`, '#' starts a note.
 *
 * - `app:` a Mac app's bundle ID. It matches while the app is in front or any of its windows is
 *   on screen.
 * - `domain:` a site and every page under it. It matches the page in the browser window in
 *   front, where the browser says its address.
 * - `title:` words in a browser window's title, in any case. It matches any browser window on
 *   screen behind, and the one in front when the browser doesn't say its address (where it does,
 *   the address decides: a search for "netflix" is not Netflix).
 * - `browser:` a browser's bundle ID, whose window titles `title:` rules are checked against.
 *
 * A list that exists but can't be read is not an empty one: the caller holds capture until it can
 * be read.
 */

/**
 * The list a person starts with, written to their file the first time they open it. Bundle IDs
 * marked "unverified" are best guesses, to be checked on a Mac with the app installed.
 */
export const DEFAULT_PLAYBACK_LIST = `# Presence Capture pauses everything (screen, audio, activity and sensors) while one of these
# is on screen, and keeps nothing it heard while one played. Capture resumes when it's gone.
#
# app: a Mac app's bundle ID, while it's in front or any of its windows is on screen.
# domain: a site and every page under it, in the browser window in front.
# title: words in a browser window's title (behind, or in front when its address isn't known).
# browser: a browser whose window titles the title lines are checked against.
# Saved changes apply within a few seconds. Lines starting with # are notes.

app: com.apple.TV
app: com.amazon.aiv.AIVApp
app: com.netflix.Netflix  # unverified
app: com.disney.disneyplus  # unverified
app: com.wbd.stream  # unverified (HBO Max)
app: com.hulu.plus  # unverified

domain: netflix.com
domain: primevideo.com
domain: disneyplus.com
domain: max.com
domain: hbomax.com
domain: hulu.com
domain: tv.apple.com
domain: peacocktv.com
domain: paramountplus.com

title: netflix
title: prime video
title: disney+
title: hbo max
title: hulu
title: apple tv+

browser: com.apple.Safari
browser: com.apple.SafariTechnologyPreview
browser: com.google.Chrome
browser: com.google.Chrome.canary
browser: org.mozilla.firefox
browser: com.microsoft.edgemac
browser: com.brave.Browser
browser: company.thebrowser.Browser
browser: company.thebrowser.dia
browser: com.operasoftware.Opera
browser: com.vivaldi.Vivaldi
`;

const KINDS = { app: 'apps', domain: 'domains', title: 'titles', browser: 'browsers' };

/**
 * The person's list: `kind: value` a line, '#' starts a note, lower-cased. A line of an unknown
 * kind, or with no value, is skipped. A domain loses any scheme, path and leading "www.".
 *
 * @param {string} text
 * @returns {{apps: string[], domains: string[], titles: string[], browsers: string[]}}
 */
export function parsePlaybackList(text) {
  const list = { apps: [], domains: [], titles: [], browsers: [] };
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const kind = KINDS[line.slice(0, colon).trim().toLowerCase()];
    let value = line.slice(colon + 1).trim().toLowerCase();
    if (!kind || !value) continue;
    if (kind === 'domains') value = bareDomain(value);
    if (value && !list[kind].includes(value)) list[kind].push(value);
  }
  return list;
}

// String cuts, not regular expressions that run to the end of the line: the list is the person's
// file, and a long line must not take quadratic time.
function bareDomain(value) {
  let domain = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  const cut = domain.search(/[/?#]/);
  if (cut >= 0) domain = domain.slice(0, cut);
  const colon = domain.lastIndexOf(':');
  if (colon >= 0 && /^\d+$/.test(domain.slice(colon + 1))) domain = domain.slice(0, colon);
  if (domain.startsWith('www.')) domain = domain.slice(4);
  if (domain.endsWith('.')) domain = domain.slice(0, -1);
  return domain;
}

/** The host of an address, lower-cased; null when it has none. */
export function hostOf(url) {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
    return host || null;
  } catch {
    return null;
  }
}

/**
 * What's playing, by the first rule that matches, or null.
 *
 * `front` is the app in front: its bundle ID, its front window's title, and the address of the
 * page in it where the browser says. `windows` is every other window on screen, by its app's
 * bundle ID and its title.
 *
 * @param {{front?: {bundle?: string, title?: string, url?: string}, windows?: {bundle?: string, title?: string}[]}} seen
 * @param {{apps: string[], domains: string[], titles: string[], browsers: string[]}} list
 * @returns {{by: 'app'|'domain'|'title', rule: string} | null}
 */
export function playbackMatch({ front = {}, windows = [] } = {}, list) {
  const all = [front, ...windows];
  for (const w of all) {
    const bundle = (w.bundle ?? '').toLowerCase();
    if (bundle && list.apps.includes(bundle)) return { by: 'app', rule: bundle };
  }
  const host = hostOf(front.url);
  if (host) {
    const domain = list.domains.find((d) => host === d || host.endsWith(`.${d}`));
    if (domain) return { by: 'domain', rule: domain };
  }
  // The front window's title only when its address isn't known: where it is, the address decides.
  for (const w of host ? windows : all) {
    const bundle = (w.bundle ?? '').toLowerCase();
    if (!list.browsers.includes(bundle)) continue;
    const title = (w.title ?? '').toLowerCase();
    const fragment = list.titles.find((t) => title.includes(t));
    if (fragment) return { by: 'title', rule: fragment };
  }
  return null;
}
