// Favorite songs, stored with their full sheet so they open offline.
import type { Song } from '../scraper/ug';
import { getJsonValue, setJsonValue } from './kv';

export interface Favorite extends Song {
  savedAt: number;
  /** Last transpose the user picked for this song. */
  transpose?: number;
}

const KEY = 'favorites.v1';

export async function listFavorites(): Promise<Favorite[]> {
  const all = await getJsonValue<Favorite[]>(KEY, []);
  return all.sort((a, b) => b.savedAt - a.savedAt);
}

export async function getFavorite(url: string): Promise<Favorite | undefined> {
  return (await listFavorites()).find((f) => f.url === url);
}

export async function saveFavorite(song: Song, transpose = 0): Promise<void> {
  const all = (await listFavorites()).filter((f) => f.url !== song.url);
  all.push({ ...song, savedAt: Date.now(), transpose });
  await setJsonValue(KEY, all);
}

export async function updateFavoriteTranspose(url: string, transpose: number): Promise<void> {
  const all = await listFavorites();
  const f = all.find((x) => x.url === url);
  if (!f) return;
  f.transpose = transpose;
  await setJsonValue(KEY, all);
}

export async function removeFavorite(url: string): Promise<void> {
  await setJsonValue(KEY, (await listFavorites()).filter((f) => f.url !== url));
}
