import { describe, expect, it } from 'vitest';
import { parseChord } from '../src/music/chord';
import { renderKeyboard } from '../src/piano/keyboard';
import { candidates, chordDiff, fingering, moveBetween, positionVoicings, smoothVoicings, standaloneVoicing, type Voicing } from '../src/piano/voicing';
import { chordSequence, parseSheet } from '../src/sheet/parser';

const ch = (n: string) => parseChord(n)!;
const midis = (n: string, r: ReturnType<typeof smoothVoicings>) => r.voicings.get(n)!.notes.map((x) => x.midi);
const names = (n: string, r: ReturnType<typeof smoothVoicings>) => r.voicings.get(n)!.notes.map((x) => x.name);

describe('candidates', () => {
  it('lists every closed inversion in the hand window', () => {
    const cs = candidates(ch('C'));
    const shapes = cs.map((v) => v.notes.map((n) => n.midi));
    // Left-hand register, below middle C.
    expect(shapes).toEqual([
      [48, 52, 55], // root position, C3
      [52, 55, 60], // 1st inversion, E3
      [55, 60, 64], // 2nd inversion, G3
    ]);
    expect(cs.map((v) => v.inversion)).toEqual([0, 1, 2]);
  });

  it('keeps a slash bass as the lowest note', () => {
    expect(candidates(ch('C/E')).every((v) => v.notes[0].name === 'E')).toBe(true);
    const amG = candidates(ch('Am/G'));
    expect(amG.every((v) => v.notes[0].name === 'G' && v.notes[0].role === 'bass')).toBe(true);
  });

  it('thins big chords to four notes, dropping the fifth first', () => {
    const v = standaloneVoicing(ch('C9'))!;
    expect(v.notes.map((n) => n.name).sort()).toEqual(['Bb', 'C', 'D', 'E']);
  });
});

describe('moveBetween', () => {
  it('counts held notes and moving fingers', () => {
    // C (C E G) -> Am in 1st inversion (C E A): only the top finger moves, G -> A.
    const m = moveBetween([60, 64, 67], [60, 64, 69]);
    expect(m).toMatchObject({ held: [60, 64], moved: 1, distance: 2 });
  });
  it('charges for added notes', () => {
    expect(moveBetween([60, 64, 67], [60, 64, 67, 70]).moved).toBe(1);
  });
});

describe('smoothVoicings', () => {
  it('holds the shared E between A and E major', () => {
    const r = smoothVoicings(['A', 'E', 'A', 'E'], parseChord);
    const shared = midis('A', r).filter((m) => midis('E', r).includes(m));
    expect(shared).toHaveLength(1);
    expect(shared[0] % 12).toBe(4); // E
  });

  it('holds the shared E between Am and Em; the other two fingers step', () => {
    const r = smoothVoicings(['Am', 'Em', 'Am', 'Em'], parseChord);
    const m = moveBetween(midis('Am', r), midis('Em', r));
    expect(m.held.map((x) => x % 12)).toEqual([4]);
    expect(m).toMatchObject({ moved: 2, distance: 3 }); // A->G, C->B
  });

  it('plays C G Am F with textbook voice leading', () => {
    const seq = ['C', 'G', 'Am', 'F', 'C'];
    const r = smoothVoicings(seq, parseChord);
    expect(names('C', r)).toEqual(['C', 'E', 'G']);
    expect(names('G', r)).toEqual(['B', 'D', 'G']);
    expect(names('Am', r)).toEqual(['C', 'E', 'A']);
    expect(names('F', r)).toEqual(['C', 'F', 'A']);
    for (let i = 1; i < seq.length; i++) {
      const m = moveBetween(midis(seq[i - 1], r), midis(seq[i], r));
      // Shared notes stay put; every moving finger goes at most two semitones.
      const shared = new Set(midis(seq[i - 1], r).map((x) => x % 12));
      const common = midis(seq[i], r).filter((x) => shared.has(x % 12)).length;
      expect(m.held.length).toBe(common);
      expect(m.distance).toBeLessThanOrEqual(2 * m.moved);
    }
  });

  it('weights frequent changes more and counts transitions', () => {
    const r = smoothVoicings(['C', 'G', 'C', 'G', 'C', 'F'], parseChord);
    expect(r.transitions.get('C')?.get('G')).toBe(2);
    expect(r.transitions.get('G')?.get('C')).toBe(2);
    expect(moveBetween(midis('C', r), midis('G', r)).held.map((x) => x % 12)).toContain(7);
  });

  it('handles longer songs with many chords (local search path)', () => {
    const many = ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim', 'C7', 'Fmaj7', 'G7', 'E7', 'A7', 'D7', 'Bb'];
    const seq = [...many, ...many.reverse()];
    const r = smoothVoicings(seq, parseChord);
    expect(r.voicings.size).toBe(many.length);
  });

  it('skips things that are not chords', () => {
    expect(smoothVoicings(['C', 'N.C.', 'G'], parseChord).voicings.has('N.C.')).toBe(false);
  });
});

