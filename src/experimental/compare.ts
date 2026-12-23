// Compares the sheet's chords with the model's (major/minor) chords.
import { parseChord, reduceChord, type ReducedChord } from '../music/chord';
import type { SheetLine } from '../sheet/parser';
import type { AiChord } from '../sheet/render';
import type { ChordSegment } from './segments';

export interface Comparison {
  /** Semitones to add to the sheet's chords to best match the audio (-5..6). */
  bestShift: number;
  /** Cosine similarity (0-1) of the chord histograms at bestShift. */
  histogramScore: number;
  /** Share of sheet chords (on aligned lines) that the model also hears on that line, at bestShift. */
  lineAgreement: number | null;
  comparedLines: number;
  /** Per sheet line index: agreement 0-1. */
  perLine: Map<number, number>;
}

const reduce = (name: string): ReducedChord | null => {
  const c = parseChord(name);
  return c ? reduceChord(c) : null;
};
const bin = (r: ReducedChord, shift = 0): number => ((r.root + shift + 12) % 12) + (r.minor ? 12 : 0);

function sheetHistogram(lines: SheetLine[]): number[] {
  const h = new Array<number>(24).fill(0);
  for (const l of lines) {
    if (l.kind !== 'pair' && l.kind !== 'chords') continue;
    for (const t of l.tokens) {
      const r = t.chord ? reduce(t.text) : null;
      if (r) h[bin(r)] += 1;
    }
  }
  return h;
}

function audioHistogram(segs: ChordSegment[]): number[] {
  const h = new Array<number>(24).fill(0);
  for (const s of segs) {
    const r = reduce(s.chord);
    if (r) h[bin(r)] += s.end - s.start;
  }
  return h;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function shiftHistogram(h: number[], k: number): number[] {
  const out = new Array<number>(24).fill(0);
  for (let i = 0; i < 24; i++) {
    const minor = i >= 12 ? 12 : 0;
    out[((i % 12) + k + 12) % 12 + minor] = h[i];
  }
  return out;
}

export function compare(lines: SheetLine[], segs: ChordSegment[], ai: Map<number, AiChord[]>): Comparison {
  const sh = sheetHistogram(lines);
  const ah = audioHistogram(segs);
  let bestShift = 0;
  let histogramScore = -1;
  for (let k = -5; k <= 6; k++) {
    const s = cosine(shiftHistogram(sh, k), ah);
    if (s > histogramScore + 1e-9) {
      histogramScore = s;
      bestShift = k;
    }
  }

  const perLine = new Map<number, number>();
  let hit = 0;
  let total = 0;
  ai.forEach((aiChords, index) => {
    const line = lines[index];
    if (line?.kind !== 'pair') return;
    const sheet = line.tokens.filter((t) => t.chord).map((t) => reduce(t.text)).filter((r): r is ReducedChord => !!r);
    if (!sheet.length) return;
    const heard = new Set(aiChords.map((a) => reduce(a.name)).filter((r): r is ReducedChord => !!r).map((r) => bin(r)));
    const uniq = [...new Set(sheet.map((r) => bin(r, bestShift)))];
    const lineHits = uniq.filter((b) => heard.has(b)).length;
    perLine.set(index, lineHits / uniq.length);
    hit += lineHits;
    total += uniq.length;
  });

  return {
    bestShift,
    histogramScore: Math.max(0, histogramScore),
    lineAgreement: total ? hit / total : null,
    comparedLines: perLine.size,
    perLine,
  };
}
