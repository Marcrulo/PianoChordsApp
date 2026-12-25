// Renders parsed sheet lines to DOM. Lyrics are split into segments with their chord stacked
// above, so lines wrap naturally on narrow screens and chords stay over the right syllable.
import { transposeName } from '../music/chord';
import type { SheetLine, Token } from './parser';

export interface RenderOptions {
  transpose: number;
  /** Target-key spelling for transposed chords (undefined = keep each chord's accidental). */
  preferFlats?: boolean | null;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function chordSpan(name: string, o: RenderOptions): HTMLSpanElement {
  const shown = transposeName(name, o.transpose, o.preferFlats);
  const s = h('span', 'chord', shown);
  s.dataset.chord = shown;
  return s;
}

/** Chords-over-lyric block built from word segments. */
function renderPair(lyric: string, tokens: Token[], o: RenderOptions): HTMLElement {
  const block = h('div', 'pair');
  const marks = new Map<number, Token>();
  const L = lyric.length;
  for (const t of tokens) {
    const col = Math.min(t.col, L);
    if (!marks.has(col)) marks.set(col, t);
  }
  const cuts = [...marks.keys()].sort((a, b) => a - b);

  const seg = (text: string, t: Token | undefined): HTMLElement => {
    const s = h('span', 'seg');
    const row = h('span', 'c');
    if (t) row.appendChild(t.chord ? chordSpan(t.text, o) : h('span', 'annot', t.text));
    s.append(row, h('span', 'l', text));
    return s;
  };

  const wordRe = /\S*\s*/g;
  for (let w = wordRe.exec(lyric); w && w[0] !== ''; w = wordRe.exec(lyric)) {
    const start = w.index;
    const end = start + w[0].length;
    const word = h('span', 'word');
    const inner = cuts.filter((c) => c > start && c < end);
    const bounds = [start, ...inner, end];
    for (let i = 0; i < bounds.length - 1; i++) {
      word.appendChild(seg(lyric.slice(bounds[i], bounds[i + 1]), marks.get(bounds[i])));
    }
    block.appendChild(word);
  }
  // Chords past the end of the lyric.
  const tail = marks.get(L);
  if (tail) {
    const word = h('span', 'word');
    word.appendChild(seg(' ', tail));
    block.appendChild(word);
  }
  return block;
}

/** Monospace chord row that keeps the original spacing, pushing chords right when transposed names grow. */
function renderChordRow(tokens: Token[], o: RenderOptions): HTMLElement {
  const row = h('div', 'chordrow');
  let cursor = 0;
  for (const t of tokens) {
    const text = t.chord ? transposeName(t.text, o.transpose, o.preferFlats) : t.text;
    const col = Math.max(t.col, cursor);
    if (col > 0) row.appendChild(document.createTextNode(' '.repeat(col - (cursor ? cursor - 1 : 0))));
    row.appendChild(t.chord ? chordSpan(t.text, o) : h('span', 'annot', text));
    cursor = col + text.length + 1;
  }
  return row;
}

export function renderLine(line: SheetLine, o: RenderOptions): HTMLElement {
  switch (line.kind) {
    case 'section':
      return h('div', 'section', line.name);
    case 'blank':
      return h('div', 'blank');
    case 'chords':
      return renderChordRow(line.tokens, o);
    case 'pair':
      return renderPair(line.lyric, line.tokens, o);
    case 'lyric':
      return h('div', 'lyric', line.text);
  }
}

/** Minimum space between two chord names on the same row, in em. */
const CHORD_GAP_EM = 0.6;

/**
 * Chord names are absolutely positioned over their syllable, so lyrics keep their natural spacing.
 * Where a name would run into the next chord on the same visual row, the syllable under it is widened
 * just enough to make room. Call after the sheet is in the document, and again when width or font size change.
 */
export function fitChords(root: HTMLElement): void {
  const blocks = root.querySelectorAll<HTMLElement>('.pair');
  for (const b of blocks) for (const s of b.querySelectorAll<HTMLElement>('.seg')) s.style.paddingRight = '';
  for (const block of blocks) {
    const marks = [...block.querySelectorAll<HTMLElement>('.seg > .c > .chord, .seg > .c > .annot')];
    if (marks.length < 2) continue;
    const gap = CHORD_GAP_EM * parseFloat(getComputedStyle(block).fontSize || '16');
    for (let i = 0; i < marks.length - 1; i++) {
      // Fresh measurements each time: widening one syllable moves everything after it.
      const a = marks[i].getBoundingClientRect();
      const b = marks[i + 1].getBoundingClientRect();
      if (Math.abs(a.top - b.top) > 2) continue; // different visual rows (the line wrapped)
      const overlap = a.right + gap - b.left;
      if (overlap > 0.5) {
        const seg = marks[i].closest<HTMLElement>('.seg')!;
        seg.style.paddingRight = `${overlap}px`;
      }
    }
  }
}

export function renderSheet(lines: SheetLine[], o: RenderOptions): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const l of lines) frag.appendChild(renderLine(l, o));
  return frag;
}
