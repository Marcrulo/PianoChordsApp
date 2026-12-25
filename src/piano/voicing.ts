// Smooth voice leading: picks one left-hand inversion per chord so that playing the song's
// chords in order keeps shared notes under the same finger and moves the rest as little as possible.
import { type Chord, spelledNotes } from '../music/chord';

export type Role = 'root' | 'tone' | 'bass';

export interface VoicedNote {
  midi: number;
  name: string;
  role: Role;
}

export interface Voicing {
  /** Ascending MIDI notes, played with the left hand. */
  notes: VoicedNote[];
  /** 0 = root position, 1 = first inversion, ... (position of the lowest note among the chord tones). */
  inversion: number;
}

/**
 * Lowest note of a candidate voicing stays in A2..A3: the left hand's chord register below middle C,
 * high enough that close triads do not sound muddy.
 */
const LOW_MIN = 45;
const LOW_MAX = 57;
/** Gentle pull towards this register so voicings do not drift to the edges of the range. */
const CENTER = 52;
const CENTER_WEIGHT = 0.15;
/** Cost of one finger that has to move (or a note that is added/lifted), before distance. */
const MOVE_COST = 10;
/** Exact search over all combinations up to this many; local search beyond. */
const EXHAUSTIVE_LIMIT = 250_000;

/** Left-hand tones, at most four: the fifth goes first, then inner extensions (the top one is kept). */
function handTones(c: Chord): number[] {
  const iv = [...new Set(c.intervals)].sort((a, b) => a - b);
  // Drop octave duplicates of a pitch class, keeping the lowest occurrence.
  const seen = new Set<number>();
  const tones = iv.filter((i) => (seen.has(i % 12) ? false : (seen.add(i % 12), true)));
  const limit = c.bass !== undefined && !tones.some((i) => (c.root + i) % 12 === c.bass) ? 3 : 4;
  if (tones.length > limit && tones.includes(7)) tones.splice(tones.indexOf(7), 1);
  while (tones.length > limit) tones.splice(tones.length - 2, 1);
  return tones;
}

/** All closed-position voicings of the chord with the lowest note inside the hand window. */
export function candidates(c: Chord): Voicing[] {
  const names = new Map(spelledNotes(c).map((n) => [n.pc, n.name]));
  // Stack in pitch order within the octave (C D E G for Cadd9, not C E G D), so every rotation is a
  // closed shape; `inv` keeps the tone's place in chord order (root, 3rd, 5th, 7th...) for naming.
  const tones = handTones(c)
    .map((i, inv) => ({ pc: (c.root + i) % 12, role: (i === 0 ? 'root' : 'tone') as Role, inv, step: i % 12 }))
    .sort((a, b) => a.step - b.step);
  const bassIsTone = c.bass !== undefined && tones.some((t) => t.pc === c.bass);
  const out: Voicing[] = [];

  for (let r = 0; r < tones.length; r++) {
    // A slash chord fixes the lowest note: only the inversion with that bass (or the bass added below).
    if (bassIsTone && tones[r].pc !== c.bass) continue;
    const order = [...tones.slice(r), ...tones.slice(0, r)];
    if (c.bass !== undefined && !bassIsTone) order.unshift({ pc: c.bass, role: 'bass', inv: 0, step: 0 });
    for (let low = LOW_MIN; low <= LOW_MAX; low++) {
      if (low % 12 !== order[0].pc) continue;
      const notes: VoicedNote[] = [];
      let prev = low - 1;
      for (const t of order) {
        let m = prev + 1;
        while (m % 12 !== t.pc) m++;
        notes.push({ midi: m, name: names.get(t.pc) ?? '', role: t.role });
        prev = m;
      }
      if (c.bass !== undefined) notes[0].role = 'bass';
      out.push({ notes, inversion: bassIsTone || c.bass === undefined ? tones[r].inv : 0 });
    }
  }
  return out;
}

export interface Move {
  /** Notes kept under the same finger. */
  held: number[];
  /** Fingers that move to a new key, plus notes added or lifted. */
  moved: number;
  /** Total semitones travelled by the moving fingers. */
  distance: number;
  cost: number;
}

/**
 * Cheapest order-preserving finger mapping from one voicing to the next (fingers cannot cross):
 * a matched pair costs nothing if the key is the same, else one move plus its distance.
 */
