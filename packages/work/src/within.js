/**
 * The folder and the site a thing is in. Things kept together are more often than not about the same thing, so what is
 * known of one is a reason to guess the same of the one beside it. Never more than a guess.
 */
/** Sites that hold everything. A page there says nothing about the page beside it. */
const ANY_SITE = /(?:^|\.)(?:google\.[a-z.]+|youtube\.com|youtu\.be|vimeo\.com|wikipedia\.org|wikimedia\.org|bing\.com|duckduckgo\.com|kagi\.com|yahoo\.com|reddit\.com|x\.com|twitter\.com|facebook\.com|instagram\.com|linkedin\.com|pinterest\.[a-z.]+|tiktok\.com|threads\.net|bsky\.app|medium\.com|substack\.com|quora\.com|stackoverflow\.com|stackexchange\.com|ycombinator\.com|amazon\.[a-z.]+|ebay\.[a-z.]+|etsy\.com|ikea\.com|notion\.so|figma\.com|canva\.com|airtable\.com|dropbox\.com|box\.com|icloud\.com|sharepoint\.com|office\.com|live\.com|atlassian\.net|linear\.app|miro\.com|coda\.io|slack\.com|zoom\.us|chatgpt\.com|openai\.com|claude\.ai|perplexity\.ai|nytimes\.com|theguardian\.com|bbc\.(?:com|co\.uk)|cnn\.com|washingtonpost\.com|wsj\.com|bloomberg\.com|archive\.org|localhost|[\d.]+)$/i;
/** On these, two steps in are somebody's own project: github.com/owner/name. */
const OWNED = /^(?:github\.com|gitlab\.com|bitbucket\.org|codeberg\.org|huggingface\.co)$/i;
/** Parts of an address or a path that sort things by form or by date, not by subject. */
const FORM = /^(?:\d+|v?\d+(?:\.\d+)*|\d{4}-\d{2}(?:-\d{2})?|[a-z]{2}(?:-[a-z]{2})?|blogs?|news|posts?|articles?|stor(?:y|ies)|essays?|pages?|archives?|topics?|tags?|categor(?:y|ies)|products?|shop|store|items?|p|dp|collections?|docs?|help|support|guides?|learn|lessons?|courses?|tutorials?|advice|wiki|search|watch|video|videos|public|en|index|home|www|web|site|content|read|reading|features?|sections?)$/i;
/** Folders everyone has, which hold everything. */
const ANY_FOLDER = /^(?:users|\[user\]|home|documents|desktop|downloads|pictures|movies|music|library|mobile documents|com~apple~clouddocs|icloud drive|cloudstorage|dropbox|google ?drive.*|my drive|onedrive.*|volumes|applications|tmp|private|var|folders|files|misc|stuff|other|inbox|temp|untitled folder|new folder|scans|screenshots|archive|old|work|personal)$/i;
const MOST = 6;

const plain = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/**
 * Nearest first: folders, or the named sections of a site and then the site. Nothing where the address says neither, or
 * only names a place that holds everything (Downloads, a search engine, a video site).
 * @param {string | null | undefined} address
 * @returns {string[]}
 */
export function withinOf(address) {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/]*)(\/.*)?$/i.exec(String(address ?? '').slice(0, 2048)); if (!m) return [];
  const parts = (m[3] ?? '').split('/').filter(Boolean).map(plain), dirs = parts.slice(0, -1);
  if (m[1].toLowerCase() === 'file') {
    // From the first folder that is the person's own. What is above it holds everything.
    let own = 0; dirs.forEach((d, i) => { if (ANY_FOLDER.test(d) && dirs.slice(0, i).every((x, j) => j < 2 || ANY_FOLDER.test(x))) own = i + 1; });
    return dirs.map((_, i) => i).filter((i) => i >= own).reverse().slice(0, MOST).map((i) => `file/${dirs.slice(0, i + 1).join('/')}`);
  }
  if (!/^https?$/i.test(m[1])) return [];
  const host = m[2].toLowerCase().replace(/:\d+$/, '').replace(/^www\./, ''); if (!host) return [];
  if (OWNED.test(host)) return parts.length >= 2 ? [`${host}/${parts.slice(0, 2).join('/').toLowerCase()}`] : [];
  if (ANY_SITE.test(host)) return [];
  const named = dirs.map((d, i) => i).filter((i) => !FORM.test(dirs[i])).reverse().slice(0, MOST);
  return [...named.map((i) => `${host}/${dirs.slice(0, i + 1).join('/').toLowerCase()}`), host];
}

/** The names of the folders a file is in, without the ones everybody has. */
export function foldersOf(address) {
  const m = /^file:\/\/[^/]*(\/.*)$/i.exec(String(address ?? '').slice(0, 2048)); if (!m) return [];
  return m[1].split('/').filter(Boolean).slice(0, -1).map(plain).filter((d) => !ANY_FOLDER.test(d));
}
