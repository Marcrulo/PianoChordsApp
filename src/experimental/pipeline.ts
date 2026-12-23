// Orchestrates: synced lyrics -> YouTube audio -> on-device chord detection -> alignment -> comparison.
import type { Song } from '../scraper/ug';
import type { SheetLine } from '../sheet/parser';
import { getJsonValue, removeValue, setJsonValue } from '../store/kv';
import { alignChords, type Alignment } from './align';
import { compare, type Comparison } from './compare';
import type { DetectMessage, DetectRequest } from './chordDetect.worker';
import { fetchTimedLyrics, type LrcLine } from './lrclib';
import { framesToSegments, type ChordSegment } from './segments';
import { downloadAudio, pickVideo, searchVideos, ytAvailable, type YtVideo } from './ytAudio';

export const ANALYSIS_RATE = 22050;

export interface Detection {
  video: YtVideo;
  durationMatched: boolean;
  lyricsFound: boolean;
  lrc: LrcLine[];
  segments: ChordSegment[];
  analyzedAt: number;
  analysisMs: number;
}

export interface DetectionView extends Detection {
  alignment: Alignment;
  comparison: Comparison;
}

export type Progress = (step: string, fraction?: number) => void;

const cacheKey = (url: string) => 'detect.v1:' + url;

export function enrich(d: Detection, lines: SheetLine[]): DetectionView {
  const alignment = alignChords(lines, d.lrc, d.segments);
  return { ...d, alignment, comparison: compare(lines, d.segments, alignment.chords) };
}

export async function cachedDetection(url: string): Promise<Detection | null> {
  return getJsonValue<Detection | null>(cacheKey(url), null);
}

export async function clearDetection(url: string): Promise<void> {
  await removeValue(cacheKey(url));
}

/** Decode compressed audio to mono Float32 at ANALYSIS_RATE. */
export async function decodeMono(bytes: ArrayBuffer): Promise<Float32Array> {
  const probe = new OfflineAudioContext(1, 1, ANALYSIS_RATE);
  const buf = await probe.decodeAudioData(bytes);
  const out = new Float32Array(buf.length);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

export function detectChords(samples: Float32Array, onProgress?: (f: number) => void): Promise<ChordSegment[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./chordDetect.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<DetectMessage>) => {
      const m = ev.data;
      if (m.type === 'progress') onProgress?.(m.value);
      else {
        worker.terminate();
        if (m.type === 'done') resolve(framesToSegments(m.labels, m.strengths, m.hopSec));
        else reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'Chord detection worker failed'));
    };
    const req: DetectRequest = { samples, sampleRate: ANALYSIS_RATE };
    worker.postMessage(req, [samples.buffer]);
  });
}

export async function runDetection(song: Song, progress: Progress): Promise<Detection> {
  if (!ytAvailable()) throw new Error('YouTube audio is only available in the Android app, not in the browser.');

  progress('Finding synced lyrics…');
  const lyrics = await fetchTimedLyrics(song.artist, song.title).catch(() => null);

  progress('Searching YouTube…');
  const videos = await searchVideos(`${song.artist} ${song.title}`);
  const pick = pickVideo(videos, lyrics?.duration ?? null);
  if (!pick) throw new Error('No YouTube results');

  progress(`Downloading audio: ${pick.video.title}`);
  const bytes = await downloadAudio(pick.video.url);

  progress('Decoding audio…');
  const samples = await decodeMono(bytes);

  const t0 = performance.now();
  progress('Detecting chords…', 0);
  const segments = await detectChords(samples, (f) => progress('Detecting chords…', f));

  const d: Detection = {
    video: pick.video,
    durationMatched: pick.matched,
    lyricsFound: !!lyrics,
    lrc: lyrics?.lines ?? [],
    segments,
    analyzedAt: Date.now(),
    analysisMs: Math.round(performance.now() - t0),
  };
  await setJsonValue(cacheKey(song.url), d);
  return d;
}
