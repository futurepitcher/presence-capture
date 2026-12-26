/**
 * What else a record shows about how someone worked, on top of what each thing belongs to:
 *   doing    what they were doing with a thing: writing, reading, watching, listening, talking, meeting or using a tool
 *   part     its part in the work: working on it, looked up for something else, or neither
 *   focus    the long stretches on one thing, and the ones of going back and forth
 *   time     for each place, how long, on how many days and how often they came back
 *   promises what somebody said they would do, in mail and chats
 * Each is read from what was on screen and when. None of them says how someone felt, or how well they did.
 */
const VIDEO = /^https?:\/\/(?:[^/]*\.)?(?:youtube\.com\/(?:watch|shorts|live)|youtu\.be|vimeo\.com|netflix\.com|twitch\.tv|ted\.com\/talks)|\/(?:watch|videos?|lessons?|lectures?|episodes?-video)(?:[/?-]|$)/i;
const AUDIO = /^https?:\/\/(?:[^/]*\.)?(?:open\.spotify\.com|music\.|podcasts?\.|soundcloud\.com|bandcamp\.com|overcast\.fm|radio)|\/(?:podcasts?|episodes?|listen|radio|playlists?|live|albums?)(?:[/?-]|$)/i;
const AUDIO_TITLE = /\b(?:podcast|playlist|radio|ambient|white noise|lo-?fi|\d+ hours?)\b/i, VIDEO_TITLE = /[-–] (?:YouTube|Vimeo)$|\b(?:trailer|full film|webinar recording)\b/i;
const TOOL = /\b(?:calculator|converter|calendar|maps?|directions|timer|translate|speed test)\b/i, TOOL_ADDRESS = /\/(?:maps?|route|directions|tools?|calculators?|calendar|convert(?:er)?)(?:[/?-]|$)|^https?:\/\/(?:calendar|maps|translate)\./i;
const PLAYERS = /^(?:QuickTime Player|VLC|IINA|TV)$/i, SOUND = /^(?:Music|Spotify|Podcasts|Overcast)$/i, TOOLS = /^(?:Terminal|iTerm2?|Warp|Finder|Calculator|Calendar|Maps|Clock|Activity Monitor|System Settings)$/i;
/** Apps that only show a document, and pages with something to fill in. */
const VIEWERS = /^(?:Preview|Skim|Books|Kindle|Adobe Acrobat Reader|Acrobat Reader)$/i, FILL = /\/(?:edit|compose|new|form|forms|apply|admin|draft|checkout)(?:[/?-]|$)/i;
const CALL_APPS = /^(?:zoom\.us|Zoom|Webex|FaceTime)$/i, CALL = /^https?:\/\/(?:meet\.google\.com|[^/]*\.zoom\.us|teams\.(?:microsoft|live)\.com\/.*meet)|\b(?:meeting|call|huddle|stand-?up|webinar)\b/i;

/** What they were doing with it, by what kind of thing it is and whether anything on it changed. */
export function doingOf(it) {
  const title = it.title ?? '', at = it.address ?? '', app = it.app ?? '';
  if (it.kind === 'private') return null;
  if (it.kind === 'mail' || it.kind === 'message') return 'talking';
  if (it.kind === 'conversation') return CALL_APPS.test(app) || CALL.test(at) || CALL.test(title) || /^Microsoft Teams/i.test(app) && !/\b(?:chat|general|channel)\b/i.test(title) ? 'meeting' : 'talking';
  if (PLAYERS.test(app)) return 'watching';
  if (SOUND.test(app)) return 'listening';
  if (it.kind === 'app' || TOOLS.test(app)) return 'using';
  if (VIEWERS.test(app)) return 'reading';
  if (it.changes.some((c) => c.sure === 'sure') || it.changes.length > 1) return 'writing';
  if (it.kind === 'page') {
    if (FILL.test(at)) return 'writing';
    if (VIDEO.test(at) || VIDEO_TITLE.test(title)) return 'watching';
    if (AUDIO.test(at) || AUDIO_TITLE.test(title)) return 'listening';
    if (TOOL_ADDRESS.test(at) || TOOL.test(title)) return 'using';
  }
  return 'reading';
}

