import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLrc } from '../src/experimental/lrclib';
import { alignChords, alignLines, placeChords, sheetLyrics, similarity } from '../src/experimental/align';
import { compare } from '../src/experimental/compare';
import { framesToSegments, respell, type ChordSegment } from '../src/experimental/segments';
import { parseSheet } from '../src/sheet/parser';
import { parseTabHtml } from '../src/scraper/ug';
import { transposeName } from '../src/music/chord';

const lrcJson = JSON.parse(readFileSync('test/fixtures/lrclib_let_it_be.json', 'utf8'));
const lrc = parseLrc(lrcJson.syncedLyrics);
const lines = parseSheet(parseTabHtml(readFileSync('test/fixtures/tab_let_it_be.html', 'utf8'), 'x').content);

describe('parseLrc', () => {
  it('parses timestamps', () => {
    expect(lrc[0]).toEqual({ time: 12.67, text: 'When I find myself in times of trouble' });
    expect(lrc.length).toBeGreaterThan(20);
  });
  it('handles multiple stamps and sorts', () => {
    expect(parseLrc('[00:10.00][00:30.00] la\n[00:20.00] di')).toEqual([
      { time: 10, text: 'la' },
      { time: 20, text: 'di' },
      { time: 30, text: 'la' },
    ]);
  });
});

describe('alignment', () => {
  it('scores similar lines', () => {
    expect(similarity('Speaking words of wisdom, let it be', 'speaking words of wisdom let it be')).toBe(1);
    expect(similarity('Let it be', 'Mother Mary comes to me')).toBe(0);
  });

  it('matches most sheet lyric lines to LRC lines in order', () => {
    const lyr = sheetLyrics(lines);
    const map = alignLines(lyr, lrc);
    const first = lyr.find((l) => l.text.startsWith('When I find myself'))!;
    expect(map.get(first.index)).toBe(0);
    // Order-preserving: LRC indices increase with sheet line index.
    const inSheetOrder = [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, j]) => j);
    for (let k = 1; k < inSheetOrder.length; k++) expect(inSheetOrder[k]).toBeGreaterThan(inSheetOrder[k - 1]);
    expect(map.size).toBeGreaterThan(lyr.length * 0.5);
  });

  it('places timed chords on word starts', () => {
    const segs: ChordSegment[] = [
      { start: 12, end: 14, chord: 'C', strength: 1 },
      { start: 14, end: 15.5, chord: 'G', strength: 1 },
      { start: 15.5, end: 16.5, chord: 'Am', strength: 1 },
      { start: 16.5, end: 17.5, chord: 'F', strength: 1 },
    ];
    expect(placeChords('When I find myself in times of trouble', 12.67, 17.17, segs)).toEqual([
      { col: 0, name: 'C' },
      { col: 12, name: 'G' },
      { col: 22, name: 'Am' },
      { col: 31, name: 'F' },
    ]);
  });

  it('builds per-line AI chords for the song', () => {
    const segs: ChordSegment[] = [{ start: 0, end: 300, chord: 'C', strength: 1 }];
    const a = alignChords(lines, lrc, segs);
    expect(a.matchedLines).toBeGreaterThan(10);
    expect(a.chords.size).toBe(a.matchedLines);
  });
});

describe('segments', () => {
  it('respells sharps', () => {
    expect(respell('A#m')).toBe('Bbm');
    expect(respell('C#')).toBe('C#');
  });
  it('merges frames and drops blips', () => {
    const labels = ['C', 'C', 'C', 'C', 'C', 'G', 'C', 'C', 'Am', 'Am', 'Am', 'Am', 'Am', 'Am'];
    const segs = framesToSegments(labels, labels.map(() => 1), 0.1, 0.25);
    expect(segs.map((s) => s.chord)).toEqual(['C', 'Am']);
    expect(segs[1].start).toBeCloseTo(0.8);
    expect(segs[1].end).toBeCloseTo(1.4);
  });
});

describe('compare', () => {
  // Fake "audio": every sheet chord, transposed +2, one second each.
  const segs: ChordSegment[] = [];
  let t = 0;
  for (const l of lines) {
    if (l.kind !== 'pair' && l.kind !== 'chords') continue;
    for (const tok of l.tokens) if (tok.chord) segs.push({ start: t, end: ++t, chord: transposeName(tok.text, 2), strength: 1 });
  }

  it('finds the transposition', () => {
    const c = compare(lines, segs, new Map());
    expect(c.bestShift).toBe(2);
    expect(c.histogramScore).toBeGreaterThan(0.95);
    expect(c.lineAgreement).toBeNull();
  });

  it('computes per-line agreement', () => {
    const idx = lines.findIndex((l) => l.kind === 'pair' && l.lyric.startsWith('When I find myself'));
    const ai = new Map([[idx, [{ col: 0, name: 'D' }, { col: 12, name: 'A' }, { col: 22, name: 'Bm' }]]]);
    const c = compare(lines, segs, ai);
    expect(c.perLine.get(idx)).toBeCloseTo(3 / 4);
    expect(c.lineAgreement).toBeCloseTo(3 / 4);
  });
});
