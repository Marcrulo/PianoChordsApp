import { searchSongs, type SearchResult } from '../scraper/ug';
import { clear, h, icon } from './dom';
import { songHref } from './routes';

interface Group {
  title: string;
  artist: string;
  versions: SearchResult[];
}

// Kept across navigations so "back" returns to the same results.
let lastQuery = '';
let lastGroups: Group[] | null = null;

function group(results: SearchResult[]): Group[] {
  const map = new Map<string, Group>();
  for (const r of results) {
    const key = `${r.artist.toLowerCase()}|${r.title.toLowerCase()}`;
    let g = map.get(key);
    if (!g) map.set(key, (g = { title: r.title, artist: r.artist, versions: [] }));
    g.versions.push(r);
  }
  // Songs keep the site's relevance order; versions of a song are ranked by votes.
  const groups = [...map.values()];
  for (const g of groups) g.versions.sort((a, b) => b.votes - a.votes);
  return groups;
}

function stars(n: number): string {
  return '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));
}

function renderGroups(list: HTMLElement, groups: Group[]): void {
  clear(list);
  if (!groups.length) {
    list.append(h('p', { class: 'empty' }, 'No chord sheets found. Try the artist name too, e.g. “wonderwall oasis”.'));
    return;
  }
  for (const g of groups) {
    const best = g.versions[0];
    const others = g.versions.slice(1);
    list.append(
      h(
        'li',
        { class: 'result' },
        h(
          'a',
          { href: songHref(best.url), class: 'result-main' },
          h('div', { class: 'result-title' }, g.title),
          h('div', { class: 'result-sub' }, g.artist),
          h('div', { class: 'result-meta' }, h('span', { class: 'stars' }, stars(best.stars)), ` ${best.votes.toLocaleString()} votes`),
        ),
        others.length
          ? h(
              'div',
              { class: 'versions' },
              ...others.map((v) => h('a', { class: 'chip', href: songHref(v.url) }, `ver ${v.version} · ${v.votes}`)),
            )
          : null,
      ),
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

  const run = async () => {
    const q = input.value.trim();
    if (!q) return;
    input.blur();
    lastQuery = q;
    status.textContent = 'Searching…';
    clear(list);
    try {
      lastGroups = group(await searchSongs(q));
      status.textContent = '';
      renderGroups(list, lastGroups);
    } catch (e) {
      status.textContent = `Search failed: ${e instanceof Error ? e.message : e}`;
    }
  };

  const form = h(
    'form',
    { class: 'searchbar', onsubmit: ((e: Event) => (e.preventDefault(), void run())) as EventListener },
    input,
  );
  const btn = h('button', { type: 'submit', class: 'icon-btn', 'aria-label': 'Search' });
  btn.innerHTML = icon.search;
  form.append(btn);

  root.append(h('header', { class: 'topbar' }, h('h1', {}, 'Piano Chords')), form, status, list);
  if (lastGroups) renderGroups(list, lastGroups);
  else {
    list.append(h('p', { class: 'empty' }, 'Search for a song to see its chords above the lyrics, voiced for piano.'));
    setTimeout(() => input.focus(), 50);
  }
}
