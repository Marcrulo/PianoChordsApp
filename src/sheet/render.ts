// Renders parsed sheet lines to DOM. Lyrics are split into segments with their chord stacked
// above, so lines wrap naturally on narrow screens and chords stay over the right syllable.
import { transposeName } from '../music/chord';
import type { SheetLine, Token } from './parser';

/** A model-suggested chord at a lyric column. */
export interface AiChord {
  name: string;
  col: number;
  /** Set when compared: does the sheet line contain this chord (major/minor level)? */
  match?: boolean;
}

export type AiMode = 'hidden' | 'compare' | 'ai';

export interface RenderOptions {
  transpose: number;
  /** Target-key spelling for transposed chords (undefined = keep each chord's accidental). */
  preferFlats?: boolean | null;
  /** AI chords keyed by sheet line index. */
  ai?: Map<number, AiChord[]>;
  aiMode?: AiMode;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function chordSpan(name: string, o: RenderOptions, cls = 'chord'): HTMLSpanElement {
  const shown = transposeName(name, o.transpose, o.preferFlats);
  const s = h('span', cls, shown);
  s.dataset.chord = shown;
  return s;
}

interface Mark {
  col: number;
  ug?: Token;
  ai?: AiChord;
}

/** Chords-over-lyric block built from word segments. */
function renderPair(lyric: string, tokens: Token[], ai: AiChord[] | undefined, o: RenderOptions): HTMLElement {
  const mode = o.aiMode ?? 'hidden';
  const showUg = mode !== 'ai';
  const showAi = mode !== 'hidden' && !!ai?.length;
  const block = h('div', 'pair');
  if (showAi) block.classList.add('has-ai');
  if (!showUg || !tokens.length) block.classList.add('no-ug');

  const marks = new Map<number, Mark>();
  const L = lyric.length;
  const at = (col: number): Mark => {
    let m = marks.get(col);
    if (!m) marks.set(col, (m = { col }));
    return m;
  };
  if (showUg) for (const t of tokens) at(Math.min(t.col, L)).ug ??= t;
  if (showAi) for (const a of ai!) at(Math.min(a.col, L)).ai ??= a;
  const cuts = [...marks.keys()].sort((a, b) => a - b);

  const seg = (text: string, m: Mark | undefined): HTMLElement => {
    const s = h('span', 'seg');
    if (showAi) {
      const aiRow = h('span', 'c ai-row');
      if (m?.ai) {
        const state = m.ai.match === true ? ' match' : m.ai.match === false ? ' miss' : '';
        aiRow.appendChild(chordSpan(m.ai.name, o, 'chord ai' + state));
      }
      s.appendChild(aiRow);
    }
    if (showUg && tokens.length) {
      const ugRow = h('span', 'c');
      if (m?.ug) ugRow.appendChild(m.ug.chord ? chordSpan(m.ug.text, o) : h('span', 'annot', m.ug.text));
      s.appendChild(ugRow);
    }
    s.appendChild(h('span', 'l', text));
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

export function renderLine(line: SheetLine, index: number, o: RenderOptions): HTMLElement {
  const ai = o.ai?.get(index);
  switch (line.kind) {
    case 'section':
      return h('div', 'section', line.name);
    case 'blank':
      return h('div', 'blank');
    case 'chords':
      return renderChordRow(line.tokens, o);
    case 'pair':
      return renderPair(line.lyric, line.tokens, ai, o);
    case 'lyric':
      if (ai?.length && (o.aiMode ?? 'hidden') !== 'hidden') {
        const p = renderPair(line.text, [], ai, o);
        p.classList.add('suggested');
        return p;
      }
      return h('div', 'lyric', line.text);
  }
}

export function renderSheet(lines: SheetLine[], o: RenderOptions): DocumentFragment {
  const frag = document.createDocumentFragment();
  lines.forEach((l, i) => frag.appendChild(renderLine(l, i, o)));
  return frag;
}
