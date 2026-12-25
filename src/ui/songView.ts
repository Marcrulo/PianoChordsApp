import { formatChord, keyPrefersFlats, noteName, parseChord, spellingForTranspose, type Chord } from '../music/chord';
import { renderKeyboard } from '../piano/keyboard';
import {
  chordDiff,
  fingering,
  INVERSION_NAMES,
  moveBetween,
  smoothVoicings,
  standaloneVoicing,
  type SmoothResult,
  type Voicing,
} from '../piano/voicing';
import { fetchSong, type Song } from '../scraper/ug';
import { chordSequence, distinctChords, parseSheet } from '../sheet/parser';
import { fitChords, renderSheet } from '../sheet/render';
import { getFavorite, removeFavorite, saveFavorite } from '../store/favorites';
import { clear, h, icon, iconButton, openPopover, openSheet, toast } from './dom';

const memCache = new Map<string, Song>();
async function loadSong(url: string): Promise<{ song: Song; favorite: boolean }> {
  const fav = await getFavorite(url);
  if (fav) return { song: fav, favorite: true };
  const cached = memCache.get(url);
  if (cached) return { song: cached, favorite: false };
  const song = await fetchSong(url);
  memCache.set(url, song);
  return { song, favorite: false };
}

/** Voicings for the chords as displayed, plus the keyboard span shared by all of them. */
interface VoicingContext extends SmoothResult {
  span: [number, number];
  /** Key spelling for note labels: true = flats, false = sharps, null = no key accidentals (C / Am). */
  flats: boolean | null;
}

/**
 * Note names follow the song's key (Bb major -> Eb, Ab; E major -> D#, G#). In C / Am, where the key
 * has no accidentals of its own, each chord keeps its own spelling (E7 -> G#, Fm -> Ab).
 */
function respell(v: Voicing, flats: boolean | null): Voicing {
  if (flats === null) return v;
  return { ...v, notes: v.notes.map((n) => ({ ...n, name: noteName(n.midi % 12, flats) })) };
}

function buildVoicings(sequence: string[], key: string | undefined): VoicingContext {
  const flats = key ? keyPrefersFlats(key) : null;
  const r = smoothVoicings(sequence, parseChord);
  for (const [k, v] of r.voicings) r.voicings.set(k, respell(v, flats));
  const all = [...r.voicings.values()].flatMap((v) => v.notes.map((n) => n.midi));
  const span: [number, number] = all.length ? [Math.min(...all), Math.max(...all)] : [60, 71];
  return { ...r, span, flats };
}

/** Voicing for a chord as shown in this song: its smooth voicing, else a standalone one. */
function voicingFor(name: string, c: Chord, ctx: VoicingContext): Voicing | null {
  const v = ctx.voicings.get(name) ?? standaloneVoicing(c);
  return v && respell(v, ctx.flats);
}

