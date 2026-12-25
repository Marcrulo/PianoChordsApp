import { beforeEach, describe, expect, it } from 'vitest';
import type { SearchResult } from '../src/scraper/ug';
import { addRecent, listRecents } from '../src/store/recents';
import { topVersions } from '../src/ui/searchView';

const r = (title: string, version: number, votes: number): SearchResult => ({
  url: `${title}-${version}`, title, artist: 'A', version, votes, stars: 5,
});

describe('topVersions', () => {
  it('lists up to three versions per song, most votes first, in the site order of songs', () => {
    const out = topVersions([r('X', 1, 5), r('Y', 1, 99), r('X', 2, 50), r('X', 3, 7), r('X', 4, 20)]);
    expect(out.map((v) => v.url)).toEqual(['X-2', 'X-4', 'X-3', 'Y-1']);
  });
});

describe('recents', () => {
  beforeEach(() => localStorage.clear());
  it('keeps the ten newest songs without duplicates', async () => {
    for (let i = 0; i < 12; i++) await addRecent({ url: `u${i}`, title: `T${i}`, artist: 'A' });
    await addRecent({ url: 'u5', title: 'T5', artist: 'A' });
    const urls = (await listRecents()).map((x) => x.url);
    expect(urls).toHaveLength(10);
    expect(urls.slice(0, 3)).toEqual(['u5', 'u11', 'u10']);
  });
});
