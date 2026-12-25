// Parses the site's chord-sheet markup ([ch]C[/ch], [tab]...[/tab], [Verse]) into structured lines.

/** A word on a chord line, at a character column of the visual (markup-free) line. */
export interface Token {
  text: string;
  col: number;
  /** True when the token was marked up as a chord. */
  chord: boolean;
}

export type SheetLine =
  | { kind: 'section'; name: string }
  | { kind: 'pair'; tokens: Token[]; lyric: string }
  | { kind: 'chords'; tokens: Token[] }
  | { kind: 'lyric'; text: string }
  | { kind: 'blank' };

const SECTION_RE = /^\s*\[([^\][]+)\]\s*$/;
const CH_RE = /\[ch\]([\s\S]*?)\[\/ch\]/g;

interface RawLine {
  visual: string;
  tokens: Token[];
  hasChords: boolean;
}

/** Remove the [ch] markup from one line, returning the visual text and its tokens. */
export function tokenizeLine(line: string): RawLine {
  const chordSpans: { start: number; end: number }[] = [];
  let visual = '';
  let last = 0;
  CH_RE.lastIndex = 0;
  for (let m = CH_RE.exec(line); m; m = CH_RE.exec(line)) {
    visual += line.slice(last, m.index);
    const start = visual.length;
    visual += m[1];
    chordSpans.push({ start, end: visual.length });
    last = m.index + m[0].length;
  }
  visual += line.slice(last);

  const tokens: Token[] = [];
  const wordRe = /\S+/g;
  for (let w = wordRe.exec(visual); w; w = wordRe.exec(visual)) {
    const col = w.index;
    tokens.push({ text: w[0], col, chord: chordSpans.some((s) => s.start === col) });
  }
  return { visual, tokens, hasChords: chordSpans.length > 0 };
}

/** True if a line containing chords is mostly chords (so it is a chord row, not lyrics). */
function isChordRow(raw: RawLine): boolean {
  if (!raw.hasChords) return false;
  const nonChord = raw.tokens.filter((t) => !t.chord);
  // Allow annotations like "x2", "|", "(", "Intro:", "N.C." next to chords.
  return nonChord.length <= raw.tokens.filter((t) => t.chord).length;
}

export function parseSheet(content: string): SheetLine[] {
  const text = content
    .replace(/\r\n?/g, '\n')
    .replace(/\[\/?tab\]/g, '');
  const lines = text.split('\n').map((l) => l.replace(/\s+$/, ''));
  const out: SheetLine[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') {
      out.push({ kind: 'blank' });
      continue;
    }
    const section = SECTION_RE.exec(line);
    if (section && !line.includes('[ch]')) {
      out.push({ kind: 'section', name: section[1].trim() });
      continue;
    }
    const raw = tokenizeLine(line);
    if (isChordRow(raw)) {
      const next = lines[i + 1];
      if (next !== undefined && next.trim() !== '' && !next.includes('[ch]') && !SECTION_RE.test(next)) {
        out.push({ kind: 'pair', tokens: raw.tokens, lyric: next });
        i++;
      } else {
        out.push({ kind: 'chords', tokens: raw.tokens });
      }
    } else if (raw.hasChords) {
      // Inline chords in running text: show it as a chord row so chords stay tappable.
      out.push({ kind: 'chords', tokens: raw.tokens });
    } else {
      out.push({ kind: 'lyric', text: raw.visual });
    }
  }

  // Collapse runs of blank lines.
  return out.filter((l, i) => !(l.kind === 'blank' && out[i - 1]?.kind === 'blank'));
}

/** Section headers that hold notes about the sheet rather than music. */
const INFO_RE = /^\W*(chords?|tuning|capo|key|tonality|tempo|bpm|notes?|info|legend|strumming|difficulty)\b/i;
/** Unbracketed part names, e.g. "Intro:" or "Verse 1". */
const PART_RE = /^\W*(intro|verse|chorus|pre-?chorus|bridge|refrain|hook|instrumental|interlude|solo|riff)\s*\d*\W*$/i;
/** A fret shape such as x32010 or 0-2-2-1-0-0, as used in chord legends. */
const SHAPE_RE = /^\W*[x\d](-?[x\d]){3,}\W*$/i;

/** True if a line starts the song itself, as opposed to credits, links, capo notes or chord legends. */
function startsSong(l: SheetLine): boolean {
  if (l.kind === 'section') return !INFO_RE.test(l.name);
  if (l.kind === 'lyric') return PART_RE.test(l.text);
  if (l.kind === 'blank') return false;
  const words = l.tokens.filter((t) => !t.chord);
  if (words.some((t) => t.text === '=' || SHAPE_RE.test(t.text))) return false;
  if (words.length && !l.tokens[0].chord && INFO_RE.test(l.tokens[0].text)) return false;
  return words.length <= l.tokens.length - words.length; // otherwise prose that mentions a chord
}

/** Drop everything the uploader wrote before the song: title, credits, links, tuning, chord legends. */
export function stripIntro(lines: SheetLine[]): SheetLine[] {
  const start = lines.findIndex(startsSong);
  return start < 0 ? lines : lines.slice(start);
}

/** Distinct chord names in order of first appearance. */
export function distinctChords(lines: SheetLine[]): string[] {
  const seen = new Set<string>();
  for (const l of lines) {
    if (l.kind === 'pair' || l.kind === 'chords') {
      for (const t of l.tokens) if (t.chord) seen.add(t.text);
    }
  }
  return [...seen];
}

/** Every chord in reading order, with immediate repeats collapsed (C C G -> C G). */
export function chordSequence(lines: SheetLine[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    if (l.kind !== 'pair' && l.kind !== 'chords') continue;
    for (const t of l.tokens) if (t.chord && out[out.length - 1] !== t.text) out.push(t.text);
  }
  return out;
}
