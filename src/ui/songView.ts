import { formatChord, parseChord, reduceChord, spelledNotes, spellingForTranspose, transposeName } from '../music/chord';
import { renderKeyboard } from '../piano/keyboard';
import { fetchSong, type Song } from '../scraper/ug';
import { distinctChords, parseSheet, type SheetLine } from '../sheet/parser';
import { renderSheet, type AiChord, type AiMode } from '../sheet/render';
import { getFavorite, removeFavorite, saveFavorite, updateFavoriteTranspose } from '../store/favorites';
import { getJsonValue, setJsonValue } from '../store/kv';
import { cachedDetection, enrich, type DetectionView } from '../experimental/pipeline';
import { clear, h, icon, iconButton, openSheet, toast } from './dom';
import { openExperimentalPanel } from './experimentalPanel';

const memCache = new Map<string, Song>();
const FONT_KEY = 'settings.fontSize';
const MIN_FONT = 12;
const MAX_FONT = 28;

export interface SongState {
  song: Song;
  lines: SheetLine[];
  transpose: number;
  fontSize: number;
  favorite: boolean;
  detection: DetectionView | null;
  aiMode: AiMode;
}

async function loadSong(url: string): Promise<{ song: Song; favTranspose?: number; favorite: boolean }> {
  const fav = await getFavorite(url);
  if (fav) return { song: fav, favTranspose: fav.transpose, favorite: true };
  const cached = memCache.get(url);
  if (cached) return { song: cached, favorite: false };
  const song = await fetchSong(url);
  memCache.set(url, song);
  return { song, favorite: false };
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** AI chords re-expressed in the sheet's key, flagged when they agree with the sheet line. */
function aiForDisplay(st: SongState): Map<number, AiChord[]> | undefined {
  const d = st.detection;
  if (!d) return undefined;
  const shift = -d.comparison.bestShift;
  const out = new Map<number, AiChord[]>();
  d.alignment.chords.forEach((chords, index) => {
    const line = st.lines[index];
    const sheetBins = new Set<number>();
    if (line?.kind === 'pair') {
      for (const t of line.tokens) {
        const c = t.chord ? parseChord(t.text) : null;
        if (c) {
          const r = reduceChord(c);
          sheetBins.add(r.root + (r.minor ? 12 : 0));
        }
      }
    }
    out.set(
      index,
      chords.map((a) => {
        const name = transposeName(a.name, shift);
        const c = parseChord(name);
        const r = c ? reduceChord(c) : null;
        return { ...a, name, match: sheetBins.size ? !!r && sheetBins.has(r.root + (r.minor ? 12 : 0)) : undefined };
      }),
    );
  });
  return out;
}

function openChordSheet(name: string): void {
  const c = parseChord(name);
  const content = h('div', { class: 'chord-detail' });
  if (!c) {
    content.append(h('h2', {}, name), h('p', {}, 'Not a recognised chord.'));
  } else {
    content.append(
      h('h2', {}, formatChord(c)),
      h('p', { class: 'notes' }, spelledNotes(c).map((n) => n.name).join(' · ')),
      renderKeyboard(c, { octaves: 2, labels: true, className: 'big' }),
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
  }
  openSheet(content, 'chord-sheet');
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

  const lines = parseSheet(loaded.song.content);
  const cached = await cachedDetection(loaded.song.url);
  const st: SongState = {
    song: loaded.song,
    lines,
    transpose: loaded.favTranspose ?? 0,
    fontSize: await getJsonValue(FONT_KEY, 17),
    favorite: loaded.favorite,
    detection: cached ? enrich(cached, lines) : null,
    aiMode: cached ? 'compare' : 'hidden',
  };

  // Title + actions.
  clear(titleBox);
  titleBox.append(h('div', { class: 'title' }, st.song.title), h('div', { class: 'sub' }, st.song.artist));
  const favBtn = iconButton(icon.star, 'Save to favorites', async () => {
    st.favorite = !st.favorite;
    if (st.favorite) await saveFavorite(st.song, st.transpose);
    else await removeFavorite(st.song.url);
    favBtn.classList.toggle('active', st.favorite);
    toast(st.favorite ? 'Saved for offline use' : 'Removed from favorites');
  });
  favBtn.classList.toggle('active', st.favorite);
  const moreBtn = iconButton(icon.more, 'More', () =>
    openExperimentalPanel(st, {
      onChange: () => renderAll(),
      onApplyShift: (n) => setTranspose(n),
    }),
  );
  bar.append(favBtn, moreBtn);

  // Toolbar.
  const tVal = h('span', { class: 'tval' });
  const keyLbl = h('span', { class: 'key' });
  const setTranspose = (n: number) => {
    st.transpose = ((((n + 6) % 12) + 12) % 12) - 6; // keep in -6..+5
    if (st.favorite) void updateFavoriteTranspose(st.song.url, st.transpose);
    renderAll();
  };
  const setFont = (n: number) => {
    st.fontSize = Math.min(MAX_FONT, Math.max(MIN_FONT, n));
    void setJsonValue(FONT_KEY, st.fontSize);
    sheet.style.fontSize = `${st.fontSize}px`;
  };
  const toolbar = h(
    'div',
    { class: 'toolbar' },
    h(
      'div',
      { class: 'group', role: 'group', 'aria-label': 'Transpose' },
      h('button', { class: 'tb', 'aria-label': 'Transpose down', onclick: (() => setTranspose(st.transpose - 1)) as EventListener }, '−'),
      h('button', { class: 'tb tval-btn', 'aria-label': 'Reset transpose', onclick: (() => setTranspose(0)) as EventListener }, tVal),
      h('button', { class: 'tb', 'aria-label': 'Transpose up', onclick: (() => setTranspose(st.transpose + 1)) as EventListener }, '+'),
    ),
    keyLbl,
    h(
      'div',
      { class: 'group', role: 'group', 'aria-label': 'Text size' },
      h('button', { class: 'tb small', 'aria-label': 'Smaller text', onclick: (() => setFont(st.fontSize - 1)) as EventListener }, 'A'),
      h('button', { class: 'tb', 'aria-label': 'Larger text', onclick: (() => setFont(st.fontSize + 1)) as EventListener }, 'A'),
    ),
  );

  const aiBanner = h('div', { class: 'ai-banner' });
  const sheet = h('div', { class: 'sheet-text' });
  sheet.style.fontSize = `${st.fontSize}px`;
  const strip = h('div', { class: 'chord-strip', role: 'list', 'aria-label': 'Chords in this song' });

  const onChordTap = (e: Event) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-chord]');
    if (el?.dataset.chord) openChordSheet(el.dataset.chord);
  };
  sheet.addEventListener('click', onChordTap);
  strip.addEventListener('click', onChordTap);

  clear(body);
  body.append(toolbar, aiBanner, sheet);
  root.append(strip);

  const keyRef = st.song.key || distinctChords(st.lines)[0];

  function renderAll(): void {
    const preferFlats = spellingForTranspose(keyRef, st.transpose);
    tVal.textContent = st.transpose === 0 ? '0' : signed(st.transpose);
    keyLbl.textContent = st.song.key ? `Key ${transposeName(st.song.key, st.transpose, preferFlats)}` : '';

    clear(aiBanner);
    if (st.detection && st.aiMode !== 'hidden') {
      const c = st.detection.comparison;
      aiBanner.append(
        h('span', { class: 'ai-tag' }, 'AI'),
        ` ${c.lineAgreement !== null ? Math.round(c.lineAgreement * 100) + '% agree' : 'no aligned lines'}`,
        c.bestShift ? ` · audio is ${signed(c.bestShift)} st` : '',
        ' · placement approximate',
      );
    }
    aiBanner.hidden = !aiBanner.firstChild;

    clear(sheet);
    sheet.append(renderSheet(st.lines, { transpose: st.transpose, preferFlats, ai: aiForDisplay(st), aiMode: st.aiMode }));

    clear(strip);
    for (const name of distinctChords(st.lines)) {
      const shown = transposeName(name, st.transpose, preferFlats);
      const c = parseChord(shown);
      if (!c) continue;
      strip.append(
        h(
          'button',
          { class: 'strip-chord', 'data-chord': shown, role: 'listitem', 'aria-label': `Chord ${shown}` },
          h('span', { class: 'strip-name' }, shown),
          renderKeyboard(c, { octaves: 2, className: 'mini' }),
        ),
      );
    }
    strip.hidden = !strip.firstChild;
  }

  renderAll();
}
