import { searchSongs, type SearchResult } from '../scraper/ug';
import { listRecents, type Recent } from '../store/recents';
import { clear, h, icon } from './dom';
import { songHref } from './routes';

const MAX_VERSIONS = 3;

// Kept across navigations so "back" returns to the same results.
let lastQuery = '';
let lastResults: SearchResult[] | null = null;

/**
 * The most-voted versions of each song (up to `max`), as separate entries next to each other.
 * Songs keep the site's relevance order.
 */
export function topVersions(results: SearchResult[], max = MAX_VERSIONS): SearchResult[] {
  const songs = new Map<string, SearchResult[]>();
  for (const r of results) {
    const key = `${r.artist.toLowerCase()}|${r.title.toLowerCase()}`;
    const versions = songs.get(key);
    if (versions) versions.push(r);
    else songs.set(key, [r]);
  }
  return [...songs.values()].flatMap((versions) => versions.sort((a, b) => b.votes - a.votes).slice(0, max));
}

function stars(n: number): string {
  return '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));
}

function entry(song: Recent, ...meta: (Node | string)[]): HTMLElement {
  return h(
    'li',
    { class: 'result' },
    h(
      'a',
      { href: songHref(song.url), class: 'result-main' },
      h('div', { class: 'result-title' }, song.title),
      h('div', { class: 'result-sub' }, song.artist),
      meta.length ? h('div', { class: 'result-meta' }, ...meta) : null,
    ),
  );
}

function renderResults(list: HTMLElement, results: SearchResult[]): void {
  clear(list);
  if (!results.length) {
    list.append(h('p', { class: 'empty' }, 'No chord sheets found. Try the artist name too, e.g. “wonderwall oasis”.'));
    return;
  }
  for (const r of results) {
    list.append(
      entry(r, h('span', { class: 'stars' }, stars(r.stars)), ` ${r.votes.toLocaleString()} votes · version ${r.version}`),
    );
  }
}

export function searchView(root: HTMLElement): void {
  const input = h('input', {
    type: 'search',
    placeholder: 'Song or artist',
    value: lastQuery,
    enterkeyhint: 'search',
    autocomplete: 'off',
    'aria-label': 'Search songs',
  });
  const list = h('ul', { class: 'results' });
  const status = h('div', { class: 'status' });
  /** Bumped whenever the list gets new content, so slower earlier requests are ignored. */
  let request = 0;

  const showStart = async (focus: boolean) => {
    const id = ++request;
    status.textContent = '';
    clear(list);
    const recents = await listRecents();
    if (id !== request) return;
    if (recents.length) {
      list.append(h('li', { class: 'section' }, 'Recent songs'), ...recents.map((r) => entry(r)));
      return;
    }
    list.append(h('p', { class: 'empty' }, 'Search for a song to see its chords above the lyrics, voiced for piano.'));
    if (focus) input.focus();
  };

  const run = async () => {
    const q = input.value.trim();
    if (!q) return;
    const id = ++request;
    input.blur();
    lastQuery = q;
    status.textContent = 'Searching…';
    clear(list);
    try {
      const results = topVersions(await searchSongs(q));
      if (id !== request) return;
      lastResults = results;
      status.textContent = '';
      renderResults(list, results);
    } catch (e) {
      if (id === request) status.textContent = `Search failed: ${e instanceof Error ? e.message : e}`;
    }
  };

  // Emptying the search box brings the recent songs back.
  input.addEventListener('input', () => {
    if (input.value) return;
    lastQuery = '';
    lastResults = null;
    void showStart(false);
  });

  const form = h(
    'form',
    { class: 'searchbar', onsubmit: ((e: Event) => (e.preventDefault(), void run())) as EventListener },
    input,
  );
  const btn = h('button', { type: 'submit', class: 'icon-btn', 'aria-label': 'Search' });
  btn.innerHTML = icon.search;
  form.append(btn);

  root.append(h('header', { class: 'topbar' }, h('h1', {}, 'Piano Chords')), form, status, list);
  if (lastResults) renderResults(list, lastResults);
  else void showStart(true);
}
