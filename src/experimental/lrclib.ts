// Time-synced lyrics from LRCLIB (https://lrclib.net), a free public lyrics API.
import { getJson, HttpError } from '../net/http';

export interface LrcLine {
  time: number;
  text: string;
}

export interface TimedLyrics {
  artist: string;
  title: string;
  duration: number;
  lines: LrcLine[];
}

interface LrclibRecord {
  trackName: string;
  artistName: string;
  duration: number;
  instrumental: boolean;
  syncedLyrics: string | null;
}

/** Parse LRC text. Lines with several timestamps are repeated; empty lines are kept as breaks. */
export function parseLrc(lrc: string): LrcLine[] {
  const out: LrcLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[\d+:\d+(?:\.\d+)?\]/g, '').trim();
    for (const s of stamps) out.push({ time: Number(s[1]) * 60 + Number(s[2]), text });
  }
  return out.sort((a, b) => a.time - b.time);
}

function toTimed(r: LrclibRecord): TimedLyrics | null {
  if (!r.syncedLyrics) return null;
  return { artist: r.artistName, title: r.trackName, duration: r.duration, lines: parseLrc(r.syncedLyrics) };
}

const BASE = 'https://lrclib.net/api';

export async function fetchTimedLyrics(artist: string, title: string): Promise<TimedLyrics | null> {
  const q = `artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}`;
  try {
    const exact = toTimed(await getJson<LrclibRecord>(`${BASE}/get?${q}`));
    if (exact) return exact;
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 404)) throw e;
  }
  const list = await getJson<LrclibRecord[]>(`${BASE}/search?${q}`);
  for (const r of list) {
    const t = toTimed(r);
    if (t) return t;
  }
  return null;
}