export function moveBetween(a: number[], b: number[]): Move {
  const n = a.length;
  const m = b.length;
  const SKIP = MOVE_COST + 4;
  // dp[i][j] = best cost aligning a[0..i) with b[0..j).
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity));
  dp[0][0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const cur = dp[i][j];
      if (cur === Infinity) continue;
      if (i < n) dp[i + 1][j] = Math.min(dp[i + 1][j], cur + SKIP);
      if (j < m) dp[i][j + 1] = Math.min(dp[i][j + 1], cur + SKIP);
      if (i < n && j < m) {
        const d = Math.abs(a[i] - b[j]);
        dp[i + 1][j + 1] = Math.min(dp[i + 1][j + 1], cur + (d === 0 ? 0 : MOVE_COST + d));
      }
    }
  }
  // Walk back to report what happened.
  const held: number[] = [];
  let moved = 0;
  let distance = 0;
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const d = Math.abs(a[i - 1] - b[j - 1]);
      if (dp[i][j] === dp[i - 1][j - 1] + (d === 0 ? 0 : MOVE_COST + d)) {
        if (d === 0) held.push(b[j - 1]);
        else (moved++, (distance += d));
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && dp[i][j] === dp[i - 1][j] + SKIP) i--;
    else j--;
    moved++;
  }
  return { held: held.reverse(), moved, distance, cost: dp[n][m] };
}

const midis = (v: Voicing) => v.notes.map((n) => n.midi);
const centerCost = (v: Voicing) => {
  const ms = midis(v);
  return CENTER_WEIGHT * Math.abs(ms.reduce((s, x) => s + x, 0) / ms.length - CENTER);
};

