// Tiny JSON key-value store: Capacitor Preferences on device, localStorage in the browser.
import { Preferences } from '@capacitor/preferences';
import { isNative } from '../net/http';

export async function getJsonValue<T>(key: string, fallback: T): Promise<T> {
  const raw = isNative() ? (await Preferences.get({ key })).value : localStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function setJsonValue(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  if (isNative()) await Preferences.set({ key, value: raw });
  else localStorage.setItem(key, raw);
}

export async function removeValue(key: string): Promise<void> {
  if (isNative()) await Preferences.remove({ key });
  else localStorage.removeItem(key);
}