describe('positionVoicings', () => {
  const ms = (v: Voicing | null) => v!.notes.map((n) => n.midi);
  const travel = (vs: (Voicing | null)[]) =>
    vs.slice(1).reduce((sum, v, i) => sum + moveBetween(ms(vs[i]), ms(v)).cost, 0);
  // Verse and chorus of a real song: the same chords, reached from different places.
  const song = [
    ...['Em', 'C', 'D', 'Asus4', 'Am', 'Em', 'C', 'D', 'Asus4', 'A', 'Em', 'D', 'A', 'D', 'C', 'D', 'C', 'Cadd9'],
    ...['G', 'D/F#', 'Em7', 'Cadd9', 'G', 'D/F#', 'Em7', 'Cadd9', 'G', 'D/F#', 'Em7', 'Cadd9', 'Bm7', 'Bb', 'C'],
  ];
  const usual = smoothVoicings(song, parseChord).voicings;
  const shapes = (vs: (Voicing | null)[], n: string) =>
    new Set(vs.filter((_, i) => song[i] === n).map((v) => ms(v).join()));

  it('may play one chord in different inversions in different places', () => {
    const vs = positionVoicings(song, parseChord, 0);
    expect([...new Set(song)].some((n) => shapes(vs, n).size > 1)).toBe(true);
    expect(travel(vs)).toBeLessThan(travel(song.map((n) => usual.get(n)!)));
  });

  it('keeps the usual shape everywhere when switching is too expensive', () => {
    const vs = positionVoicings(song, parseChord, 1e6);
    expect(vs.map(ms)).toEqual(song.map((n) => ms(usual.get(n)!)));
  });

  it('finds the cheapest path (checked against every combination)', () => {
    const seq = ['Em', 'C', 'D', 'Am', 'C', 'G'];
    const home = smoothVoicings(seq, parseChord).voicings;
    const cost = (vs: Voicing[]) =>
      travel(vs) +
      vs.reduce((s, v, i) => {
        const mean = ms(v).reduce((a, b) => a + b, 0) / v.notes.length;
        return s + 0.15 * Math.abs(mean - 52) + (ms(v).join() === ms(home.get(seq[i])!).join() ? 0 : 5);
      }, 0);
    let best = Infinity;
    const visit = (vs: Voicing[]) => {
      if (vs.length === seq.length) best = Math.min(best, cost(vs));
      else for (const v of candidates(ch(seq[vs.length]))) visit([...vs, v]);
    };
    visit([]);
    expect(cost(positionVoicings(seq, parseChord, 5) as Voicing[])).toBeCloseTo(best);
  });

  it('returns null for entries that are not chords, and handles empty songs', () => {
    expect(positionVoicings(['C', 'N.C.', 'G'], parseChord).map((v) => v === null)).toEqual([false, true, false]);
    expect(positionVoicings(['N.C.'], parseChord)).toEqual([null]);
    expect(positionVoicings([], parseChord)).toEqual([]);
  });
});

