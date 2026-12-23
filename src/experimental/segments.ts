// Turns frame-wise chord labels into smoothed, timed chord segments.
import { formatChord, noteName, parseChord } from '../music/chord';

export interface ChordSegment {
  start: number;
  end: number;
  chord: string;
  strength: number;
}

/** Essentia spells everything with sharps ("A#m"); use the app's default spelling ("Bbm"). */
export function respell(label: string): string {
  const c = parseChord(label);
  if (!c) return label;
  return formatChord({ ...c, rootName: noteName(c.root) });
}

export function framesToSegments(labels: string[], strengths: number[], hopSec: number, minDur = 0.5): ChordSegment[] {
  let segs: ChordSegment[] = [];
  labels.forEach((label, i) => {
    const chord = respell(label);
    const last = segs[segs.length - 1];
    if (last && last.chord === chord) {
      last.end = (i + 1) * hopSec;
      last.strength = Math.max(last.strength, strengths[i] ?? 0);
    } else {
      segs.push({ start: i * hopSec, end: (i + 1) * hopSec, chord, strength: strengths[i] ?? 0 });
    }
  });
  // Absorb short blips into the previous segment (or the next one at the start), then re-merge.
  for (let changed = true; changed; ) {
    changed = false;
    const out: ChordSegment[] = [];
    for (const s of segs) {
      const prev = out[out.length - 1];
      if (prev && (s.end - s.start < minDur || prev.chord === s.chord)) {
        prev.end = s.end;
        changed ||= prev.chord !== s.chord;
      } else out.push({ ...s });
    }
    if (out.length > 1 && out[0].end - out[0].start < minDur) {
      out[1].start = out[0].start;
      out.shift();
      changed = true;
    }
    segs = out;
  }
  return segs;
}
