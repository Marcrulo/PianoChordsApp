// SVG piano keyboard with a chord's notes highlighted.
import { type Chord, spelledNotes } from '../music/chord';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
/** Black key pitch class -> index of the white key to its left. */
const BLACK_AFTER: Record<number, number> = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 };

export interface Voicing {
  /** Absolute key indices from the keyboard's first C (0 = lowest C). */
  keys: { key: number; name: string; role: 'root' | 'tone' | 'bass' }[];
}

/**
 * Close-position voicing: an optional slash bass in the first octave, then the
 * root and the other tones stacked upward. Tones that do not fit are folded down an octave.
 */
export function voice(c: Chord, octaves: number): Voicing {
  const span = octaves * 12;
  const notes = spelledNotes(c);
  const keys: Voicing['keys'] = [];
  let start = c.root;
  if (c.bass !== undefined) {
    keys.push({ key: c.bass, name: c.bassName ?? notes[notes.length - 1].name, role: 'bass' });
    while (start <= c.bass) start += 12;
  }
  for (const i of c.intervals) {
    const n = notes.find((x) => x.pc === (c.root + i) % 12);
    if (!n) continue;
    let k = start + i;
    while (k >= span) k -= 12;
    if (keys.some((x) => x.key === k)) continue;
    keys.push({ key: k, name: n.name, role: i === 0 ? 'root' : 'tone' });
  }
  return { keys };
}

export interface KeyboardOptions {
  octaves?: number;
  labels?: boolean;
  /** CSS class added to the <svg>. */
  className?: string;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

export function renderKeyboard(c: Chord | null, opts: KeyboardOptions = {}): SVGSVGElement {
  const octaves = opts.octaves ?? 2;
  const W = 20;
  const H = 80;
  const BW = 12;
  const BH = 50;
  const whiteCount = octaves * 7;
  const svg = el('svg', {
    viewBox: `0 0 ${whiteCount * W} ${H}`,
    class: `keyboard ${opts.className ?? ''}`,
    role: 'img',
  });
  const v = c ? voice(c, octaves) : { keys: [] };
  const byKey = new Map(v.keys.map((k) => [k.key, k]));
  if (c) svg.setAttribute('aria-label', `Piano: ${v.keys.map((k) => k.name).join(' ')}`);

  const label = (x: number, y: number, text: string, cls: string) => {
    const t = el('text', { x, y, class: cls, 'text-anchor': 'middle' });
    t.textContent = text;
    svg.appendChild(t);
  };

  for (let o = 0; o < octaves; o++) {
    WHITE_PCS.forEach((pc, i) => {
      const key = o * 12 + pc;
      const hit = byKey.get(key);
      const x = (o * 7 + i) * W;
      svg.appendChild(el('rect', { x: x + 0.5, y: 0.5, width: W - 1, height: H - 1, rx: 2, class: `wk ${hit ? 'on ' + hit.role : ''}` }));
      if (hit && opts.labels) label(x + W / 2, H - 8, hit.name, 'lbl');
    });
  }
  for (let o = 0; o < octaves; o++) {
    for (const [pcStr, leftIdx] of Object.entries(BLACK_AFTER)) {
      const key = o * 12 + Number(pcStr);
      const hit = byKey.get(key);
      const x = (o * 7 + leftIdx + 1) * W - BW / 2;
      svg.appendChild(el('rect', { x, y: 0, width: BW, height: BH, rx: 1.5, class: `bk ${hit ? 'on ' + hit.role : ''}` }));
      if (hit && opts.labels) label(x + BW / 2, BH - 6, hit.name, 'lbl lbl-b');
    }
  }
  return svg;
}
