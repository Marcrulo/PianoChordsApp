// Scraper for the public web version of ultimate-guitar.com.
// All selectors and JSON paths live here so a markup change only touches this file.
import { getText, HttpError } from '../net/http';

const SEARCH_URL = 'https://www.ultimate-guitar.com/search.php';
/** Suggestion lists, one static file per first (up to) five characters: /e/enter.js, /l/let_i.js */
const SUGGEST_URL = 'https://www.ultimate-guitar.com/static/article/suggestions';
const SUGGEST_KEY_LENGTH = 5;
/** Site-side search filter for "Chords" tabs. */
const TYPE_CHORDS = '300';

export interface SearchResult {
  url: string;
  title: string;
  artist: string;
  version: number;
  votes: number;
  stars: number;
}

export interface Song {
  url: string;
  title: string;
  artist: string;
  /** Raw sheet markup ([ch], [tab], [Verse]...). */
  content: string;
  key?: string;
  capo?: number;
  version?: number;
}

function parseHtml(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

/** Parse the mobile search results page, in the site's relevance order. Only plain chords results are kept; the
 * site labels them "CRD" or "Chords" depending on the page variant it serves. */
export function parseSearchHtml(html: string): SearchResult[] {
  const doc = parseHtml(html);
  const results: SearchResult[] = [];
  doc.querySelectorAll('article.ugm-list--link').forEach((el) => {
    const type = clean(el.querySelector('.ugm-list--type')?.textContent);
    if (type !== 'CRD' && type !== 'Chords') return;
    const link = el.querySelector<HTMLAnchorElement>('a.js-link-song');
    const href = link?.getAttribute('href');
    if (!link || !href) return;
    const rawTitle = clean(link.textContent);
    const ver = /\(ver\s*(\d+)\)\s*$/i.exec(rawTitle);
    results.push({
      url: href,
      title: rawTitle.replace(/\s*\(ver\s*\d+\)\s*$/i, ''),
      artist: clean(el.querySelector('.ugm-list--footer a')?.textContent),
      version: ver ? Number(ver[1]) : 1,
      votes: Number(clean(el.querySelector('.ig-list--rating')?.textContent).replace(/\D/g, '')) || 0,
      stars: el.querySelectorAll('.ugm-icon__star.active').length,
    });
  });
  return results;
}

/** Depth-first search for the first object that has `key`. */
function findKey(obj: unknown, key: string, depth = 0): unknown {
  if (!obj || typeof obj !== 'object' || depth > 12) return undefined;
  if (key in (obj as Record<string, unknown>)) return (obj as Record<string, unknown>)[key];
  for (const v of Object.values(obj as Record<string, unknown>)) {
    const found = findKey(v, key, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

interface TabJson {
  song_name?: string;
  artist_name?: string;
  version?: number;
  tonality_name?: string;
  tab_url?: string;
}

/** Parse a tab page: the sheet is in the JSON embedded in div.js-store[data-content]. */
export function parseTabHtml(html: string, url: string): Song {
  const doc = parseHtml(html);
  const raw = doc.querySelector('.js-store')?.getAttribute('data-content');
  if (!raw) throw new Error('Song data not found on page (markup changed?)');
  const store = JSON.parse(raw) as unknown;
  const data = (store as { store?: { page?: { data?: Record<string, unknown> } } }).store?.page?.data;

  const wiki = ((data?.tab_view as Record<string, unknown> | undefined)?.wiki_tab ??
    findKey(store, 'wiki_tab')) as { content?: string } | undefined;
  if (!wiki?.content) throw new Error('This tab has no text content (it may be a Pro/official tab)');

  const tab = (data?.tab ?? findKey(store, 'tab') ?? {}) as TabJson;
  const meta = ((data?.tab_view as Record<string, unknown> | undefined)?.meta ?? {}) as {
    capo?: number;
    tonality?: string;
  };
  return {
    url: tab.tab_url ?? url,
    title: tab.song_name ?? clean(doc.querySelector('h1')?.textContent),
    artist: tab.artist_name ?? '',
    content: wiki.content,
    key: tab.tonality_name || meta.tonality || undefined,
    capo: meta.capo || undefined,
    version: tab.version,
  };
}

/** True when a search page has a result list (possibly with no plain-chords entries). */
export function looksLikeSearchPage(html: string): boolean {
  return html.includes('ugm-list--link') || /returned no results/i.test(html);
}

export async function searchSongs(query: string): Promise<SearchResult[]> {
  const url = `${SEARCH_URL}?search_type=title&type=${TYPE_CHORDS}&value=${encodeURIComponent(query.trim())}`;
  for (let attempt = 0; ; attempt++) {
    let html: string;
    try {
      html = await getText(url);
    } catch (e) {
      // The site answers "no results" with HTTP 404.
      if (e instanceof HttpError && e.status === 404) return [];
      throw e;
    }
    if (looksLikeSearchPage(html)) return parseSearchHtml(html);
    if (attempt >= 1) throw new Error('The site returned an unexpected page (rate limited?). Try again in a moment.');
    await new Promise((r) => setTimeout(r, 800));
  }
}

/** Lower case, no accents or apostrophes, other punctuation as single spaces (the form suggestions use). */
export function normalizeQuery(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\p{M}'’`]/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const suggestCache = new Map<string, string[]>();

/** Popular searches that start with what was typed, most popular first. */
export async function suggest(typed: string): Promise<string[]> {
  const q = normalizeQuery(typed);
  if (!q) return [];
  const key = q.slice(0, SUGGEST_KEY_LENGTH).trim().replace(/ /g, '_');
  let all = suggestCache.get(key);
  if (!all) {
    try {
      const url = `${SUGGEST_URL}/${encodeURIComponent(key[0])}/${encodeURIComponent(key)}.js`;
      all = (JSON.parse(await getText(url)) as { suggestions?: string[] }).suggestions ?? [];
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 404)) throw e;
      all = []; // no list for these letters
    }
    suggestCache.set(key, all);
  }
  return all.filter((s) => normalizeQuery(s).startsWith(q));
}

/** True if every typed word starts a word of the result's title or artist. */
function matches(r: SearchResult, query: string): boolean {
  const words = normalizeQuery(`${r.title} ${r.artist}`).split(' ');
  return normalizeQuery(query)
    .split(' ')
    .every((q) => words.some((w) => w.startsWith(q)));
}

/**
 * Search that copes with unfinished words. The site only matches whole words ("enter sand" never finds
 * "Enter Sandman"), so when nothing fits what was typed, the most popular completion is searched instead.
 * `query` is the text the results are for.
 */
export async function smartSearch(typed: string): Promise<{ query: string; results: SearchResult[] }> {
  const results = await searchSongs(typed);
  if (results.some((r) => matches(r, typed))) return { query: typed, results };
  const completions = await suggest(typed).catch(() => []);
  const best = completions.find((s) => normalizeQuery(s) !== normalizeQuery(typed));
  if (best) {
    const completed = await searchSongs(best);
    if (completed.length) return { query: best, results: completed };
  }
  return { query: typed, results };
}

export async function fetchSong(url: string): Promise<Song> {
  return parseTabHtml(await getText(url), url);
}
