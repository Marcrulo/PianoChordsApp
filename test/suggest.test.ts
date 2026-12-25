import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeQuery, parseSearchHtml, smartSearch, suggest } from '../src/scraper/ug';

const item = (title: string, artist: string, type: string) =>
  `<article class="ugm-list--link"><a class="js-link-song" href="u/${title}">${title}</a>
   <div class="ugm-list--type"> ${type} </div><div class="ugm-list--footer"><a>${artist}</a></div></article>`;

const asked: string[] = [];
beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    if (url.endsWith('/suggestions/e/enter.js'))
      return new Response('{"suggestions":["enter sandman","enter shikari","entertainer","enter"]}');
    if (url.includes('value=enter%20sandman')) return new Response(item('Enter Sandman', 'Metallica', 'Chords'));
    if (url.includes('search.php')) return new Response(item('Liv Efter Liv', 'Lars Lilholt Band', 'CRD'));
    return new Response('', { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('search', () => {
  it('accepts both chord labels but not Pro tabs', () => {
    const html = item('A', 'x', 'CRD') + item('B', 'x', 'Chords') + item('C', 'x', 'CRD PRO') + item('D', 'x', 'TAB');
    expect(parseSearchHtml(html).map((r) => r.title)).toEqual(['A', 'B']);
  });
  it('normalizes like the suggestion lists', () => {
    expect(normalizeQuery(" Don’t  Stop, Beyoncé! ")).toBe('dont stop beyonce');
  });
  it('narrows the five-letter list to what was typed', async () => {
    expect(await suggest('Enter S')).toEqual(['enter sandman', 'enter shikari']);
    expect(await suggest('zzz')).toEqual([]);
  });
  it('completes an unfinished title when nothing matches it', async () => {
    const r = await smartSearch('Enter Sand');
    expect(r.query).toBe('enter sandman');
    expect(r.results[0].artist).toBe('Metallica');
  });
  it('keeps the typed query when results fit it', async () => {
    expect((await smartSearch('efter liv')).query).toBe('efter liv');
    expect(asked).toHaveLength(1);
  });
  it('keeps the original results when there is no completion', async () => {
    expect(await smartSearch('qqq www')).toMatchObject({ query: 'qqq www', results: [{ title: 'Liv Efter Liv' }] });
  });
});
