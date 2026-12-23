// Bridge to the native YtAudio plugin (android/.../ytaudio/YtAudioPlugin.java, NewPipeExtractor).
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface YtVideo {
  url: string;
  title: string;
  uploader: string;
  durationSec: number;
}

interface YtAudioPlugin {
  search(o: { query: string }): Promise<{ results: YtVideo[] }>;
  downloadAudio(o: { url: string }): Promise<{ path: string; mimeType: string; bytes: number }>;
}

const YtAudio = registerPlugin<YtAudioPlugin>('YtAudio');

export const ytAvailable = (): boolean => Capacitor.isNativePlatform();

export async function searchVideos(query: string): Promise<YtVideo[]> {
  return (await YtAudio.search({ query })).results;
}

/**
 * Prefer a video whose length matches the synced lyrics (same recording, so timestamps line up).
 * Returns the pick and whether the duration matched.
 */
export function pickVideo(videos: YtVideo[], lyricsDuration: number | null): { video: YtVideo; matched: boolean } | null {
  if (!videos.length) return null;
  if (lyricsDuration) {
    const exact = videos.find((v) => Math.abs(v.durationSec - lyricsDuration) <= 3);
    if (exact) return { video: exact, matched: true };
  }
  const plausible = videos.find((v) => v.durationSec > 60 && v.durationSec < 900) ?? videos[0];
  return { video: plausible, matched: false };
}

/** Download the audio stream natively and return its bytes. */
export async function downloadAudio(url: string): Promise<ArrayBuffer> {
  const { path } = await YtAudio.downloadAudio({ url });
  const res = await fetch(Capacitor.convertFileSrc(path));
  if (!res.ok) throw new Error(`Could not read downloaded audio (${res.status})`);
  return res.arrayBuffer();
}
