import { describe, expect, it } from 'vitest';
import { renderLine } from '../src/sheet/render';
import { parseSheet } from '../src/sheet/parser';

const segsOf = (el: HTMLElement) =>
  [...el.querySelectorAll('.seg')].map((s) => ({
    chord: s.querySelector('.chord:not(.ai)')?.textContent ?? '',
    ai: s.querySelector('.chord.ai')?.textContent ?? '',
    text: s.querySelector('.l')?.textContent ?? '',
  }));

describe('renderLine', () => {
  const [pair] = parseSheet('[tab]       [ch]C[/ch]           [ch]G[/ch]\nWhen I find myself in times[/tab]');

  it('puts each chord on the segment starting at its column', () => {
    const segs = segsOf(renderLine(pair, 0, { transpose: 0 }));
    expect(segs.map((s) => s.text).join('')).toBe('When I find myself in times');
    expect(segs.find((s) => s.chord === 'C')?.text).toBe('find ');
    expect(segs.find((s) => s.chord === 'G')?.text).toBe('in ');
  });

  it('splits words when a chord lands mid-word, keeping the word unbreakable', () => {
    const [mid] = parseSheet('[tab]  [ch]Am[/ch]\nHello world[/tab]');
    const el = renderLine(mid, 0, { transpose: 0 });
    const words = [...el.querySelectorAll('.word')].map((w) => w.textContent);
    expect(words[0]).toBe('HeAmllo ');
    expect(segsOf(el)[1]).toEqual({ chord: 'Am', ai: '', text: 'llo ' });
  });

  it('transposes chords', () => {
    const segs = segsOf(renderLine(pair, 0, { transpose: 2 }));
    expect(segs.filter((s) => s.chord).map((s) => s.chord)).toEqual(['D', 'A']);
  });

  it('adds an AI row in compare mode and suggests chords on lyric-only lines', () => {
    const ai = new Map([[0, [{ name: 'Am', col: 0, match: false }]]]);
    const el = renderLine(pair, 0, { transpose: 0, ai, aiMode: 'compare' });
    expect(el.querySelector('.chord.ai.miss')?.textContent).toBe('Am');
    expect(el.querySelector('.chord:not(.ai)')).not.toBeNull();

    const lyric = { kind: 'lyric' as const, text: 'La la la' };
    const sug = renderLine(lyric, 0, { transpose: 0, ai, aiMode: 'compare' });
    expect(sug.classList.contains('suggested')).toBe(true);
    expect(renderLine(lyric, 0, { transpose: 0, ai, aiMode: 'hidden' }).className).toBe('lyric');
  });

  it('keeps chord rows spaced when transposed names grow', () => {
    const [row] = parseSheet('[ch]C[/ch] [ch]G[/ch]');
    expect(renderLine(row, 0, { transpose: 1 }).textContent).toBe('C# Ab');
    expect(renderLine(row, 0, { transpose: 1, preferFlats: true }).textContent).toBe('Db Ab');
    expect(renderLine(row, 0, { transpose: 2, preferFlats: false }).textContent).toBe('D A');
  });
});
