import { describe, expect, it } from 'vitest';
import { parseChord, transposeName, reduceChord, spelledNotes, keyPrefersFlats, spellingForTranspose } from '../src/music/chord';

const names = (sym: string) => spelledNotes(parseChord(sym)!).map((n) => n.name);

describe('parseChord', () => {
  it.each([
    ['C', ['C', 'E', 'G']],
    ['Am', ['A', 'C', 'E']],
    ['F#m7', ['F#', 'A', 'C#', 'E']],
    ['Bb/D', ['Bb', 'D', 'F']],
    ['Gsus4', ['G', 'C', 'D']],
    ['Cdim7', ['C', 'Eb', 'Gb', 'A']],
    ['Bm7b5', ['B', 'D', 'F', 'A']],
    ['Cmaj7', ['C', 'E', 'G', 'B']],
    ['Dadd9', ['D', 'F#', 'A', 'E']],
    ['E7', ['E', 'G#', 'B', 'D']],
    ['Caug', ['C', 'E', 'G#']],
    ['G/B', ['G', 'B', 'D']],
    ['D/F#', ['D', 'F#', 'A']],
    ['Am/G', ['A', 'C', 'E', 'G']],
    ['C6', ['C', 'E', 'G', 'A']],
    ['A5', ['A', 'E']],
    ['Csus2', ['C', 'D', 'G']],
    ['CmMaj7', ['C', 'Eb', 'G', 'B']],
    ['G7sus4', ['G', 'C', 'D', 'F']],
  ])('%s', (sym, expected) => {
    expect(names(sym)).toEqual(expected);
  });

  it('rejects non-chords', () => {
    expect(parseChord('N.C.')).toBeNull();
    expect(parseChord('x2')).toBeNull();
  });

  it('flags unknown suffixes but still gives a triad', () => {
    const c = parseChord('Cweird')!;
    expect(c.understood).toBe(false);
    expect(c.intervals).toEqual([0, 4, 7]);
  });
});

describe('transposeName', () => {
  it('shifts roots and bass', () => {
    expect(transposeName('C', 2)).toBe('D');
    expect(transposeName('Am7', 3)).toBe('Cm7');
    expect(transposeName('G/B', 2)).toBe('A/C#');
  });
  it('keeps flat spelling', () => {
    expect(transposeName('Bb', 1)).toBe('B');
    expect(transposeName('Bb', 2)).toBe('C');
    expect(transposeName('Eb', 1)).toBe('E');
    expect(transposeName('Ab', 3)).toBe('B');
    expect(transposeName('Db', -1)).toBe('C');
    expect(transposeName('Eb', -1)).toBe('D');
    expect(transposeName('Ab', 2)).toBe('Bb');
  });
  it('keeps sharp spelling', () => {
    expect(transposeName('F#m', 1)).toBe('Gm');
    expect(transposeName('C#', 2)).toBe('D#');
  });
  it('round-trips over an octave', () => {
    for (const s of ['C', 'F#m7', 'Bb/D', 'Ebmaj7', 'G#dim']) {
      expect(transposeName(s, 12)).toBe(s);
      expect(transposeName(transposeName(s, 5), -5)).toBe(s);
    }
  });
  it('leaves non-chords alone', () => {
    expect(transposeName('N.C.', 3)).toBe('N.C.');
  });
});

describe('reduceChord', () => {
  it('maps to major/minor', () => {
    expect(reduceChord(parseChord('Am7')!)).toEqual({ root: 9, minor: true });
    expect(reduceChord(parseChord('Cmaj7')!)).toEqual({ root: 0, minor: false });
    expect(reduceChord(parseChord('Dsus4')!)).toEqual({ root: 2, minor: false });
    expect(reduceChord(parseChord('Bdim')!)).toEqual({ root: 11, minor: true });
  });
});

describe('key-aware spelling', () => {
  it('knows which keys use flats', () => {
    expect(keyPrefersFlats('F')).toBe(true);
    expect(keyPrefersFlats('Bb')).toBe(true);
    expect(keyPrefersFlats('Dm')).toBe(true);
    expect(keyPrefersFlats('E')).toBe(false);
    expect(keyPrefersFlats('F#m')).toBe(false);
    expect(keyPrefersFlats('C')).toBeNull();
    expect(keyPrefersFlats('Am')).toBeNull();
  });
  it('spells a whole song for its new key', () => {
    // C up 1 -> Db major: flats.
    const pref = spellingForTranspose('C', 1);
    expect(pref).toBe(true);
    expect(['C', 'G', 'Am', 'F', 'C/E'].map((c) => transposeName(c, 1, pref))).toEqual(['Db', 'Ab', 'Bbm', 'Gb', 'Db/F']);
    // C up 2 -> D major: sharps.
    const pref2 = spellingForTranspose('C', 2);
    expect(['C', 'G/B', 'F'].map((c) => transposeName(c, 2, pref2))).toEqual(['D', 'A/C#', 'G']);
    expect(spellingForTranspose('C', 0)).toBeUndefined();
  });
});
