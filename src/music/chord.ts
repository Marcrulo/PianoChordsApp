// Chord-name parsing, note spelling, and transposition.

export const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** Common pop/jazz spelling for a root with no other preference. */
const DEFAULT_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export interface Chord {
  /** Pitch class 0-11 of the root. */
  root: number;
  /** Root as written, e.g. "Bb". */
  rootName: string;
  /** Everything between the root and the slash, as written (e.g. "m7b5"). */
  suffix: string;
  /** Pitch class of the slash bass, if any. */
  bass?: number;
  bassName?: string;
  /** Semitone intervals above the root (0 first, ascending, may exceed 12). */
  intervals: number[];
  /** false when the suffix was not fully understood and intervals fell back to a triad. */
  understood: boolean;
}

const CHORD_RE = /^([A-G])([#b♯♭]?)([^/]*?)(?:\/([A-G])([#b♯♭]?))?$/;

function accidental(a: string): number {
  return a === '#' || a === '♯' ? 1 : a === 'b' || a === '♭' ? -1 : 0;
}

function pc(letter: string, acc: string): number {
  return (LETTER_PC[letter] + accidental(acc) + 12) % 12;
}

function normAcc(a: string): string {
  return a === '♯' ? '#' : a === '♭' ? 'b' : a;
}

/** Parse a chord symbol. Returns null for things that are not chords (e.g. "N.C.", "x2"). */
export function parseChord(name: string): Chord | null {
  const m = CHORD_RE.exec(name.trim());
  if (!m) return null;
  const [, letter, acc, suffix, bassLetter, bassAcc] = m;
  const parsed = suffixIntervals(suffix);
  const chord: Chord = {
    root: pc(letter, acc),
    rootName: letter + normAcc(acc),
    suffix,
    intervals: parsed ?? [0, 4, 7],
    understood: parsed !== null,
  };
  if (bassLetter) {
    chord.bass = pc(bassLetter, bassAcc ?? '');
    chord.bassName = bassLetter + normAcc(bassAcc ?? '');
  }
  return chord;
}

/** Interval set for a chord suffix, or null if unrecognised. */
export function suffixIntervals(suffix: string): number[] | null {
  let rest = suffix.replace(/[()\s]/g, '');
  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(rest);
    if (m) rest = rest.slice(m[0].length);
    return m;
  };

  let third: number | null = 4;
  let fifth: number | null = 7;
  let seventh: number | null = null;
  const extra = new Set<number>();
  let m: RegExpExecArray | null;

  // Triad quality.
  if (take(/^(dim|°|o)/)) {
    third = 3;
    fifth = 6;
    if (take(/^7/)) seventh = 9;
  } else if (take(/^ø7?/)) {
    third = 3;
    fifth = 6;
    seventh = 10;
  } else if (take(/^(aug|\+)/)) {
    fifth = 8;
  } else if (take(/^(min|mi|m(?!aj|a)|-)/)) {
    third = 3;
  }

  // Sevenths and extensions.
  if (seventh === null) {
    if ((m = take(/^(maj|Maj|MAJ|ma|M|Δ|△)(7|9|11|13)?/))) {
      const n = m[2];
      if (n || m[1] === 'Δ' || m[1] === '△') {
        seventh = 11;
        addExtensions(extra, n);
      }
    } else if ((m = take(/^(7|9|11|13)/))) {
      seventh = 10;
      addExtensions(extra, m[1]);
    } else if (take(/^6\/?9/)) {
      extra.add(9).add(14);
    } else if (take(/^6/)) {
      extra.add(9);
    } else if (take(/^5/)) {
      third = null;
    } else if (take(/^2(?!\d)/)) {
      third = null;
      extra.add(2);
    } else if (take(/^4(?!\d)/)) {
      third = null;
      extra.add(5);
    }
  }

  // Modifiers, in any order.
  while (rest.length > 0) {
    if (take(/^sus2/)) {
      third = null;
      extra.add(2);
    } else if (take(/^sus4?/)) {
      third = null;
      extra.add(5);
    } else if ((m = take(/^add(2|4|9|11|13)/))) {
      extra.add({ '2': 2, '4': 5, '9': 14, '11': 17, '13': 21 }[m[1]]!);
    } else if (take(/^(b5|-5)/)) {
      fifth = 6;
    } else if (take(/^(#5|\+5|aug)/)) {
      fifth = 8;
    } else if ((m = take(/^([b#])(9|11|13)/))) {
      const base = { '9': 14, '11': 17, '13': 21 }[m[2]]!;
      extra.add(base + (m[1] === '#' ? 1 : -1));
      if (seventh === null) seventh = 10;
    } else if (take(/^alt/)) {
      seventh = seventh ?? 10;
      extra.add(13).add(15);
    } else if (take(/^(maj7|Maj7|M7)/)) {
      seventh = 11;
    } else if (take(/^7/)) {
      seventh = seventh ?? 10;
    } else if (take(/^(no3|omit3)/)) {
      third = null;
    } else {
      return null;
    }
  }

  const set = new Set<number>([0]);
  if (third !== null) set.add(third);
  if (fifth !== null) set.add(fifth);
  if (seventh !== null) set.add(seventh);
  extra.forEach((e) => set.add(e));
  // A sharp/flat 9/11/13 replaces the natural one.
  for (const [nat, alts] of [[14, [13, 15]], [17, [18]], [21, [20]]] as const) {
    if (alts.some((a) => set.has(a))) set.delete(nat);
  }
  return [...set].sort((a, b) => a - b);
}

function addExtensions(extra: Set<number>, n: string | undefined): void {
  if (n === '9') extra.add(14);
  if (n === '11') extra.add(14).add(17);
  if (n === '13') extra.add(14).add(21);
}

/** Pitch classes (0-11) of the chord, root first, then the bass if it is not already a chord tone. */
export function pitchClasses(c: Chord): number[] {
  const out: number[] = [];
  for (const i of c.intervals) {
    const p = (c.root + i) % 12;
    if (!out.includes(p)) out.push(p);
  }
  if (c.bass !== undefined && !out.includes(c.bass)) out.push(c.bass);
  return out;
}

/** Note name for a pitch class using a spelling preference. */
export function noteName(pcls: number, preferFlats: boolean | null = null): string {
  const p = ((pcls % 12) + 12) % 12;
  if (preferFlats === true) return FLAT_NAMES[p];
  if (preferFlats === false) return SHARP_NAMES[p];
  return DEFAULT_NAMES[p];
}

export function formatChord(c: Chord): string {
  return c.rootName + c.suffix + (c.bassName ? '/' + c.bassName : '');
}

function spellingOf(name: string): boolean | null {
  return name.includes('b') ? true : name.includes('#') ? false : null;
}

/**
 * Transpose a chord by n semitones. `preferFlats` is the target key's spelling
 * (see keyPrefersFlats); when undefined, the chord's own accidental is kept.
 */
export function transposeChord(c: Chord, n: number, preferFlats?: boolean | null): Chord {
  if (n % 12 === 0) return c;
  const pref = preferFlats !== undefined ? preferFlats : spellingOf(c.rootName);
  const root = (((c.root + n) % 12) + 12) % 12;
  const out: Chord = { ...c, root, rootName: noteName(root, pref) };
  if (c.bass !== undefined) {
    const bass = (((c.bass + n) % 12) + 12) % 12;
    out.bass = bass;
    out.bassName = noteName(bass, preferFlats !== undefined ? pref : (spellingOf(c.bassName ?? '') ?? pref));
  }
  return out;
}

/** Transpose a chord symbol. Non-chords are returned unchanged. */
export function transposeName(name: string, n: number, preferFlats?: boolean | null): string {
  const c = parseChord(name);
  return c ? formatChord(transposeChord(c, n, preferFlats)) : name;
}

/** Major keys written with flats, by tonic pitch class: F Bb Eb Ab Db (Gb treated as F#). */
const FLAT_MAJOR_KEYS = new Set([5, 10, 3, 8, 1]);

/**
 * Spelling for a key such as "Eb" or "F#m": true = flats, false = sharps, null = no accidentals (C / Am).
 * Minor keys use their relative major.
 */
export function keyPrefersFlats(key: string): boolean | null {
  const c = parseChord(key);
  if (!c) return null;
  const minor = c.intervals.includes(3) && !c.intervals.includes(4);
  const major = minor ? (c.root + 3) % 12 : c.root;
  if (major === 0) return null;
  return FLAT_MAJOR_KEYS.has(major);
}

/** Spelling for a song transposed by n semitones, given its key (or first chord). */
export function spellingForTranspose(key: string | undefined, n: number): boolean | null | undefined {
  if (!key || n % 12 === 0) return undefined;
  const k = parseChord(key);
  if (!k) return undefined;
  return keyPrefersFlats(formatChord(transposeChord(k, n, null)));
}

/** Simplified chord for comparison against major/minor-only models. */
export interface ReducedChord {
  root: number;
  minor: boolean;
}

export function reduceChord(c: Chord): ReducedChord {
  return { root: c.root, minor: c.intervals.includes(3) && !c.intervals.includes(4) };
}

export function reducedName(r: ReducedChord): string {
  return noteName(r.root) + (r.minor ? 'm' : '');
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
/** Scale-degree step (0 = root letter) for each interval. */
const DEGREE: Record<number, number> = {
  0: 0, 1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 4, 8: 4, 9: 5, 10: 6, 11: 6,
  13: 1, 14: 1, 15: 1, 17: 3, 18: 3, 20: 5, 21: 5,
};

/**
 * Chord tones spelled relative to the root letter (E7 -> E G# B D, Cdim7 -> C Eb Gb Bbb -> Bbb falls back to A).
 * Returns [{pc, name}] in chord-tone order, with a slash bass appended if it is not a chord tone.
 */
export function spelledNotes(c: Chord): { pc: number; name: string }[] {
  const rootLetter = LETTERS.indexOf(c.rootName[0]);
  const out: { pc: number; name: string }[] = [];
  for (const i of c.intervals) {
    const p = (c.root + i) % 12;
    if (out.some((n) => n.pc === p)) continue;
    let deg = DEGREE[i] ?? 0;
    if (i === 9 && c.intervals.includes(6) && c.intervals.includes(3)) deg = 6; // dim7: bb7
    const letter = LETTERS[(rootLetter + deg) % 7];
    let diff = (p - LETTER_PC[letter] + 12) % 12;
    if (diff > 6) diff -= 12;
    const name = diff === 0 ? letter : diff === 1 ? letter + '#' : diff === -1 ? letter + 'b' : noteName(p);
    out.push({ pc: p, name });
  }
  if (c.bass !== undefined && !out.some((n) => n.pc === c.bass)) {
    out.push({ pc: c.bass, name: c.bassName ?? noteName(c.bass) });
  }
  return out;
}