/** How often each ordered pair of different chords follows one another in `sequence`. */
export function transitions(sequence: string[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (let i = 1; i < sequence.length; i++) {
    const a = sequence[i - 1];
    const b = sequence[i];
    if (a === b) continue;
    let row = out.get(a);
    if (!row) out.set(a, (row = new Map()));
    row.set(b, (row.get(b) ?? 0) + 1);
  }
  return out;
}

export interface SmoothResult {
  voicings: Map<string, Voicing>;
  transitions: Map<string, Map<string, number>>;
}

/**
 * One voicing per distinct chord, minimising the total cost of every chord change in the song
 * (weighted by how often it happens). Exact for small songs, otherwise coordinate descent
 * started from the cheapest path through the sequence.
 */
export function smoothVoicings(sequence: string[], parse: (name: string) => Chord | null): SmoothResult {
  const names = [...new Set(sequence)].filter((n) => parse(n));
  const cands = names.map((n) => candidates(parse(n)!));
  const index = new Map(names.map((n, i) => [n, i]));
  const trans = transitions(sequence.filter((n) => index.has(n)));

  // Symmetric weights between chord indices (moving A->B costs the same as B->A).
  const pairs: { a: number; b: number; w: number }[] = [];
  const pairW = new Map<string, number>();
  for (const [a, row] of trans) {
    for (const [b, w] of row) {
      const ia = index.get(a)!;
      const ib = index.get(b)!;
      const key = ia < ib ? `${ia},${ib}` : `${ib},${ia}`;
      pairW.set(key, (pairW.get(key) ?? 0) + w);
    }
  }
  for (const [k, w] of pairW) {
    const [a, b] = k.split(',').map(Number);
    pairs.push({ a, b, w });
  }

  // Pairwise cost tables.
  const costTable = new Map<string, number[][]>();
  for (const { a, b } of pairs) {
    costTable.set(
      `${a},${b}`,
      cands[a].map((va) => cands[b].map((vb) => moveBetween(midis(va), midis(vb)).cost)),
    );
  }
  const unary = cands.map((cs) => cs.map(centerCost));
  const neighbours = names.map(() => [] as { other: number; w: number; table: number[][]; flipped: boolean }[]);
  for (const { a, b, w } of pairs) {
    const table = costTable.get(`${a},${b}`)!;
    neighbours[a].push({ other: b, w, table, flipped: false });
    neighbours[b].push({ other: a, w, table, flipped: true });
  }
  let best: number[];
  const combos = cands.reduce((p, cs) => p * cs.length, 1);
  if (combos <= EXHAUSTIVE_LIMIT) {
    best = cands.map(() => 0);
    let bestCost = Infinity;
    const choice = cands.map(() => 0);
    const visit = (k: number, partial: number) => {
      if (partial >= bestCost) return;
      if (k === cands.length) {
        bestCost = partial;
        best = [...choice];
        return;
      }
      for (let c = 0; c < cands[k].length; c++) {
        choice[k] = c;
        let add = unary[k][c];
        for (const nb of neighbours[k]) {
          if (nb.other >= k) continue;
          add += nb.w * (nb.flipped ? nb.table[choice[nb.other]][c] : nb.table[c][choice[nb.other]]);
        }
        visit(k + 1, partial + add);
      }
    };
    visit(0, 0);
  } else {
    best = coordinateDescent(cands, unary, neighbours, sequence, index);
  }

  const voicings = new Map<string, Voicing>();
  names.forEach((n, i) => voicings.set(n, cands[i][best[i]]));
  return { voicings, transitions: trans };
}

/**
 * Cost of playing a chord in another shape than its usual one, per occurrence. A chord therefore keeps
 * one familiar shape unless switching saves more movement than this (0 = always the least movement).
 */
export const SWITCH_COST = 10;

/**
 * One voicing per position in `sequence` (null where the entry is not a chord), so the same chord may be
 * played in different inversions in different places. Each chord's usual shape is its song-wide voicing
 * from `smoothVoicings`. The result is exact: the cheapest path through the candidates, where each step
 * pays for the move from the previous chord plus `switchCost` when it leaves the usual shape.
 */
export function positionVoicings(
  sequence: string[],
  parse: (name: string) => Chord | null,
  switchCost = SWITCH_COST,
): (Voicing | null)[] {
  const usual = smoothVoicings(sequence, parse).voicings;
  const options = new Map([...usual].map(([n, home]) => {
    const homeKeys = midis(home).join();
    return [n, candidates(parse(n)!).map((v) => ({
      v,
      ms: midis(v),
      own: centerCost(v) + (midis(v).join() === homeKeys ? 0 : switchCost),
    }))] as const;
  }));
  const steps = sequence.flatMap((n, at) => (options.has(n) ? [{ at, opts: options.get(n)! }] : []));
  const out: (Voicing | null)[] = sequence.map(() => null);
  if (!steps.length) return out;

  // total[c] = cheapest way to play everything so far, ending on candidate c; back[k][c] = where it came from.
  let total = steps[0].opts.map((o) => o.own);
  const back: number[][] = [[]];
  for (let k = 1; k < steps.length; k++) {
    const from = steps[k - 1].opts;
    const row: number[] = [];
    total = steps[k].opts.map((o, c) => {
      let best = Infinity;
      from.forEach((f, i) => {
        const cost = total[i] + moveBetween(f.ms, o.ms).cost;
        if (cost < best) (best = cost), (row[c] = i);
      });
      return best + o.own;
    });
    back.push(row);
  }
  let c = total.indexOf(Math.min(...total));
  for (let k = steps.length - 1; k >= 0; k--) {
    out[steps[k].at] = steps[k].opts[c].v;
    c = back[k][c];
  }
  return out;
}

function coordinateDescent(
  cands: Voicing[][],
  unary: number[][],
  neighbours: { other: number; w: number; table: number[][]; flipped: boolean }[][],
  sequence: string[],
  index: Map<string, number>,
): number[] {
  // Start: greedily follow the song, each new chord taking the cheapest move from the previous one.
  const choice = cands.map((cs) => {
    let bi = 0;
    cs.forEach((v, i) => (centerCost(v) < centerCost(cs[bi]) ? (bi = i) : 0));
    return bi;
  });
  const fixed = new Set<number>();
  let prev: number | undefined;
  for (const name of sequence) {
    const k = index.get(name);
    if (k === undefined) continue;
    if (!fixed.has(k) && prev !== undefined) {
      const from = midis(cands[prev][choice[prev]]);
      let bi = 0;
      let bc = Infinity;
      cands[k].forEach((v, i) => {
        const c = moveBetween(from, midis(v)).cost + unary[k][i];
        if (c < bc) (bc = c), (bi = i);
      });
      choice[k] = bi;
    }
    fixed.add(k);
    prev = k;
  }
  // Improve one chord at a time until nothing changes.
  for (let round = 0; round < 50; round++) {
    let changed = false;
    for (let k = 0; k < cands.length; k++) {
      let bi = choice[k];
      let bc = Infinity;
      for (let c = 0; c < cands[k].length; c++) {
        let cost = unary[k][c];
        for (const nb of neighbours[k]) {
          cost += nb.w * (nb.flipped ? nb.table[choice[nb.other]][c] : nb.table[c][choice[nb.other]]);
        }
        if (cost < bc - 1e-9) (bc = cost), (bi = c);
      }
      if (bi !== choice[k]) (choice[k] = bi), (changed = true);
    }
    if (!changed) break;
  }
  return choice;
}

/** Finger skip that suits a gap between neighbouring notes: step -> next finger, third -> skip one, fourth+ -> skip two. */
function naturalSkip(gap: number): number {
  return gap <= 2 ? 1 : gap <= 4 ? 2 : 3;
}

/**
 * How well fingers `skip` apart fit a gap of `gap` semitones (0 = natural). The thumb is flexible:
 * up to a third from the next finger or the one after, a fourth to a fifth from any of fingers 2-4,
 * wider only from finger 3 or 4.
 */
function pairCost(skip: number, gap: number, toThumb: boolean): number {
  if (toThumb) {
    const [lo, hi] = gap <= 4 ? [1, 2] : gap <= 7 ? [1, 3] : [2, 3];
    return skip < lo ? lo - skip : skip > hi ? skip - hi : 0;
  }
  return Math.abs(skip - naturalSkip(gap));
}

/**
 * Natural left-hand fingering for a closed voicing, listed from the lowest note up (5 = little finger
 * on the bottom, 1 = thumb on top). Inner fingers follow the spacing: C E G -> 5-3-1, G C E -> 5-2-1,
 * D E A -> 5-4-1, C E G Bb -> 5-3-2-1, Bb C E G -> 5-4-2-1. The weak 4th finger is used only when the
 * spacing asks for it.
 */
export function fingering(v: Voicing): number[] {
  const ms = midis(v);
  if (ms.length === 1) return [3];
  if (ms.length === 2) return [ms[1] - ms[0] > 5 ? 5 : 3, 1];
  if (ms.length > 4) return [5, 4, 3, 2, 1];
  const gaps = ms.slice(1).map((m, i) => m - ms[i]);
  let best: number[] = [];
  let bestCost = Infinity;
  // Inner fingers: a strictly decreasing choice from 4..2 (one for triads, two for four notes).
  const inner = ms.length === 3 ? [[4], [3], [2]] : [[4, 3], [4, 2], [3, 2]];
  for (const mid of inner) {
    const f = [5, ...mid, 1];
    let cost = mid.includes(4) ? 0.1 : 0;
    for (let i = 0; i < gaps.length; i++) cost += pairCost(f[i] - f[i + 1], gaps[i], f[i + 1] === 1);
    if (cost < bestCost) (bestCost = cost), (best = f);
  }
  return best;
}

export const INVERSION_NAMES = ['Root position', '1st inversion', '2nd inversion', '3rd inversion'];

/** Default voicing for a chord on its own: the candidate closest to the centre of the hand range. */
export function standaloneVoicing(c: Chord): Voicing | null {
  const cs = candidates(c);
  if (!cs.length) return null;
  const root = cs.filter((v) => v.inversion === 0);
  return (root.length ? root : cs).reduce((a, b) => (centerCost(b) < centerCost(a) ? b : a));
}

/** What happens to one key when changing from the previous chord to this one. */
export type KeyChange = 'new' | 'kept' | 'refinger' | 'released';

export interface KeyDiff {
  midi: number;
  change: KeyChange;
  /** Finger on this key in the new chord (none for released keys). */
  finger?: number;
  /** Finger that was on this key in the previous chord. */
  prevFinger?: number;
}

/**
 * Key-by-key change from `prev` to `cur`, using the standard fingering of each voicing:
 * new = key pressed that was not before, kept = same key and same finger, refinger = same key but
 * a different finger, released = key of the previous chord that is let go. Without `prev`, every key is new.
 */
export function chordDiff(prev: Voicing | null, cur: Voicing): KeyDiff[] {
  const before = new Map<number, number>();
  if (prev) fingering(prev).forEach((f, i) => before.set(prev.notes[i].midi, f));
  const curF = fingering(cur);
  const out: KeyDiff[] = cur.notes.map((n, i) => {
    const pf = before.get(n.midi);
    const change: KeyChange = pf === undefined ? 'new' : pf === curF[i] ? 'kept' : 'refinger';
    return { midi: n.midi, change, finger: curF[i], prevFinger: pf };
  });
  const now = new Set(cur.notes.map((n) => n.midi));
  for (const [midi, f] of before) if (!now.has(midi)) out.push({ midi, change: 'released', prevFinger: f });
  return out.sort((a, b) => a.midi - b.midi);
}