describe('fingering', () => {
  it('uses left-hand 5-3-1, with 5-2-1 for second inversion', () => {
    const cs = candidates(ch('C'));
    expect(fingering(cs.find((v) => v.inversion === 0)!)).toEqual([5, 3, 1]);
    expect(fingering(cs.find((v) => v.inversion === 1)!)).toEqual([5, 3, 1]);
    expect(fingering(cs.find((v) => v.inversion === 2)!)).toEqual([5, 2, 1]);
    expect(fingering(standaloneVoicing(ch('C7'))!)).toEqual([5, 3, 2, 1]);
  });

  const at = (...ms: number[]): Voicing => ({ notes: ms.map((midi) => ({ midi, name: '', role: 'tone' })), inversion: 0 });

  it('follows the spacing of sus chords', () => {
    expect(fingering(at(50, 52, 57))).toEqual([5, 4, 1]); // D E A (Asus4, inverted)
    expect(fingering(at(45, 47, 52))).toEqual([5, 4, 1]); // A B E (Asus2)
    expect(fingering(at(52, 57, 59))).toEqual([5, 2, 1]); // E A B (Esus4)
    expect(fingering(at(50, 55, 60))).toEqual([5, 2, 1]); // D G C (Gsus4, inverted)
  });

  it('keeps standard triad and seventh fingerings', () => {
    expect(fingering(at(48, 52, 55))).toEqual([5, 3, 1]); // C E G
    expect(fingering(at(52, 55, 60))).toEqual([5, 3, 1]); // E G C
    expect(fingering(at(55, 60, 64))).toEqual([5, 2, 1]); // G C E
    expect(fingering(at(48, 52, 55, 58))).toEqual([5, 3, 2, 1]); // C E G Bb
    expect(fingering(at(52, 55, 58, 60))).toEqual([5, 3, 2, 1]); // E G Bb C
    expect(fingering(at(55, 58, 60, 64))).toEqual([5, 3, 2, 1]); // G Bb C E
    expect(fingering(at(48, 52, 55, 59))).toEqual([5, 3, 2, 1]); // C E G B
  });

  it('uses the 4th finger when the bottom notes are a step apart', () => {
    expect(fingering(at(46, 48, 52, 55))).toEqual([5, 4, 2, 1]); // Bb C E G
    expect(fingering(at(47, 48, 52, 55))).toEqual([5, 4, 2, 1]); // B C E G
  });
});

describe('chordSequence', () => {
  it('reads chords in order and collapses repeats', () => {
    const lines = parseSheet('[ch]C[/ch] [ch]C[/ch] [ch]G[/ch]\n[tab][ch]G[/ch]   [ch]Am[/ch]\nla la la[/tab]');
    expect(chordSequence(lines)).toEqual(['C', 'G', 'Am']);
  });
});

describe('renderKeyboard', () => {
  it('crops to the span and marks held keys', () => {
    const v = standaloneVoicing(ch('C'))!;
    const svg = renderKeyboard(v.notes, { span: [48, 59], held: [52] });
    expect(svg.getAttribute('viewBox')?.split(' ')[2]).toBe(String(7 * 20));
    expect(svg.querySelectorAll('.on')).toHaveLength(3);
    expect(svg.querySelectorAll('.on.held')).toHaveLength(1);
  });
});

describe('chordDiff', () => {
  const v = (...ms: number[]): Voicing => ({ notes: ms.map((midi) => ({ midi, name: '', role: 'tone' })), inversion: 0 });

  it('marks every key new without a previous chord', () => {
    expect(chordDiff(null, v(48, 52, 55)).map((d) => d.change)).toEqual(['new', 'new', 'new']);
  });

  it('separates pressed, kept, re-fingered and released keys', () => {
    // C E G (5-3-1) -> C F A (2nd interval a fourth: 5-2-1): C kept (5), E lifted, F and A pressed.
    const d = chordDiff(v(48, 52, 55), v(48, 53, 57));
    expect(d.map((x) => [x.midi, x.change])).toEqual([
      [48, 'kept'],
      [52, 'released'],
      [53, 'new'],
      [55, 'released'],
      [57, 'new'],
    ]);
  });

  it('flags a shared key played by a different finger', () => {
    // C E G (5-3-1) -> A C E (5-3-1): C goes 5 -> 3 and E goes 3 -> 1.
    const d = chordDiff(v(48, 52, 55), v(45, 48, 52));
    expect(d.map((x) => [x.midi, x.change, x.prevFinger, x.finger])).toEqual([
      [45, 'new', undefined, 5],
      [48, 'refinger', 5, 3],
      [52, 'refinger', 3, 1],
      [55, 'released', 1, undefined],
    ]);
  });

  it('colours keys from marks and prints fingers', () => {
    const svg = renderKeyboard([], { span: [48, 59], marks: new Map([[48, 'k-new']]), fingers: new Map([[48, 5]]) });
    expect(svg.querySelectorAll('.mark.k-new')).toHaveLength(1);
    expect(svg.querySelector('.fng')?.textContent).toBe('5');
  });
});
