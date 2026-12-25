// SVG piano keyboard with a voicing's notes highlighted.
import type { VoicedNote } from './voicing';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
/** Black key pitch class -> index of the white key to its left. */
const BLACK_AFTER: Record<number, number> = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 };

/** Smallest whole-octave range (starting on a C) that shows all the given MIDI notes, at least `min` octaves. */
export function keyboardRange(midis: number[], min = 2): { low: number; octaves: number } {
  if (!midis.length) return { low: 60, octaves: min };
  const low = Math.floor(Math.min(...midis) / 12) * 12;
  const octaves = Math.max(min, Math.ceil((Math.max(...midis) + 1 - low) / 12));
  return { low, octaves };
}

export interface KeyboardOptions {
  /** Show exactly this MIDI range (widened to whole white keys); default: whole octaves around the notes. */
  span?: [number, number];
  octaves?: number;
  labels?: boolean;
  /** CSS class added to the <svg>. */
  className?: string;
  /** MIDI notes kept from the previous chord (drawn outlined). */
  held?: number[];
  /** Per-key CSS class by MIDI note, replacing the role colouring; keys not among `notes` are coloured too. */
  marks?: Map<number, string>;
  /** Finger number to print on a key, by MIDI note. */
  fingers?: Map<number, number>;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** Index of the white key at a semitone offset from a C; black keys round down (or up). */
function whiteIndex(offset: number, roundUp: boolean): number {
  const o = Math.floor(offset / 12);
  const pc = ((offset % 12) + 12) % 12;
  const i = WHITE_PCS.indexOf(pc);
  return o * 7 + (i >= 0 ? i : BLACK_AFTER[pc] + (roundUp ? 1 : 0));
}

export function renderKeyboard(notes: VoicedNote[], opts: KeyboardOptions = {}): SVGSVGElement {
  const shown = opts.span ? [...opts.span] : notes.map((n) => n.midi);
  const { low, octaves } = keyboardRange(shown, opts.span ? 1 : (opts.octaves ?? 2));
  const W = 20;
  const H = 80;
  const BW = 12;
  const BH = 50;
  // Visible white keys: all of them, or only those covering the requested span.
  let first = 0;
  let count = octaves * 7;
  if (opts.span) {
    first = whiteIndex(opts.span[0] - low, false);
    count = whiteIndex(opts.span[1] - low, true) - first + 1;
  }
  const svg = el('svg', {
    viewBox: `${first * W} 0 ${count * W} ${H}`,
    class: `keyboard ${opts.className ?? ''}`,
    role: 'img',
  });
  svg.style.setProperty('--white-keys', String(count));
  const byKey = new Map(notes.map((n) => [n.midi - low, n]));
  const held = new Set((opts.held ?? []).map((m) => m - low));
  const cls = (base: string, key: number) => {
    const mark = opts.marks?.get(key + low);
    if (mark) return `${base} mark ${mark}`;
    const hit = byKey.get(key);
    return `${base} ${hit ? 'on ' + hit.role : ''}${hit && held.has(key) ? ' held' : ''}`;
  };
  if (notes.length) svg.setAttribute('aria-label', `Piano: ${notes.map((n) => n.name).join(' ')}`);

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
      svg.appendChild(el('rect', { x: x + 0.5, y: 0.5, width: W - 1, height: H - 1, rx: 2, class: cls('wk', key) }));
      if (hit && opts.labels) label(x + W / 2, H - 8, hit.name, 'lbl');
      const f = opts.fingers?.get(key + low);
      if (f !== undefined) label(x + W / 2, H - 24, String(f), 'fng');
    });
  }
  for (let o = 0; o < octaves; o++) {
    for (const [pcStr, leftIdx] of Object.entries(BLACK_AFTER)) {
      const key = o * 12 + Number(pcStr);
      const hit = byKey.get(key);
      const x = (o * 7 + leftIdx + 1) * W - BW / 2;
      svg.appendChild(el('rect', { x, y: 0, width: BW, height: BH, rx: 1.5, class: cls('bk', key) }));
      if (hit && opts.labels) label(x + BW / 2, BH - 6, hit.name, 'lbl lbl-b');
      const f = opts.fingers?.get(key + low);
      if (f !== undefined) label(x + BW / 2, BH - 18, String(f), 'fng fng-b');
    }
  }
  return svg;
}
