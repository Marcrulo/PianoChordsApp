// Recently opened songs, newest first. Only links are stored; favorites hold the offline copies.
import type { Song } from '../scraper/ug';
import { getJsonValue, setJsonValue } from './kv';

export type Recent = Pick<Song, 'url' | 'title' | 'artist'>;

const KEY = 'recents.v1';
const MAX = 10;

export function listRecents(): Promise<Recent[]> {
  return getJsonValue<Recent[]>(KEY, []);
}

export async function addRecent({ url, title, artist }: Recent): Promise<void> {
  const others = (await listRecents()).filter((r) => r.url !== url);
  await setJsonValue(KEY, [{ url, title, artist }, ...others].slice(0, MAX));
}
