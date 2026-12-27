/**
 * Five facts about each thing, beside the places it belongs to: who is in it, what it is, where it lives, and when it was
 * made, found and last used. (Why is its links.) Read by rules from the words that were on screen, in memory. A name is
 * only a name here: whose it is, is for the app that keeps the person's people to say.
 */
import { withinOf } from './within.js';

const TALK = ['mail', 'message', 'conversation'];
const MOST_WHO = 12, MOST_LINES = 400, LONG = 400, MINUTE = 60_000, DAY = 24 * 60 * MINUTE;

// ── Who ─────────────────────────────────────────────────────────────────────

const CAP = "\\p{Lu}[\\p{L}\\p{M}]*(?:['’-][\\p{L}\\p{M}]+)*", SMALL = '(?:de|da|do|dos|das|di|del|della|la|le|van|von|der|den|ten|ter|ap|ab|bin|bint|ibn|al|el|af|av|zu)';
const CALLED = '(?:Dr|Prof|Mr|Mrs|Ms|Miss|Mx|Sir|Dame|Rev|Fr|Auntie|Aunty|Aunt|Uncle|Granny|Grandma|Grandpa|Granddad|Grandad|Nana|Nonna|Abuela|Abuelo|Cousin|Tía|Tío|Sister|Brother|Coach|Nurse)';
const NAME = `(?:${CALLED}\\.? )?(?:\\p{Lu}\\. ?){0,3}${CAP}(?: \\p{Lu}\\.)*(?: ${SMALL}(?: ${SMALL})?(?= \\p{Lu}))?(?: (?:St )?${CAP}(?: \\p{Lu}\\.)?(?: ${SMALL}(?: ${SMALL})?(?= \\p{Lu}))?){0,3}`;
const LIST = `${NAME}(?:(?:,? (?:and|&) |, | · )${NAME}){0,11}`;
const u = (s, f = 'u') => new RegExp(s, f);
/** Any case for these words alone: with the `i` flag, a capital would no longer tell a name. */
const any = (s) => s.replace(/(?<!\\)[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
/** Words that make a run of capitals a firm, a place, a button or a day, and not somebody. */
const NOBODY = new Set(('hotel ltd limited inc llc llp plc gmbh council club studio studios team teams library school university college institute centre center clinic hospital surgery company co corp group society trust association committee trustees department dept office press media magazine journal gazette ledger review news times books shop store stores market fair festival orchard gallery museum theatre church station airport bank insurance mutual billing orders order support service services sales info newsletter weekly daily street road avenue lane square yard house building room hall lab labs systems technologies technology solutions software devices medical pharma logistics freight parcels couriers foundation bequest partners ventures holdings industries restaurant cafe bakery kitchen garden gardens farm river lake island beach coast cottage harbour bay point slip steps cove creek valley mill wharf quay pier storage optical framing exchange stationers weekly tools safari easter christmas halloween  harbor bridge county city town north south east west ' +
  'catering barn strings learning portal supplier suppliers companion affairs lead supervisor chief executive production quality regulatory operations purchasing revision option version audit training headquarters venue venues archived whatsapp imessage tapback read delivered photo video inspector movie export import build builds succeeded failed issues albums album shared listen browse radio recently added layers assets track changes simple markup autosave copyright cc bcc trackpad general exif gmail outlook autoplay related tags threads rules guest kitchen favourites favorites recents applications desktop spotlight pinned mentions activity later canvas huddle huddles topic pull requests actions terminal problems output explorer editor format arrange text shape media animate document inbox sent drafts draft archive junk spam trash reply forward search home menu settings save share print edit view file insert format help close cancel submit send delete add new open sign log subscribe follow like likes comment comments download upload upgrade continue back next previous more less show hide sort filter select all none page pages sheet slide slides table chart text shape zoom layout design data review tools window untitled notes note reminders calendar photos music mail messages chat chats call calls meeting meetings zoom slack teams google docs sheets gmail drive safari chrome figma github youtube spotify apple microsoft word excel powerpoint adobe windows mac iphone ipad android ' +
  'monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun january february march april june july august september october november december feb mar apr jul aug sep sept oct nov dec today yesterday tomorrow tonight morning afternoon evening spring summer autumn winter fall ' +
  'i it if now want hot cold again hard good easy width height length volume area weight depth specimen licences licence label crossword games cooking preview publish publications statement baths estate homes vat usd eur gbp ' +
  'the a an my your our his her their its this that these those re fw fwd and or but for with from to in on at of is are was be do if no not yes ok thanks thank hello hi dear regards best kind cheers sincerely what when where which who why how total subtotal amount price quantity qty due date time invoice quote quotation receipt report plan budget list agenda minutes summary draft final version copy project programme program course class week day month year term unit chapter part section figure appendix introduction abstract conclusion contents references manual guide policy procedure form application request confirmation update updated reminder notice welcome about contact us privacy terms cookie cookies accept reject manage basket cart checkout delivery free sale used stock size colour color customer customers account login password email phone address name number status job client contact role manager director correspondent reporter columnist critic message coordinator officer engineer assistant organiser organizer host participants people invitees attendees recording mute stop video audio screen leave present reactions unread older earlier everyone somebody anyone nobody tutor tutors staff visitors kingdom ireland england scotland wales france germany spain mexico america london paris european british english french german spanish').split(' '));
/** Also somebody's surname or first name, so they only count against a name beside another of the words above. */
for (const w of ['park', 'field', 'rose', 'baker', 'march', 'june', 'april', 'august', 'may', 'winter', 'summer', 'autumn', 'west', 'north', 'garden', 'page', 'bridge', 'hall', 'church', 'will', 'mark', 'grace', 'hope', 'house', 'price', 'day', 'best', 'coach', 'rich', 'sterling', 'chase', 'bill', 'week']) NOBODY.delete(w);
const HALF = new Set('jun jan park field rose march june april august may winter summer autumn west north south garden page bridge hall church house price day best'.split(' '));
const ME = /^(?:me|you|myself|all|everyone|both|team|folks)$/i, LEAD = /^(?:ask|by|copyright|i['’]m|hi|hello|dear|and|with|from|to|cc|ring|call|tell|thanks|thank|meet|see|contact|re|fwd|via|for|please)$/i, plainOf = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** A name as it stands, without what an app adds to it; null when it isn't somebody's. */
function nameOf(s, { single = false, run = false } = {}) {
  let t = String(s ?? '').replace(/<[^<>]*>|\([^()]*\)|"/g, ' ').replace(/\s+/g, ' ').trim().replace(/[,.;:]+$/, '').replace(/ (?:accepted|declined|maybe|tentative|organi[sz]er|host|online|away)$/i, '').replace(/['’]s$/, '');
  for (let w = t.split(' '); run && w.length > 1 && LEAD.test(w[0]); w = t.split(' ')) t = w.slice(1).join(' ');
  t = t.replace(/ (?:cc|bcc|to|re)$/i, '');
  if (ME.test(t) || LEAD.test(t.split(' ')[0]) || /^the /i.test(t) || /['’]s /.test(t)) return null;
  if (t.length < 2 || t.length > 60 || /[\d@&/|#*_=+]/.test(t) || !u(`^${NAME}$`).test(t)) return null;
  const called = u(`^${CALLED}\\.? `).exec(t), words = t.split(' ').filter((w) => !u(`^${SMALL}$`).test(w)), bare = words.map((w) => plainOf(w).replace(/\.$/, ''));
  if (words.length === 1 && !single || called && !/\p{L}{2}/u.test(t.slice(called[0].length))) return null;
  if (!called && bare.some((w) => NOBODY.has(w))) return null;
  if (words.length === 1 && (HALF.has(bare[0]) && !['june', 'jun', 'jan', 'will', 'rose', 'may', 'april', 'grace'].includes(bare[0]) || /^\p{Lu}{3,}$/u.test(t) || t.length < 3 && !single)) return null;
  if (words.some((w, i) => /^\p{Lu}{2,}$/u.test(w) && (i > 0 || w.length > 2)) && !words.every((w) => /^\p{Lu}+$/u.test(w))) return null;
  // LOUD WORDS are a heading, not a name.
  if (words.every((w) => /^[\p{Lu}'’.-]+$/u.test(w)) && words.some((w) => w.replace(/\W/g, '').length > 3)) return null;
  return t;
}
const listOf = (s, o) => { if (/^\p{Lu}\p{L}+ & \p{Lu}\p{L}+$/u.test(String(s ?? '').trim()) && String(s).trim().split(' & ').some((x) => HALF.has(x.toLowerCase()))) return [null]; const parts = String(s ?? '').split(/,|;| & | and | · /).map((x) => x.trim()).filter(Boolean); return parts.map((x) => nameOf(x, o)); };
const allNames = (s, o) => { const l = listOf(s, o); return l.length && l.every(Boolean) ? l : null; };

const WROTE = any('(?:words(?: and pictures)?|pictures|photographs|photography|photos|text|story|written|posted|prepared|drawn up|created|compiled|edited|presented|produced|reported|report|recipe|reviewed|asked|started|illustrated|composed|designed|taught|uploaded|submitted|requested|recorded|filmed|directed|hosted|led)'), LABEL = any('(?:words|pictures|photographs|photography|text|story|authors?|written|reporter|editor|presenter|speaker|creator|artist|composer|instructor|teacher|tutor|prepared|owner)');
const AFTER = '(?= *(?:$|[,.|(;]| on\\b| for\\b| at\\b| in\\b| and\\b|\\d))';
const BY = [u(`(?:^|[\\s(|,-])${WROTE} ${any('by')}:? (${LIST})${AFTER}`, 'gu'), u(`(?:^|[|.#/*] ?)${LABEL}: ?(${LIST})${AFTER}`, 'gu'), u(`^(?:${any('by')}|${any('from the desk of')}):? (?:[a-z]+ (?:reporter|writer|editor) )?(${LIST})${AFTER}`), u(`, ${any('by')} (${LIST})(?=,)`),
  u(`^(${NAME}) (?:opened|started|asked|posted|published|wrote) (?:this|a|an|the)\\b`), u(`^(?:[A-Z][a-z]+ )?${any('(?:reporter|correspondent|writer|editor|author)')}:? (${NAME})$`)];
/** From here on a page is about other pages. */
const ELSEWHERE = /^(?:more (?:like this|from|stories|in|on)|related|read next|up next|most read|similar|suggested|recommended|you (?:may|might) also|customers also|people also|neighbours also|also (?:posted|on|in)|trending|latest|popular|next article|see also)\b/i;
const ROLE = /^(?:[\p{L}'’&-]+ ){0,5}(?:manager|director|curator|editor|writer|correspondent|reporter|officer|chair|treasurer|secretary|trustee|founder|producer|engineer|teacher|tutor|professor|lecturer|nurse|doctor|surgeon|coordinator|lead|head|host|artist|photographer|designer|clerk|analyst|consultant|specialist|head of .+|front of house|author|buyer|planner|technician|inspector|president|ceo|cto|cfo|coo)s?\b/iu;
const QUOTED = /^(?:on .{6,80}wrote:?|begin forwarded message:?|-+ ?(?:original|forwarded) message.*|>)/i;
const PEOPLE = /^(?:participants|people|invitees|attendees|guests|(?:\d+ )?in (?:this |the )?(?:call|meeting)|members)\b[\s():\d]*(?:in (?:this |the )?(?:call|meeting))?$/i;
const NOT_LISTED = /^(?:notes|add |alert|repeat|location|url|calendar|show|travel|mute|leave|stop|turn|present|recording|chat|accept)/i;
const SAYS = "(?:says?|said|asked|asks|wrote|writes|told|thinks|from|of|wants|wanted|has|had|will|would|can|could|is|was|leads?|replied|commented|called|rang|agreed|joined|suggested|brings?|needs?|knows|and|to)";

/** Everyone a thing names, with how. The first of each wins, so the surest rule comes first. */
function whoOf(it, lines, type) {
  const out = [], put = (names, role, state) => { for (const n of names ?? []) if (n && !out.some((w) => plainOf(w.name) === plainOf(n))) out.push({ name: n, role, state }); };
  const cut = TALK.includes(it.kind) ? -1 : lines.findIndex((l, i) => i > 2 && ELSEWHERE.test(l)), body = cut < 0 ? lines : lines.slice(0, cut), one = { single: true };
  const title = String(it.title ?? it.thread ?? '');
  if (it.kind === 'mail') {
    const stop = body.findIndex((l) => QUOTED.test(l)), own = stop < 0 ? body : body.slice(0, stop);
    const field = (name) => { const r = u(`(?:^|\\s)${name}: ?(.*?)(?= (?:to|cc|bcc|subject|date|sent):|$)`, 'iu'); for (const l of own.slice(0, 14)) { const m = r.exec(l); if (m) return m[1]; } return null; };
    const from = field('from'), dated = own.findIndex((l) => dateIn(l, {}) && l.length < 60), top = own.slice(0, dated > 0 ? dated : 6);
    if (from !== null && !/^[£$€\d]/.test(from)) put([nameOf(from, one)], 'from', 'sure');
    else { const sender = top.map((l) => l.replace(/ (?:on behalf of|via) .*/i, '')).map((l) => (l === title || title.startsWith(l) ? null : /<[^>]*@[^>]*>/.test(l) ? nameOf(l, one) ?? 'no one' : nameOf(l))).find(Boolean); if (sender !== 'no one') put([sender], 'from', 'sure'); }
    for (const f of ['to', 'cc']) put(listOf(field(f), one), 'to', 'sure');
    for (const l of own.slice(0, 10)) { const m = /^to ([^:]+)$/.exec(l); if (m && (/\bme\b/.test(m[1]) || allNames(m[1], one))) put(listOf(m[1], one), 'to', 'sure'); const c = u(`^(${NAME}) <[^>]*@`).exec(l); if (c) put([nameOf(c[1], one)], 'to', 'sure'); }
  } else if (TALK.includes(it.kind)) {
    const head = title.split(/ [-–|] /, 1)[0].replace(/^\W+/, '').split(/\((?:DM|Channel)\)/, 1)[0].trim(), withs = u(`\\bwith (${LIST})`, 'u').exec(title);
    if (withs) put(listOf(withs[1], one), 'with', 'sure'); else if (!/^[#+\d]/.test(title)) put(allNames(head, one), 'with', 'sure');
    let inside = false;
    body.forEach((l, i) => {
      if (PEOPLE.test(l)) { inside = true; return; }
      if (inside && NOT_LISTED.test(l)) inside = false;
      const said = u(`^(${NAME})(?: \\([^)]*\\))?(?:: | (?:\\p{L}{3} \\d{1,2}(?:st|nd|rd|th)?,? (?:\\d{4} )?(?:at )?)?\\d{1,2}[:.]\\d\\d(?: ?[apAP][mM])?$)`).exec(l), next = body[i + 1] ?? '';
      if (/ APP \d/.test(l)) return;
      if (said) put([nameOf(said[1], one)], 'with', 'sure');
      else if (inside) put([nameOf(l)], 'with', 'sure');
      else if (allNames(l.replace(/, (?:you|me)$/i, ''), one)?.length > 1) put(allNames(l.replace(/, (?:you|me)$/i, ''), one), 'with', 'sure');
      else if (it.kind === 'message' && next && (l.includes(' ') || !out.some((w) => title.startsWith(w.name))) && l.split(' ').length <= 4 && l !== title && !/^(?:delivered|sent|photo|voice call|noted|perfect|hooray|great|done|sure)/i.test(l)) put([nameOf(l, one)], 'with', l.includes(' ') ? 'sure' : 'guess');
      const says = u(`\\b(?:[Ii]t['’]s|[Tt]his is|I['’]m) (${NAME})(?= (?:at|from|here|in)\\b|[,.!]|$)`).exec(l); if (says && /^(?:hi|hello|hey|good|it|this)/i.test(l)) put([nameOf(says[1], one)], 'with', 'guess');
    });
  } else {
    const events = type === 'event' && it.kind === 'app';
    let inside = false;
    if (type === 'document' || type === 'pdf') body.forEach((l, i) => {
      const dear = u(`^(?:[Mm]y )?[Dd]ear(?:est)? (${LIST}),?$`).exec(l); if (dear) put(listOf(dear[1], one), 'to', 'sure');
      if (/^(?:with )?(?:(?:all my |much )?love(?: from)?|(?:kind|best|warm) (?:regards|wishes)|regards|yours(?: \w+)?|sincerely),?$/i.test(l)) put([nameOf(body[i + 1], one)], 'from', 'sure');
    });
    body.forEach((l, i) => {
      if (PEOPLE.test(l)) { inside = events; return; }
      if (inside && NOT_LISTED.test(l)) inside = false;
      if (events && (inside || /\((?:organi[sz]er|host)\)/i.test(l) || /^invitation from /i.test(l))) { put([nameOf(l.replace(/^invitation from /i, ''))], 'with', 'sure'); if (inside || /organi[sz]er/i.test(l)) { inside = true; return; } }
      if (events && i && out.some((w) => w.role === 'with')) put([nameOf(l)], 'with', 'guess');
      for (const r of BY) { r.lastIndex = 0; let m; do { m = r.exec(l); if (m) { const names = listOf(m[1], one).filter(Boolean); put(names.filter((n) => n.includes(' ') || i < 8), 'by', 'sure'); } } while (m && r.global); }
    });
    // A line that is only names: under the title of something written, it's who wrote it.
    const made = ['article', 'paper', 'recipe', 'pdf', 'post', 'thread', 'video', 'slides'].includes(type), titled = body.findIndex((l) => l.length > 3 && title.includes(l.replace(/ [|-] .*$/, '')));
    const near = body.slice(0, 9);
    for (const [i, l] of near.entries()) {
      if (!i && /^http/i.test(it.address ?? '')) continue; // the site's own name
      if (out.some((w) => w.role === 'by') || !made) break;
      const [head, role] = [l.replace(/,.*$/, ''), l.replace(/^[^,]*, ?/, '')], names = allNames(l) ?? (role !== l && ROLE.test(role) ? allNames(head) : null);
      const after = near[i + 1] ?? '';
      if (names && l !== title && (i > titled || type === 'post' || type === 'thread') && (type !== 'video' || /subscribers/i.test(after) || /streamed|premiered|views/i.test(after)) && !(names.length === 1 && title.startsWith(names[0]) && type !== 'post')) put(names, 'by', names.length > 1 || type !== 'article' ? 'sure' : 'guess');
    }
    if (type === 'product') { const m = u(` by (${NAME})(?= *[|]|$)`, 'u').exec(title); if (m) put([nameOf(m[1])], 'by', 'sure'); }
  }
  if (TALK.includes(it.kind)) for (const l of body.slice(0, MOST_LINES)) for (const m of l.matchAll(u(`(?:^|[^\\p{L}])${any('(?:ask|tell|told|asked|thanks|ring|text|meet|father|mother|brother|sister|son|daughter|wife|husband|friend|nephew|niece|cousin)')},? (${CAP})(?![\\p{L}'’-]| \\p{Lu})`, 'gu'))) put([nameOf(m[1], one)], 'named', 'guess');
  // Whoever else it names: a run of capitals with something that says it is a person.
  for (const l of body.slice(0, MOST_LINES)) {
    if (out.length >= MOST_WHO) break;
    if (!TALK.includes(it.kind)) { const whole = allNames(l), role = /^([^,]+), (.+)$/.exec(l); if (whole && whole.length < 5 && l !== title && !title.startsWith(l)) put(whole, 'named', 'guess'); else if (role && ROLE.test(role[2])) put([nameOf(role[1])], 'named', 'sure'); }
    for (const m of l.matchAll(u(`(?<![\\p{L}\\p{N}'’-])${NAME}(?![\\p{L}\\p{N}])`, 'gu'))) {
      const n = nameOf(m[0], { run: true }); if (!n) continue;
      const before = l.slice(0, m.index), after = l.slice(m.index + m[0].length), called = u(`^${CALLED}\\b`).test(n);
      const cue = called || /(?:\b(?:by|with|from|to|for|ask|asked|told|and|says?|said|thanks|meet|see|cc|dear|hi|hello|mr|dr|guest|speakers?:.*|judged .*)|of|[,:(]) ?$/i.test(before) || u(`^(?:['’]s\\b| ${SAYS}\\b|, (?:the |our |a )?[a-z]|, \\p{Lu}[\\p{L} ]+$| \\()`, 'u').test(after);
      if (cue && /\p{Ll}{2}/u.test(before + after) || called) put([n], 'named', called ? 'sure' : 'guess');
    }
  }
  return out;
}

/** The person whose screen it is: marked as "you" in a call, or the one most of the mail is to. */
function selfOf(all) {
  const n = new Map(), add = (x, w) => { if (x) n.set(plainOf(x), (n.get(plainOf(x)) ?? 0) + w); };
  let mails = 0;
  for (const { it, lines } of all) {
    if (it.kind === 'mail') { mails++; for (const l of lines.slice(0, 12)) { const m = /^to: ?(.*?)(?: cc:.*)?$/i.exec(l); if (m) { for (const x of listOf(m[1], { single: true })) add(x, 1); break; } } }
    if (TALK.includes(it.kind)) for (const l of lines) { const m = u(`^(${NAME}) \\((?:[^)]*\\b)?(?:[Yy]ou|[Mm]e)\\)`).exec(l); if (m) add(nameOf(m[1]), 10); }
  }
  const [top] = [...n].sort((a, b) => b[1] - a[1]); return top && (top[1] >= 10 || (top[1] >= 3 && top[1] > mails / 3)) ? top[0] : null;
}
const same = (name, self) => { if (!self) return false; const a = plainOf(name).split(' '), b = self.split(' '); return a.join(' ') === b.join(' ') || (a.length === 1 && a[0] === b[0]) || (a.length > 1 && a.at(-1) === b.at(-1) && a[0].replace('.', '')[0] === b[0][0] && a[0].replace('.', '').length === 1); };

// ── What ────────────────────────────────────────────────────────────────────

const ENDINGS = new Map([['pdf', 'pdf'], ['xls xlsx xlsm csv tsv numbers ods', 'spreadsheet'], ['ppt pptx key odp', 'slides'], ['doc docx pages rtf odt txt md', 'document'], ['png jpg jpeg heic gif webp tif tiff bmp raw nef cr3 dng', 'image'], ['mp4 mov m4v webm avi mkv', 'video'], ['mp3 m4a wav aiff aif flac aac ogg', 'audio'],
  ['fig sketch psd ai xd afdesign blend indd svg step stl dwg', 'design'], ['js mjs cjs ts jsx tsx py rs go rb java c h cpp swift kt sh json yml yaml toml html css sql ipynb r m', 'code'], ['ics', 'event']].flatMap(([all, type]) => all.split(' ').map((e) => [e, type])));
const APPS = [[/^pages$/i, 'document'], [/^numbers$|excel/i, 'spreadsheet'], [/^keynote$|powerpoint/i, 'slides'], [/word$|^textedit$|^notes$|^bear$|^obsidian$|^ulysses$/i, 'document'], [/^xcode$|^visual studio code$|^code$|^cursor$|^zed$|^sublime text$|^nova$/i, 'code'], [/^figma$|^sketch$|illustrator|photoshop|indesign|^affinity/i, 'design'],
  [/^quicktime player$|^vlc$|^iina$|final cut/i, 'video'], [/^photos$/i, 'image'], [/^calendar$|^fantastical$/i, 'event'], [/^reminders$|^things$|^todoist$|^omnifocus$/i, 'task'], [/^maps$/i, 'map'], [/^voice memos$|garageband|logic pro/i, 'audio'], [/^books$|acrobat|^skim$/i, 'pdf']];
const SITES = [[/^(?:[a-z-]+\.)?(?:m\.)?wikipedia\.org\/wiki\//, 'article'], [/^docs\.google\.com\/spreadsheets\b/, 'spreadsheet'], [/^docs\.google\.com\/presentation\b/, 'slides'], [/^docs\.google\.com\/forms\b|^forms\.gle\/|^(?:[\w-]+\.)?(?:typeform|surveymonkey|jotform|tally)\.(?:com|so)\/./, 'form'], [/^docs\.google\.com\/document\b/, 'document'], [/^(?:music\.youtube|open\.spotify|podcasts\.apple|music\.apple|soundcloud)\.com\b/, 'audio'],
  [/^(?:youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|netflix\.com|tiktok\.com)\b/, 'video'], [/^(?:google\.[a-z.]+\/maps|maps\.(?:google|apple)\.|openstreetmap\.org)/, 'map'], [/^(?:google\.[a-z.]+\/search|bing\.com\/search|duckduckgo\.com\/?$)/, 'search'], [/^(?:arxiv\.org|(?:[\w-]+\.)?biorxiv\.org|pubmed\.|doi\.org|scholar\.google\.|jstor\.org|nature\.com\/articles)/, 'paper'],
  [/^(?:github|gitlab)\.com\/[^/]+\/[^/]+\/(?:-\/)?(?:issues|pull|discussions|merge_requests)\/\d/, 'thread'], [/^(?:github|gitlab|bitbucket)\.(?:com|org)\b|^gist\.github\.com|^npmjs\.com\b|^(?:codepen|replit|kaggle)\.(?:com|io)\b/, 'code'], [/^(?:reddit\.com\/r\/\w+\/comments|news\.ycombinator\.com|quora\.com|stackoverflow\.com\/questions)/, 'thread'], [/^(?:figma|canva|dribbble|behance)\.(?:com|net)\b/, 'design'],
  [/^(?:x|twitter|threads|instagram|facebook|linkedin|bsky)\.(?:com|net|app)\b/, 'post'], [/^(?:eventbrite|lu\.ma|luma\.com|meetup|ticketmaster|dice\.fm|ra\.co)\b/, 'event'], [/^(?:etsy|ebay)\.[a-z.]+\b|^amazon\.[a-z.]+\/(?:.*\/)?(?:dp|gp\/product)\//, 'product'], [/^calendar\.google\.com\b/, 'event'], [/^(?:drive\.google|onedrive\.live|dropbox)\.com\/?$/, 'page']];
/** What a page is, by what is on it. Each line is one reason; two make it so. */
const SHOWS = [
  ['search', [/(?:^|\/)search(?:\/|$)|[?&]q=/, 'at'], [/\bsearch results\b|^results for\b|- (?:google |bing )?search$/im, 'all'], [/^\d[\d,]* (?:results|items)$|^about [\d,]+ results|^did you mean|^sort by: relevance/im, 'text']],
  ['form', [/\/(?:forms?|apply|application|request|register|signup|survey|booking-request|questionnaire|enquiry|report)(?:\/|$)/, 'at'], [/\* ?(?:indicates required|required)|fields marked|required (?:question|field)/i, 'text'], [/^(?:submit|send request|submit application|next step|clear form|save and continue)$/im, 'text'], [/^(?:continue|0 of [\d,]+ characters|choose file|upload files?)$/im, 'text'], [/ \*$/m, 'text']],
  ['recipe', [/\/recipes?\//, 'at'], [/^(?:ingredients|method|directions|instructions)$|jump to recipe|rate this recipe/im, 'text'], [/\b(?:prep|cook)(?:ing)?(?: time)?:? ?\d|\bserves:? ?\d|\bmakes (?:about )?\d/i, 'text'], [/^\d[\d./½¼¾]* ?(?:g|kg|ml|l|tbsp|tsp|cups?|oz|lb)\b.*$/im, 'text'], [/\b(?:simmer|bake|whisk|knead|chopped|cored|stir)\b/i, 'text']],
  ['product', [/\/(?:products?|shop|item|p|store|buy|catalog(?:ue)?)\/[^/]/, 'at'], [/^(?:add to (?:cart|basket|bag|quote)|buy now|add to wish ?list)/im, 'text', 2], [/(?:[£$€]|\b(?:usd|eur|gbp|mxn) ?)\d/i, 'text'], [/\b(?:in stock|out of stock|free (?:delivery|returns)|ships (?:by|in|from)|click and collect|gift cards|lead time)\b/i, 'text']],
  ['thread', [/\/(?:t|threads?|topics?|forum|community|discussions?|questions|c)\//, 'at'], [/\bforum\b|\bthread\b/i, 'all'], [/^(?:\d+ (?:replies|answers)|reply by|replies|thread started by|asked by|join the conversation|similar threads|accepted answer|best answer)\b/im, 'text'], [/^(?:reply|watch thread|quote)\b/im, 'text']],
  ['post', [/\/(?:posts?|status|feed\/update)\//, 'at'], [/^\d[\d,.]*k? (?:likes?|reactions|thanks|shares|reposts|boosts)\b|^like comment\b/im, 'text', 2], [/^write a comment|^suggested for you/im, 'text']],
  ['event', [/\/(?:events?|whats-on|gigs|classes|performances|concerts)\/[^/]/, 'at'], [/\b(?:rsvp|tickets?(?: from)?|doors(?: open)?|book (?:now|tickets)|hosted by|register now|\d+ going|early bird|sold out)\b/i, 'text'], [/\b\d{1,2}(?:[:.]\d\d)? ?(?:am|pm)\b|\b\d\d:\d\d to \d\d:\d\d/i, 'text'], [/^(?:venue|when|where|date and time|speakers?|programme)\b/im, 'text']],
  ['paper', [/\/(?:doi|abs|articles?|full)\/.*\d/, 'at'], [/^abstract\b/im, 'text', 2], [/\b(?:volume \d+|received \d|doi:|cited by|open access|et al|peer.reviewed)\b/i, 'text']],
  ['video', [/\/(?:watch|videos?|embed)(?:\/|$)/, 'at'], [/\b[\d.,]+[km]? (?:subscribers|views)\b/i, 'text'], [/^(?:play )?\d{1,2}:\d\d \/ \d/im, 'text'], [/^(?:autoplay|chapters|play video)\b/im, 'text']],
  ['audio', [/\/(?:episodes?|podcasts?|listen)\//, 'at'], [/\bpodcast\b|\bepisode \d/i, 'all'], [/^(?:listen now|play episode|transcript)\b/im, 'text']],
  ['map', [/\/(?:maps?|directions|route)\//, 'at'], [/^(?:directions|send directions|map data)\b/im, 'text']],
  ['article', [/\/(?:blog|news|articles?|story|stories|features?|guides?|opinion|magazine|essays?|obituaries|business|journal|learn)\/[^/]/, 'at'], [/\/[a-z0-9]+(?:-[a-z0-9]+){3,}\/?$/, 'at'], [/\b\d+ min(?:ute)?s?(?: |-)read\b/i, 'text', 2], [/^(?:by|words:?|photographs by) \p{Lu}/imu, 'text'], [/^(?:published|posted|first published|(?:[a-z]+ )?(?:reporter|correspondent))\b/im, 'text'], [/^\d+ (?:hours?|days?) ago$|^\d{1,2} \p{Lu}\p{L}+ \d{4}$|^\p{Lu}\p{L}+ \d{1,2}, \d{4}$/mu, 'text'], [/^(?:share this article|listen to this article|more like this|related|read next|newsletter|obituaries)\b/im, 'text']],
];
function whatOf(it, lines) {
  if (TALK.includes(it.kind)) return { type: it.kind, format: null, state: 'sure' };
  const title = String(it.title ?? ''), web = /^https?:/i.test(it.address ?? ''), path = String(it.address ?? '').replace(/^\w+:\/\/[^/]*/, ''), text = lines.slice(0, 80).join('\n');
  const ends = [/\.([a-z0-9]{1,8})\/?$/i.exec(path), /\.([a-z][a-z0-9]{0,7})(?=$| [-–|(])/i.exec(title), web || it.address ? null : /^[^/\n]{1,60}\.([a-z][a-z0-9]{1,7})$/im.exec(lines[0] ?? '')].map((m) => m?.[1].toLowerCase()).filter((e) => ENDINGS.has(e)), format = ends[0] ?? null;
  const app = APPS.find(([r]) => r.test(it.app ?? ''))?.[1];
  if (it.kind === 'app') return app && app !== 'document' ? { type: app, format: null, state: 'sure' } : null;
  if (web) {
    const at = it.address.split(/[?#]/, 1)[0].replace(/^https?:\/\/(?:www\.|m\.)?/i, '').toLowerCase(), site = SITES.find(([r]) => r.test(at));
    if (site) return { type: site[1], format: ENDINGS.get(format) === 'pdf' || (site[1] === 'code' && ENDINGS.get(format) === 'code') ? format : null, state: 'sure' };
    if (format && ENDINGS.get(format) !== 'code' && /\.[a-z0-9]+$/i.test(path)) return { type: ENDINGS.get(format), format, state: 'sure' };
    const all = `${title}\n${text}`, votes = SHOWS.map(([type, ...why]) => ({ type, n: why.reduce((n, [r, where, w = 1]) => n + (r.test(where === 'at' ? at : where === 'all' ? all : text) ? w : 0), 0) })).sort((a, b) => b.n - a.n), [best] = votes;
    if (best.n >= 2) return { type: best.type, format: null, state: best.n >= 3 && best.n > votes[1].n ? 'sure' : 'guess' };
    return best.n && /-.*-/.test(at.replace(/^[^/]*/, '')) && best.type === 'article' ? { type: 'article', format: null, state: 'guess' } : { type: 'page', format: null, state: 'guess' };
  }
  if (/^terminal$|^iterm/i.test(it.app ?? '')) return null;
  if (format) return { type: ENDINGS.get(format), format, state: 'sure' };
  if (/^preview$/i.test(it.app ?? '')) return { type: /\bpage \d+ of \d+/i.test(`${title}\n${text}`) ? 'pdf' : 'image', format: null, state: 'guess' };
  const cooks = SHOWS.find(([t]) => t === 'recipe').slice(1).filter(([r, where]) => where === 'text' && r.test(text)).length;
  return cooks >= 2 && (app === 'document' || !app) ? { type: 'recipe', format: null, state: 'guess' } : { type: app ?? 'document', format: null, state: app ? 'sure' : 'guess' };
}

// ── Where ───────────────────────────────────────────────────────────────────

/** The thing itself, then its folders or the sections of its site, then the site: names, each with its own address. */
function whereOf(address) {
  const m = /^(https?|file):\/\/([^/?#]*)([^?#]*)/i.exec(String(address ?? '')); if (!m) return [];
  const file = m[1].toLowerCase() === 'file', host = m[2].replace(/^www\./i, '').toLowerCase(), parts = m[3].split('/').filter(Boolean), say = (s) => { let t = s; try { t = decodeURIComponent(s); } catch { /* as it is */ } return t.slice(0, 80); };
  const put = (name, at) => ({ kind: 'digital', name, address: at, id: null, state: 'sure' }), folder = file ? parts.at(-2) : null;
  const out = [put(file ? (folder ? say(folder) : 'This computer') : host, address)];
  for (const w of withinOf(address).slice(0, 4)) {
    const n = file ? w.split('/').length - 1 : w.split('/').length - 1, own = parts.slice(0, n), at = `${m[1]}://${m[2]}${own.length ? `/${own.join('/')}` : ''}${file ? '/' : ''}`;
    if (at !== address) out.push(put(own.length ? say(own.at(-1)) : host, at));
  }
  return out;
}

// ── When ────────────────────────────────────────────────────────────────────

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const CLOCK = '(?:,? (?:at )?|T| · |, )(\\d{1,2})[:.](\\d\\d)(?::\\d\\d)?(?: ?([ap]m))?', WEEKDAY = /^(?:(?:mon|tue|tues|wed|wednes|thu|thur|thurs|fri|sat|satur|sun)(?:day)?,? )/i;
const DATES = [
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MON},? (\\d{4})\\b(?:${CLOCK})?`, 'i'), (m) => [m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), m[1], m[4], m[5], m[6]]],
  [new RegExp(`\\b${MON} (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})\\b(?:${CLOCK})?`, 'i'), (m) => [m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), m[2], m[4], m[5], m[6]]],
  [new RegExp(`\\b(\\d{4})[-:/.](\\d\\d)[-:/.](\\d\\d)\\b(?:${CLOCK.replace('(?:,? (?:at )?', '(?: |,? (?:at )?')})?`), (m) => [m[1], m[2] - 1, m[3], m[4], m[5], m[6]]],
  [new RegExp(`\\b(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4})\\b(?:${CLOCK})?`), (m, o) => (o.monthFirst && m[1] <= 12 || m[2] > 12 ? [m[3], m[1] - 1, m[2], m[4], m[5], m[6]] : [m[3], m[2] - 1, m[1], m[4], m[5], m[6]])],
];
const NO_YEAR = new RegExp(`^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? )(?:(\\d{1,2})(?:st|nd|rd|th)? ${MON}|${MON} (\\d{1,2})(?:st|nd|rd|th)?)(?:${CLOCK})?$`, 'i');
const AGO = /\b(an?|\d+) (minute|min|hour|hr|day|week)s? ago\b/i, NAMED_DAY = /\b(today|yesterday)\b(?:,? (?:at )?(\d{1,2})[:.](\d\d)(?: ?([ap]m))?)?/i;
/** The first day a line names, by this computer's clock: `{at, index, text}`. `seen`: when it was on screen, for "yesterday". */
function dateIn(line, { seen = null, monthFirst = false, short = false } = {}) {
  let best = null;
  for (const [r, parts] of DATES) {
    const m = r.exec(line); if (!m || (best && best.index <= m.index)) continue;
    const [y, mo, d, h, min, half] = parts(m, { monthFirst }), hour = h === undefined ? 0 : (Number(h) % (half ? 12 : 24)) + (/p/i.test(half ?? '') ? 12 : 0), at = new Date(Number(y), Number(mo), Number(d), hour, Number(min ?? 0));
    if (at.getMonth() === Number(mo) && at.getDate() === Number(d)) best = { at: at.getTime(), index: m.index, text: m[0] };
  }
  if (best || seen === null) return best;
  // Chats leave the year out ("Thursday, 12 November", "Mon 9 Nov at 10:02"): it's the last such day before it was seen.
  const bare = short ? NO_YEAR.exec(line) : null;
  if (bare) { const [d, mo] = bare[1] ? [bare[1], bare[2]] : [bare[4], bare[3]], y = new Date(seen).getFullYear(), hour = bare[5] === undefined ? 0 : (Number(bare[5]) % (bare[7] ? 12 : 24)) + (/p/i.test(bare[7] ?? '') ? 12 : 0), on = (year) => new Date(year, MONTHS.indexOf(mo.slice(0, 3).toLowerCase()), Number(d), hour, Number(bare[6] ?? 0)); let at = on(y); if (at.getTime() > seen) at = on(y - 1); if (at.getDate() === Number(d)) return { at: at.getTime(), index: bare.index, text: bare[0] }; }
  const ago = AGO.exec(line), day = NAMED_DAY.exec(line), start = (ms) => new Date(ms).setHours(0, 0, 0, 0);
  if (ago) { const n = /^an?$/i.test(ago[1]) ? 1 : Number(ago[1]), [unit, whole] = { min: [MINUTE], hou: [60 * MINUTE], hr: [60 * MINUTE], day: [DAY, true], wee: [7 * DAY, true] }[ago[2].slice(0, 3).toLowerCase()] ?? [DAY, true]; const at = seen - n * unit; return { at: whole ? start(at) : at, index: ago.index, text: ago[0] }; }
  if (day) { const s = start(seen - (/^y/i.test(day[1]) ? DAY / 1 : 0)); return { at: day[2] ? new Date(s).setHours((Number(day[2]) % (day[4] ? 12 : 24)) + (/p/i.test(day[4] ?? '') ? 12 : 0), Number(day[3])) : s, index: day.index, text: day[0] }; }
  return null;
}
/** Words before a date that say it is when this was made, and ones that say it is something else. */
const MADE = /(?:\b(?:published|posted|written|submitted on|issued|dated|invoice date|date of (?:this )?(?:issue|agreement|report)|date created|created(?: by .+)? on|created|recorded|premiered|streamed(?: live)?(?: on)?|date\/?\s?time original|taken|taken on(?: the day)?|prepared|drawn up|filed|uploaded|report date|quote date|date|sent|opened this (?:issue|pull request) on|views)\b[^\d]{0,12}|\b(?:started|drawn up|written|created|opened|posted|asked|prepared|compiled|submitted|recorded|filmed|uploaded) by [^\d]{3,60}|\b[0-9a-f]{7} · |\[submitted on |^arxiv:\S+ (?:\[\S+\] )?)$/i;
const OTHER = /\b(?:updated|due|until|expires?|valid|period|ends?|ending|starts?|starting|from|closes?|closing|deadline|by|before|after|next|born|died|delivery|deliver(?:ed|y)?|arrives?|term|accepted|received|revised|revision|review(?:ed)?|effective|renew(?:al|s)?|on or before|scheduled|rent|event|wassail|wedding|copyright|©|to|since|est\.?|signed up|last)\b[^\d]{0,24}$/i;
const PRINT = ['article', 'recipe', 'post', 'thread', 'video', 'paper', 'audio', 'page'], DATELESS = ['event', 'task', 'form', 'product', 'search', 'map'];

function madeOf(it, lines, type, order) {
  const seen = Date.parse(it.from), o = { seen, monthFirst: order }, ok = (d) => d && d.at <= Date.parse(it.to) && d.at > Date.UTC(1900, 0), iso = (d, from) => ({ at: new Date(d.at).toISOString(), from });
  if (DATELESS.includes(type)) return null;
  const cut = TALK.includes(it.kind) ? -1 : lines.findIndex((l, i) => i > 2 && ELSEWHERE.test(l)), body = (cut < 0 ? lines : lines.slice(0, cut)).filter((l) => !isClock(l, seen));
  if (TALK.includes(it.kind)) {
    if (it.kind === 'mail' && /^(?:new message|draft not sent)$/im.test(body.join('\n'))) return null;
    const stop = body.findIndex((l) => QUOTED.test(l)), own = stop < 0 ? body : body.slice(0, stop);
    if (it.kind !== 'mail') { const last = own.filter((l) => l.length < 60 && !/\blast (?:seen|reply)\b|^(?:reminder|order|plan)/i.test(l)).map((l) => ({ l, d: dateIn(l, { ...o, short: true }) })).filter(({ l, d }) => ok(d) && l.replace(d.text, '').length < 34).at(-1); return last ? iso(last.d, 'mail') : null; }
    for (const l of own.slice(0, 14)) { const d = dateIn(l, o); if (ok(d) && !/^(?:from: ?\d|plan|when|order)/i.test(l) && l.replace(d.text, '').length < 34) return iso(d, 'mail'); const t = /^(\d{1,2}):(\d\d)(?: ?([ap]m))?(?: \(.*ago\))?$/i.exec(l); if (t) return iso({ at: new Date(seen).setHours((Number(t[1]) % (t[3] ? 12 : 24)) + (/p/i.test(t[3] ?? '') ? 12 : 0), Number(t[2]), 0, 0) }, 'mail'); }
    return null;
  }
  if (!type) return null;
  const cue = (sure) => { for (const l of body) for (const d of datesIn(l, o)) { const b = d.before; if (ok(d) && MADE.test(b) && !/\b(?:updated|due|expiry|end|start|event|delivery)\b[^\d]*$/i.test(b) && (!sure || /published/i.test(b))) return iso(d, 'page'); } return null; };
  const told = cue(true) ?? cue(false); if (told) return told;
  // A line that is only a date: under a title it is when it was written. In a table or lower down it is something else.
  const alone = (l, d) => l.replace(d.text, '').replace(WEEKDAY, '').replace(/^[\s,·|-]+|[\s,·|-]+$/g, '').replace(/^(?:at )?\d{1,2}[:.]\d\d$/, '') === '';
  const notes = /^notes$/i.test(it.app ?? '') || type === 'image';
  for (const [i, l] of body.slice(0, notes ? 6 : 12).entries()) {
    const d = dateIn(l, type === 'document' ? { ...o, seen: null } : o); if (!ok(d) || OTHER.test(l.slice(0, d.index))) continue;
    if (alone(l, d) && (PRINT.includes(type) || notes || i < 6) && (i < 8 || type === 'post') && type !== 'spreadsheet' && type !== 'code') return iso(d, 'page');
    if (i < 8 && PRINT.includes(type) && type !== 'page' && l.length < 60 && !/\d{4}.*\d{4}/.test(l.replace(d.text, ''))) return iso(d, 'page');
  }
  // "Drawn up by June Marsh, 12 November 2026", "Taken on the day, 17 October 2026"
  for (const l of body.slice(0, 5)) { const d = dateIn(l, o); if (ok(d) && !OTHER.test(l.slice(0, d.index)) && /\b(?:by|on the day)\b.*, $/i.test(l.slice(0, d.index))) return iso(d, 'page'); }
  return null;
}
/** The menu bar's own clock, read along with a window: today's day and nearly this minute, with no year. */
const datesIn = (l, o) => { const out = []; for (let rest = l, off = 0; out.length < 6;) { const d = dateIn(rest, o); if (!d) break; out.push({ ...d, index: d.index + off, before: l.slice(off, off + d.index) }); off += d.index + d.text.length; rest = l.slice(off); } return out; };
const isClock = (l, seen) => { const m = /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]* (\d{1,2}) [a-z]{3,9},? (\d{1,2})[:.](\d\d)(?: ?([ap]m))?$|^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]* [a-z]{3,9} (\d{1,2}),? (\d{1,2})[:.](\d\d)(?: ?([ap]m))?$/i.exec(l); if (!m) return false; return Number(m[1] ?? m[5]) === new Date(seen).getDate(); };

/** Days as 03/11 or 11/03: by the dates on this screen that can only be read one way, or else by this computer's language. */
function monthFirstIn(all) {
  let day = 0, month = 0;
  for (const { lines } of all) for (const l of lines) for (const m of l.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.]\d{4}\b/g)) { if (m[1] > 12 && m[2] <= 12) day++; else if (m[2] > 12 && m[1] <= 12) month++; }
  if (day !== month) return month > day;
  return new Intl.DateTimeFormat(undefined, { month: '2-digit', day: '2-digit', year: 'numeric' }).formatToParts(new Date(2026, 10, 27)).find((p) => p.type !== 'literal')?.type === 'month';
}

/**
 * The record with `five` on each thing that isn't private.
 * @param {object} record  @param {{mail?: boolean, born?: (address: string) => number | null}} [options]
 *   mail: who is in mail, messages and conversations too. born: when a file was made, from the disk.
 */
export function five(record, { mail = false, born = null } = {}) {
  const all = record.items.filter((it) => it.kind !== 'private').map((it) => ({ it, lines: (it.shown ?? it.words ?? []).slice(0, MOST_LINES).map((l) => l.slice(0, LONG)) }));
  const order = monthFirstIn(all), read = all.filter(({ it }) => mail || !TALK.includes(it.kind)), self = selfOf(read), out = new Map();
  for (const { it, lines } of all) {
    const what = whatOf(it, lines), type = what?.type ?? null, who = mail || !TALK.includes(it.kind) ? whoOf(it, lines, type).filter((w) => !same(w.name, self)) : null;
    const disk = born && it.address?.startsWith('file:') ? born(it.address) : null, made = disk ? { at: new Date(disk).toISOString(), from: 'file' } : madeOf(it, lines, type, order);
    // The last time it was really used: an edit, or a minute or more. A glance is neither.
    const used = [...it.changes.map((c) => c.until), ...it.stretches.filter((s) => s.minutes >= 1).map((s) => s.to)].sort().at(-1) ?? null;
    out.set(it.id, { ...(who && { who }), ...(what && { what }), where: whereOf(it.address), when: { made: made && made.at <= it.from ? made : null, found: it.from, engaged: used } });
  }
  // What stands after "in" or "at" is a place, and a name that is also a web address here is a firm.
  const places = new Set(), hosts = new Set();
  for (const { it, lines } of read) { const h = /^https?:\/\/(?:www\.)?([^/]+)/i.exec(it.address ?? '')?.[1]; if (h) hosts.add(h.toLowerCase().split('.').slice(0, -1).join('')); for (const l of lines) { for (const m of l.matchAll(u(`\\b(?:[Ii]n|[Aa]t|[Nn]ear|[Oo]pposite|[Ll]ocation:|[Ww]here:) (${NAME})(?![\\p{L}])`, 'gu'))) places.add(plainOf(m[1])); for (const m of l.matchAll(/@([\w.-]+)\.\w+/g)) hosts.add(m[1].toLowerCase().replace(/\W/g, '')); } }
  // A firm that signs like a person ("Nell Hart, Kestrel Studio") is told by its own address, unless it writes or is spoken to.
  const met = new Set([...out.values()].flatMap((f) => f.who ?? []).filter((w) => ['from', 'to', 'with'].includes(w.role)).map((w) => plainOf(w.name))), bare = (h) => h.replace(/\W/g, ''), sites = new Set([...hosts].map(bare));
  for (const f of out.values()) if (f.who) f.who = f.who.filter((w) => met.has(plainOf(w.name)) || !w.name.includes(' ') || !sites.has(plainOf(w.name).replace(/[^a-z0-9]/g, '')));
  // Whoever is plainly in one thing is known by name in the others: a full name again is them, a first name may be.
  const known = new Map(); for (const f of out.values()) for (const w of f.who ?? []) if (w.role !== 'named' && w.state === 'sure' && !known.has(plainOf(w.name))) known.set(plainOf(w.name), w.name);
  const firsts = new Map(); for (const n of known.values()) { const [f] = n.split(' '); if (n.includes(' ') && f.length > 2 && !/\.$/.test(f) && !u(`^${CALLED}$`).test(f)) firsts.set(f, firsts.has(f) ? null : n); else if (!n.includes(' ')) firsts.set(n, firsts.has(n) ? firsts.get(n) : n); }
  const firm = (n) => { const k = plainOf(n), j = k.replace(/[^a-z0-9]/g, ''); return places.has(k) || (j.length > 5 && [...sites].some((h) => h.includes(j))); };
  const lasts = new Set([...known.values()].filter((n) => n.includes(' ')).map((n) => plainOf(n.split(' ').at(-1)))), starts = new Set([...known.values()].filter((n) => n.includes(' ')).map((n) => plainOf(n.split(' ')[0])));
  const broken = (n) => { const w = plainOf(n).split(' '); return w.length > 1 && !known.has(plainOf(n)) && (lasts.has(w[0]) || (starts.has(w.at(-1)) && !lasts.has(w.at(-1)))); };
  for (const { it, lines } of read) {
    const five = out.get(it.id); if (five.who) five.who = five.who.filter((w) => w.role !== 'named' || w.state === 'sure' || known.has(plainOf(w.name)) || !(firm(w.name) || broken(w.name)));
    const { who } = five, text = lines.join('\n'), tokens = new Set(text.match(/[\p{L}\p{M}'’-]+/gu) ?? []); if (!who) continue;
    const has = (n) => u(`(?<![\\p{L}\\p{N}-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}-])`).test(text), there = (n) => who.some((w) => plainOf(w.name) === plainOf(n) || plainOf(w.name).startsWith(`${plainOf(n)} `));
    for (const n of known.values()) if (n.includes(' ') && tokens.has(n.split(' ')[0].replace(/\.$/, '')) && has(n)) { const w = who.find((x) => plainOf(x.name) === plainOf(n)); if (w) w.state = 'sure'; else if (!same(n, self)) who.push({ name: n, role: 'named', state: 'sure' }); }
    for (const f of firsts.keys()) if ((tokens.has(f) || tokens.has(`${f}'s`) || tokens.has(`${f}’s`)) && !there(f) && !same(f, self) && speaks(lines, f)) who.push({ name: f, role: 'named', state: 'guess' });
    out.get(it.id).who = who.slice(0, MOST_WHO).map((w) => ({ name: w.name, role: w.role, id: null, state: w.state }));
  }
  return { ...record, items: record.items.map((it) => (out.has(it.id) ? { ...it, five: out.get(it.id) } : it)) };
}
/** June who mows, and not June the month: a first name that is also a word needs a person's place in the line. */
function speaks(lines, f) {
  if (!HALF.has(f.toLowerCase()) && !['Will', 'Mark', 'Bill', 'Chase', 'Hope', 'Grace', 'Frost', 'Rich'].includes(f)) return true;
  return lines.some((l) => u(`(?:^|[^\\p{L}])${f}(?:['’]s\\b| ${SAYS}\\b|,|:|$)`, 'u').test(l) && !u(`\\d ${f}\\b|\\b${f} \\d`).test(l));
}
