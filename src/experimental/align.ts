// Aligns sheet lyric lines with time-synced lyrics, then places timed chords onto lyric columns.
import type { SheetLine } from '../sheet/parser';
import type { AiChord } from '../sheet/render';
import type { LrcLine } from './lrclib';
import type { ChordSegment } from './segments';

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .replace(/'/g, '')
    .split(/\s+/)
    .filter(Boolean);
}

/** Dice similarity of the word sets. */
export function similarity(a: string, b: string): number {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((w) => B.has(w) && inter++);
  return (2 * inter) / (A.size + B.size);
}

export interface SheetLyric {
  index: number;
  text: string;
}

export function sheetLyrics(lines: SheetLine[]): SheetLyric[] {
  const out: SheetLyric[] = [];
  lines.forEach((l, index) => {
    if (l.kind === 'pair') out.push({ index, text: l.lyric });
    else if (l.kind === 'lyric') out.push({ index, text: l.text });
  });
  return out;
}

/**
 * Order-preserving alignment (weighted LCS) of sheet lyric lines to LRC lines.
 * Returns sheet line index -> LRC line index.
 */
export function alignLines(sheet: SheetLyric[], lrc: LrcLine[], threshold = 0.5): Map<number, number> {
  const n = sheet.length;
  const m = lrc.length;
  const score: Float64Array[] = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const sim = (i: number, j: number) => similarity(sheet[i].text, lrc[j].text);
  const simCache: number[][] = Array.from({ length: n }, () => new Array<number>(m).fill(-1));
  const getSim = (i: number, j: number) => (simCache[i][j] >= 0 ? simCache[i][j] : (simCache[i][j] = sim(i, j)));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let best = Math.max(score[i - 1][j], score[i][j - 1]);
      const s = getSim(i - 1, j - 1);
      if (s >= threshold) best = Math.max(best, score[i - 1][j - 1] + s);
      score[i][j] = best;
    }
  }
  const map = new Map<number, number>();
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const s = getSim(i - 1, j - 1);
    if (s >= threshold && Math.abs(score[i][j] - (score[i - 1][j - 1] + s)) < 1e-9) {
      map.set(sheet[i - 1].index, j - 1);
      i--;
      j--;
    } else if (score[i - 1][j] >= score[i][j - 1]) i--;
    else j--;
  }
  return map;
}

/** Start columns of words in a lyric. */
function wordStarts(lyric: string): number[] {
  const starts: number[] = [];
  for (const m of lyric.matchAll(/\S+/g)) starts.push(m.index!);
  return starts.length ? starts : [0];
}

/**
 * Place chord segments that sound during [start, end) onto a lyric line, assuming the
 * syllables are spread evenly over that time. Columns snap to word starts.
 */
export function placeChords(lyric: string, start: number, end: number, segs: ChordSegment[]): AiChord[] {
  const span = Math.max(end - start, 0.5);
  const starts = wordStarts(lyric);
  const L = Math.max(lyric.length, 1);
  const byCol = new Map<number, { name: string; weight: number }>();
  for (const s of segs) {
    if (s.end <= start || s.start >= end) continue;
    const t = Math.max(s.start, start);
    const raw = ((t - start) / span) * L;
    const col = starts.reduce((best, c) => (Math.abs(c - raw) < Math.abs(best - raw) ? c : best), starts[0]);
    const weight = Math.min(s.end, end) - t;
    const prev = byCol.get(col);
    if (!prev || weight > prev.weight) byCol.set(col, { name: s.chord, weight });
  }
  const out = [...byCol.entries()].sort((a, b) => a[0] - b[0]).map(([col, v]) => ({ col, name: v.name }));
  // Drop repeats of the same chord on consecutive words.
  return out.filter((c, i) => i === 0 || c.name !== out[i - 1].name);
}

export interface Alignment {
  /** Sheet line index -> placed AI chords. */
  chords: Map<number, AiChord[]>;
  matchedLines: number;
  totalLyricLines: number;
}

/** Sung time for a line when the next timestamp is far away (instrumental gap). */
const SEC_PER_CHAR = 0.12;

export function alignChords(lines: SheetLine[], lrc: LrcLine[], segs: ChordSegment[]): Alignment {
  const lyr = sheetLyrics(lines);
  const timed = lrc.filter((l) => l.text !== '');
  const map = alignLines(lyr, timed);
  const chords = new Map<number, AiChord[]>();
  for (const { index, text } of lyr) {
    const j = map.get(index);
    if (j === undefined) continue;
    const start = timed[j].time;
    const nextAny = lrc.find((l) => l.time > start);
    const end = Math.min(nextAny?.time ?? start + 8, start + Math.max(3, text.length * SEC_PER_CHAR));
    const placed = placeChords(text, start, end, segs);
    if (placed.length) chords.set(index, placed);
  }
  return { chords, matchedLines: map.size, totalLyricLines: lyr.length };
}
