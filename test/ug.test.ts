import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { looksLikeSearchPage, parseSearchHtml, parseTabHtml } from '../src/scraper/ug';

describe('parseSearchHtml', () => {
  const results = parseSearchHtml(readFileSync('test/fixtures/search_let_it_be.html', 'utf8'));
  it('keeps only chord results, in page order', () => {
    expect(results.length).toBeGreaterThan(3);
    expect(results.every((r) => r.url.includes('-chords-'))).toBe(true);
    expect(results[0].title).toBe('Let It Be');
  });
  it('extracts title, artist and version', () => {
    const r = results.find((x) => x.url.endsWith('let-it-be-chords-1089764'))!;
    expect(r).toMatchObject({ title: 'Let It Be', artist: 'The Beatles', version: 7 });
    expect(r.votes).toBeGreaterThan(0);
  });
});

describe('parseTabHtml', () => {
  it('reads the sheet and metadata', () => {
    const s = parseTabHtml(readFileSync('test/fixtures/tab_let_it_be.html', 'utf8'), 'x');
    expect(s.content.startsWith('Let It Be chords')).toBe(true);
    expect(s).toMatchObject({ title: 'Let It Be', artist: 'The Beatles', key: 'C' });
    expect(s.url).toContain('let-it-be-chords-1089764');
  });
  it('throws on pages without song data', () => {
    expect(() => parseTabHtml('<html></html>', 'x')).toThrow();
  });
});

describe('looksLikeSearchPage', () => {
  it('accepts result and no-result pages, rejects others', () => {
    expect(looksLikeSearchPage(readFileSync('test/fixtures/search_let_it_be.html', 'utf8'))).toBe(true);
    expect(looksLikeSearchPage(readFileSync('test/fixtures/search_no_results.html', 'utf8'))).toBe(true);
    expect(parseSearchHtml(readFileSync('test/fixtures/search_no_results.html', 'utf8'))).toEqual([]);
    expect(looksLikeSearchPage('<html><body>Access denied</body></html>')).toBe(false);
  });
});
