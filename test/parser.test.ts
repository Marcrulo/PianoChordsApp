import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSheet, distinctChords, tokenizeLine } from '../src/sheet/parser';
import { parseTabHtml } from '../src/scraper/ug';

const song = parseTabHtml(readFileSync('test/fixtures/tab_let_it_be.html', 'utf8'), 'x');
const lines = parseSheet(song.content);

describe('tokenizeLine', () => {
  it('computes visual columns without markup', () => {
    const r = tokenizeLine('       [ch]C[/ch]              [ch]G[/ch]');
    expect(r.tokens).toEqual([
      { text: 'C', col: 7, chord: true },
      { text: 'G', col: 22, chord: true },
    ]);
  });
});

describe('parseSheet (Let It Be fixture)', () => {
  it('finds sections', () => {
    const sections = lines.filter((l) => l.kind === 'section').map((l) => (l as { name: string }).name);
    expect(sections.slice(0, 2)).toEqual(['Intro', 'Verse 1']);
  });

  it('pairs chords with the lyric below', () => {
    const pair = lines.find((l) => l.kind === 'pair' && l.lyric.startsWith('When I find myself'));
    expect(pair).toBeDefined();
    if (pair?.kind !== 'pair') throw new Error();
    expect(pair.tokens.map((t) => t.text)).toEqual(['C', 'G', 'Am', 'F']);
    // "When I find myself": C sits over "find" (col 7).
    expect(pair.tokens[0].col).toBe(7);
    expect(pair.lyric.slice(pair.tokens[0].col, pair.tokens[0].col + 4)).toBe('find');
  });

  it('keeps chord-only rows', () => {
    const intro = lines.find((l) => l.kind === 'chords');
    expect(intro?.kind === 'chords' && intro.tokens.map((t) => t.text).slice(0, 4)).toEqual(['C', 'G', 'Am', 'F']);
  });

  it('lists distinct chords', () => {
    expect(distinctChords(lines)).toEqual(expect.arrayContaining(['C', 'G', 'Am', 'F', 'Dm']));
  });
});