const midis = (v: Voicing) => v.notes.map((n) => n.midi);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function openChordSheet(name: string, ctx: VoicingContext): void {
  const c = parseChord(name);
  const content = h('div', { class: 'chord-detail' });
  const v = c ? voicingFor(name, c, ctx) : null;
  if (!c || !v) {
    content.append(h('h2', {}, name), h('p', {}, 'Not a recognised chord.'));
    openSheet(content, 'chord-sheet');
    return;
  }
  const span: [number, number] = [Math.min(ctx.span[0], v.notes[0].midi), Math.max(ctx.span[1], v.notes[v.notes.length - 1].midi)];
  content.append(
    h('h2', {}, formatChord(c)),
    h('p', { class: 'notes' }, v.notes.map((n) => `${n.name}${Math.floor(n.midi / 12) - 1}`).join(' · ')),
    h(
      'p',
      { class: 'voicing-info' },
      c.bass !== undefined ? `${v.notes[0].name} in the bass` : INVERSION_NAMES[v.inversion] ?? '',
      ` · left hand ${fingering(v).join('-')}`,
    ),
    renderKeyboard(v.notes, { span, labels: true, className: 'big' }),
    h(
      'p',
      { class: 'legend' },
      h('span', { class: 'dot root' }),
      ' root  ',
      h('span', { class: 'dot tone' }),
      ' chord tone',
      c.bass !== undefined ? h('span', {}, '  ', h('span', { class: 'dot bass' }), ' bass') : null,
    ),
  );
  if (!c.understood) content.append(h('p', { class: 'hint' }, `“${c.suffix}” isn’t fully recognised; showing the basic triad.`));

  // Where this chord goes next in the song, and what the hand has to do.
  const next = [...(ctx.transitions.get(name) ?? new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (next.length) {
    const list = h('ul', { class: 'moves' });
    for (const [to, count] of next) {
      const tv = ctx.voicings.get(to);
      if (!tv) continue;
      const mv = moveBetween(midis(v), midis(tv));
      const keep = tv.notes.filter((n) => mv.held.includes(n.midi)).map((n) => n.name);
      list.append(
        h(
          'li',
          {},
          h(
            'div',
            { class: 'move-text' },
            h('span', { class: 'move-to' }, `→ ${to}`),
            h('span', { class: 'move-count' }, ` ×${count}`),
            h(
              'div',
              { class: 'move-sub' },
              mv.moved === 0 ? 'no fingers move' : `move ${plural(mv.moved, 'finger')}`,
              keep.length ? ` · keep ${keep.join(' ')}` : '',
            ),
          ),
          renderKeyboard(tv.notes, { span, className: 'mini', held: mv.held }),
        ),
      );
    }
    content.append(h('h3', { class: 'moves-title' }, 'Next in this song'), list);
  }
  openSheet(content, 'chord-sheet');
}

/**
 * Small popover above (or below) the tapped chord: name + keyboard coloured like a diff against the
 * chord played before it (green press, grey stay, yellow same key / new finger, red lift).
 * Tap it for the full details.
 */
function openChordTip(
  anchor: HTMLElement,
  name: string,
  prevName: string | null,
  ctx: VoicingContext,
  onStep: (step: 1 | -1) => void,
  hasPrev: boolean,
  hasNext: boolean,
): void {
  const c = parseChord(name);
  const v = c ? voicingFor(name, c, ctx) : null;
  const content = h('div', { class: 'chord-tip-body' });
  if (!c || !v) {
    content.append(h('div', { class: 'tip-name' }, name), h('div', { class: 'tip-notes' }, 'Not a recognised chord'));
  } else {
    const pc = prevName ? parseChord(prevName) : null;
    const pv = pc && prevName ? voicingFor(prevName, pc, ctx) : null;
    const diff = chordDiff(pv, v);
    const all = diff.map((d) => d.midi);
    const span: [number, number] = [Math.min(ctx.span[0], ...all), Math.max(ctx.span[1], ...all)];
    const marks = new Map(diff.map((d) => [d.midi, `k-${d.change}`]));
    const fingers = new Map(diff.filter((d) => d.finger !== undefined).map((d) => [d.midi, d.finger!]));
    content.append(
      h(
        'div',
        { class: 'tip-head' },
        h('span', { class: 'tip-name' }, formatChord(c)),
        h('span', { class: 'tip-notes' }, pv && prevName ? `from ${prevName}` : v.notes.map((n) => n.name).join(' ')),
      ),
      h(
        'div',
        { class: 'tip-kb-row' },
        h('span', { class: `tip-step${hasPrev ? '' : ' off'}`, 'aria-hidden': 'true' }, '‹'),
        renderKeyboard(v.notes, { span, labels: true, className: 'tip-kb', marks, fingers }),
        h('span', { class: `tip-step${hasNext ? '' : ' off'}`, 'aria-hidden': 'true' }, '›'),
      ),
    );
  }
  const close = openPopover(anchor, content, 'chord-tip');
  // Tap the left third for the previous chord, the right third for the next, the middle for details.
  content.addEventListener('click', (e) => {
    const r = content.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (x < 1 / 3) return void setTimeout(() => onStep(-1));
    if (x > 2 / 3) return void setTimeout(() => onStep(1));
    close();
    openChordSheet(name, ctx);
  });
}

/** The nearest chord before `el` in the sheet with a different name (the chord the hand comes from). */
function previousChord(sheet: HTMLElement, el: HTMLElement): string | null {
  const all = [...sheet.querySelectorAll<HTMLElement>('[data-chord]')];
  for (let i = all.indexOf(el) - 1; i >= 0; i--) {
    const n = all[i].dataset.chord;
    if (n && n !== el.dataset.chord) return n;
  }
  return null;
}

export async function songView(root: HTMLElement, url: string): Promise<void> {
  root.classList.add('song-page');
  const back = iconButton(icon.back, 'Back', () => (history.length > 1 ? history.back() : (location.hash = '#/search')));
  const titleBox = h('div', { class: 'song-title' }, h('div', { class: 'title' }, 'Loading…'));
  const bar = h('header', { class: 'topbar song-bar' }, back, titleBox);
  const body = h('div', { class: 'song-body' }, h('div', { class: 'loading' }, h('div', { class: 'spinner' })));
  root.append(bar, body);

  let loaded: Awaited<ReturnType<typeof loadSong>>;
  try {
    loaded = await loadSong(url);
  } catch (e) {
    clear(body);
    body.append(
      h('p', { class: 'empty' }, `Could not load this song: ${e instanceof Error ? e.message : e}`),
      h('button', { class: 'btn', onclick: (() => location.reload()) as EventListener }, 'Retry'),
    );
    return;
  }

  const song = loaded.song;
  const lines = parseSheet(song.content);
  let favorite = loaded.favorite;

  // Title + favorite.
  clear(titleBox);
  titleBox.append(h('div', { class: 'title' }, song.title), h('div', { class: 'sub' }, song.artist));
  const favBtn = iconButton(icon.star, 'Save to favorites', async () => {
    favorite = !favorite;
    if (favorite) await saveFavorite(song, 0);
    else await removeFavorite(song.url);
    favBtn.classList.toggle('active', favorite);
    toast(favorite ? 'Saved for offline use' : 'Removed from favorites');
  });
  favBtn.classList.toggle('active', favorite);
  bar.append(favBtn);

  const sheet = h('div', { class: 'sheet-text' });
  const keyRef = song.key || distinctChords(lines)[0];
  const voicings = buildVoicings(chordSequence(lines), keyRef);
  sheet.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-chord]');
    if (el) showTip(el);
  });

  function showTip(el: HTMLElement): void {
    if (!el.dataset.chord) return;
    const all = [...sheet.querySelectorAll<HTMLElement>('[data-chord]')];
    const i = all.indexOf(el);
    openChordTip(el, el.dataset.chord, previousChord(sheet, el), voicings, (step) => {
      const next = all[i + step];
      if (!next) return;
      // Keep the chord (and the tooltip above it) on screen.
      const r = next.getBoundingClientRect();
      if (r.top < 160 || r.bottom > window.innerHeight - 40) next.scrollIntoView({ block: 'center', behavior: 'smooth' });
      showTip(next);
    }, i > 0, i < all.length - 1);
  }

  // Re-fit chord spacing when the width changes (rotation, split screen) or fonts finish loading.
  let fittedWidth = 0;
  new ResizeObserver(() => {
    if (!sheet.isConnected || sheet.clientWidth === fittedWidth) return;
    fittedWidth = sheet.clientWidth;
    fitChords(sheet);
  }).observe(sheet);
  void document.fonts?.ready.then(() => sheet.isConnected && fitChords(sheet));

  clear(body);
  body.append(sheet);
  sheet.append(renderSheet(lines, { transpose: 0, preferFlats: spellingForTranspose(keyRef, 0) }));
  fitChords(sheet);
}
