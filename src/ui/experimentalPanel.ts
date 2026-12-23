// Bottom sheet for the experimental on-device chord detection.
import { clearDetection, enrich, runDetection } from '../experimental/pipeline';
import { ytAvailable } from '../experimental/ytAudio';
import type { AiMode } from '../sheet/render';
import { clear, h, openSheet } from './dom';
import type { SongState } from './songView';

interface Callbacks {
  onChange: () => void;
  onApplyShift: (n: number) => void;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

let running = false;

export function openExperimentalPanel(st: SongState, cb: Callbacks): void {
  const box = h('div', { class: 'exp' });
  const close = openSheet(box, 'exp-sheet');

  const render = () => {
    clear(box);
    box.append(
      h('h2', {}, 'AI chord detection ', h('span', { class: 'badge' }, 'experimental')),
      h(
        'p',
        { class: 'hint' },
        'Finds the song on YouTube, detects chords on this phone (major/minor only), and lines them up with the lyrics using LRCLIB’s synced lyrics.',
      ),
    );
    const d = st.detection;
    if (!d) {
      if (!ytAvailable()) box.append(h('p', { class: 'warn' }, 'Only available in the Android app (YouTube audio needs the native plugin).'));
      box.append(
        h('button', { class: 'btn primary', disabled: !ytAvailable() || running, onclick: run as EventListener }, running ? 'Running…' : 'Detect chords'),
      );
      return;
    }

    const c = d.comparison;
    const modes: [AiMode, string][] = [
      ['hidden', 'Hidden'],
      ['compare', 'Compare'],
      ['ai', 'AI only'],
    ];
    box.append(
      h(
        'div',
        { class: 'seg-ctl', role: 'radiogroup', 'aria-label': 'AI chord display' },
        ...modes.map(([m, label]) =>
          h(
            'button',
            {
              class: st.aiMode === m ? 'on' : '',
              role: 'radio',
              'aria-checked': String(st.aiMode === m),
              onclick: (() => {
                st.aiMode = m;
                cb.onChange();
                render();
              }) as EventListener,
            },
            label,
          ),
        ),
      ),
      h(
        'dl',
        { class: 'stats' },
        h('dt', {}, 'Line agreement'),
        h('dd', {}, c.lineAgreement !== null ? `${pct(c.lineAgreement)} over ${c.comparedLines} lines` : '—'),
        h('dt', {}, 'Chord-set similarity'),
        h('dd', {}, pct(c.histogramScore)),
        h('dt', {}, 'Key offset'),
        h(
          'dd',
          {},
          c.bestShift === 0 ? 'Same key as the sheet' : `Recording is ${signed(c.bestShift)} semitones from the sheet`,
          c.bestShift !== 0
            ? h('button', { class: 'btn small', onclick: (() => (cb.onApplyShift(c.bestShift), close())) as EventListener }, 'Transpose to match')
            : null,
        ),
        h('dt', {}, 'Lyrics aligned'),
        h('dd', {}, d.lyricsFound ? `${d.alignment.matchedLines} / ${d.alignment.totalLyricLines} lines` : 'No synced lyrics found'),
        h('dt', {}, 'Audio'),
        h(
          'dd',
          {},
          `${d.video.title} (${mmss(d.video.durationSec)})`,
          d.durationMatched ? '' : h('div', { class: 'warn' }, 'Length differs from the synced lyrics, so timing may be off.'),
        ),
        h('dt', {}, 'Analysis'),
        h('dd', {}, `${d.segments.length} chord changes in ${(d.analysisMs / 1000).toFixed(1)} s`),
      ),
      h(
        'details',
        { class: 'timeline' },
        h('summary', {}, 'Detected progression'),
        h('div', { class: 'tl' }, ...d.segments.map((s) => h('span', { class: 'tl-item' }, h('b', {}, s.chord), ` ${mmss(s.start)}`))),
      ),
      h(
        'div',
        { class: 'row-btns' },
        h('button', { class: 'btn', disabled: running, onclick: run as EventListener }, 'Re-run'),
        h(
          'button',
          {
            class: 'btn',
            onclick: (async () => {
              await clearDetection(st.song.url);
              st.detection = null;
              st.aiMode = 'hidden';
              cb.onChange();
              render();
            }) as EventListener,
          },
          'Clear',
        ),
      ),
    );
  };

  async function run(): Promise<void> {
    if (running) return;
    running = true;
    clear(box);
    const step = h('p', { class: 'step' }, 'Starting…');
    const bar = h('progress', { max: 1 });
    box.append(h('h2', {}, 'Detecting chords…'), step, bar);
    try {
      const d = await runDetection(st.song, (s, f) => {
        step.textContent = s;
        if (f === undefined) bar.removeAttribute('value');
        else bar.value = f;
      });
      st.detection = enrich(d, st.lines);
      st.aiMode = 'compare';
      cb.onChange();
    } catch (e) {
      box.append(h('p', { class: 'warn' }, `Failed: ${e instanceof Error ? e.message : e}`));
      running = false;
      box.append(h('button', { class: 'btn', onclick: render as EventListener }, 'Back'));
      return;
    }
    running = false;
    render();
  }

  render();
}