/** The places it is about, each as much as the others. */
const MAIN = ['project', 'skill', 'curiosity', 'goal', 'space'];
export const aboutOf = (it) => it.links.filter((l) => l.by !== 'through' && MAIN.includes(l.kind));

/** Working on it, looked up for something else, or other. */
export function partOf(it, doing) {
  const about = aboutOf(it); if (!about.length || doing === null) return null;
  if (doing === 'writing') return 'working';
  if (doing === 'listening' || about.every((l) => l.kind === 'skill' || l.kind === 'curiosity')) return 'other';
  return doing === 'talking' || doing === 'meeting' ? 'working' : 'lookup';
}

const MIN = 60_000, BREAK = 5 * MIN, STEADY = 15 * MIN, MOSTLY = 0.8, BUSY = 10 * MIN, TURNS = 4;
/**
 * Stretches as someone would tell them. Steady: a quarter of an hour or more, at least four fifths of it on one place,
 * whatever windows it took. A thing about two places counts for a stretch on either. Switching: ten minutes or more, going
 * back and forth between places. The rest is neither.
 */
export function focusOf(items) {
  const looks = items.filter((i) => i.kind !== 'private').flatMap((i) => { const at = i.lead?.length ? i.lead : [i.id]; return i.looks.map((l) => ({ at, thing: i.id, from: Date.parse(l.from), to: Date.parse(l.to) })); }).filter((l) => l.to > l.from).sort((a, b) => a.from - b.from);
  const out = [], sessions = [];
  for (const l of looks) { const s = sessions.at(-1); if (s && l.from - s.at(-1).to < BREAK) s.push(l); else sessions.push([l]); }
  const say = (part, state, place) => out.push({ from: new Date(part[0].from).toISOString(), to: new Date(part.at(-1).to).toISOString(), minutes: Math.round((part.at(-1).to - part[0].from) / 6000) / 10, state, place, switches: part.filter((l, i) => i && l.thing !== part[i - 1].thing).length });
  const split = (s) => {
    // The longest run that is mostly one place, starting and ending on it.
    let best = null;
    for (let i = 0; i < s.length; i++) for (const place of s[i].at) { let own = 0; for (let j = i; j < s.length; j++) { if (!s[j].at.includes(place)) continue; own += s[j].to - s[j].from; const all = s[j].to - s[i].from; if (all >= STEADY && own >= all * MOSTLY && (!best || all > best.all || (all === best.all && own > best.own))) best = { i, j, all, own, place }; } }
    if (best) { if (best.i) split(s.slice(0, best.i)); say(s.slice(best.i, best.j + 1), 'steady', best.place); if (best.j + 1 < s.length) split(s.slice(best.j + 1)); return; }
    const all = s.at(-1).to - s[0].from, turns = s.filter((l, i) => i && !l.at.some((x) => s[i - 1].at.includes(x))).length;
    if (all >= BUSY && turns >= Math.max(TURNS, all / BUSY * 2)) say(s, 'switching', null);
  };
  for (const s of sessions) split(s);
  return out.map((f) => (f.place?.startsWith('w_') ? { ...f, place: null } : f));
}

const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** For each place: the minutes, by day on this computer's clock, how many things, how many edits and how often they came back. */
export function timeOf(items) {
  const by = new Map();
  for (const i of items) for (const l of i.links) {
    const t = by.get(l.id) ?? { id: l.id, kind: l.kind, name: l.name, minutes: 0, days: {}, things: 0, edits: 0, visits: 0 }; by.set(l.id, t);
    t.things++; t.edits += i.changes.length; t.visits += i.stretches.length;
    for (const s of i.stretches) { const d = dayOf(Date.parse(s.from)); t.minutes += s.minutes; t.days[d] = (t.days[d] ?? 0) + s.minutes; }
  }
  const round = (n) => Math.round(n * 10) / 10;
  return [...by.values()].map((t) => ({ ...t, minutes: round(t.minutes), days: Object.fromEntries(Object.entries(t.days).sort().map(([d, n]) => [d, round(n)])) })).sort((a, b) => b.minutes - a.minutes);
}

const DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|today|tonight|this (?:morning|afternoon|evening|week|month)|next (?:week|month)|the weekend|noon|midday|lunch(?:time)?|tea(?:time)?|dinner|end of (?:play|day|the day|the week|week|the month)|eod|\\d{1,2}(?::\\d\\d)? ?(?:am|pm)|(?:the )?\\d{1,2}(?:st|nd|rd|th)(?: of)?(?: [a-z]+)?|[a-z]+ \\d{1,2}(?:st|nd|rd|th)?';
const WHEN = new RegExp(`\\b(?:(?:before|after) the [a-z]+(?: on (?:${DAY}))?|(?:by|before|until|till|on|after|at)(?: the)?(?: next| this| end of| early| late)? (?:${DAY})(?: (?:morning|afternoon|evening|night|noon|tonight))?(?: (?:at|by|before|on) (?:${DAY}))?|(?:first thing|later|early|late|end of play|end of day)(?: (?:on )?(?:${DAY}))?|(?:${DAY})(?: (?:morning|afternoon|evening|night|noon))?|in (?:a|an|the next|\\d+|one|two|three|a few|a couple of) (?:bit|sec|second|minutes?|mins?|hours?|days?|weeks?|while)|(?:asap|shortly|soon|right away|on the way home|once [a-z' ]{3,40}|when i(?:'m| am| get)[a-z' ]{2,30}|as soon as [a-z' ]{3,40}|within (?:the|an?|\\d+|two|three) [a-z]+))`, 'i');
const WILL = /(?:^|[.,;:!] ?|\b(?:and|but|so|ok|okay|yes|yep|sure|thanks|great|then) )(?:(?:i|we)(?:'|’)?ll|(?:i|we) will|(?:i|we) can|(?:i|we) promise to|i(?:'|’)?m going to|let me|will|can do|(?:i|we) shall)\b(?! (?:you|it|that|we|they|not|never)\b)/i;
const SET = /\b(?:leave (?:it|that|this|the [a-z ]{2,40}) (?:with|to) me|give me (?:till|until|a)|you(?:'|’)?ll have it|will be with you|on it\b|consider it done|will do\b)/i;
const FOR = /\b(?:you|your|yours|back to|get back|over|round|for (?:him|her|them|us|everyone))\b/i;
const NOT = /\?\s*$|^\s*>|\b(?:might|maybe|perhaps|probably|not sure|if i|if we|i wish|would have|believe|note to self|remind me|can you|could you|would you|will you|save you|you can|unsubscribe|subscribe|every (?:applicant|customer|order)|applicants|customers|we(?:'|’)ll never|i(?:'|’)ll never|said (?:she|he|they|it)|swore|promised|used to)\b|\d ?%/i;

/**
 * Lines where somebody says they will do something for someone else, as rules can tell it. Offer one as a to-do. Never
 * add it by itself: rules take a plan for a promise now and then, and miss what is said another way.
 * @param {string[]} lines @param {{mail?: boolean}} [options]
 */
export function promisesIn(lines, { mail = false } = {}) {
  const out = []; let writer = null; // a mail being written starts with who it is to, and one that came with who it is from
  for (const line of lines) {
    if (mail && /^from:/i.test(line)) writer = 'them'; else if (mail && /^to:/i.test(line)) writer ??= 'me';
    if (line.length > 400 || /^(?:from|to|cc|subject|date|sent):/i.test(line)) continue;
    const name = /^([\p{Lu}][\p{L}'’.-]*(?: [\p{Lu}][\p{L}'’.-]*){0,2}): /u.exec(line), said = name ? line.slice(name[0].length) : line;
    if (NOT.test(said)) continue;
    const when = WHEN.exec(said)?.[0] ?? null;
    if (!(SET.test(said) || (WILL.test(said) && (when || FOR.test(said))))) continue;
    out.push({ line, who: name ? (name[1] === 'You' ? 'me' : 'them') : writer, due: when });
  }
  return out;
}

/** The record with every layer on it. `promises` is on mail, messages and conversations, and holds their words. */
export function layers(record) {
  const items = record.items.map((it) => {
    const doing = doingOf(it), talk = ['mail', 'message', 'conversation'].includes(it.kind);
    return { ...it, doing, part: partOf(it, doing), promises: talk && doing === 'talking' ? promisesIn(it.words, { mail: it.kind === 'mail' }) : [] };
  });
  return { ...record, items, focus: focusOf(items), time: timeOf(items) };
}
