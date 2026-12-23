// Text GET that works both natively (CapacitorHttp, no CORS) and in the dev browser (Vite proxy).
import { Capacitor, CapacitorHttp } from '@capacitor/core';

export const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 15; SM-S931B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

/** Dev-proxy prefixes configured in vite.config.ts. */
const DEV_PROXY: [string, string][] = [
  ['https://www.ultimate-guitar.com', '/_ugwww'],
  ['https://tabs.ultimate-guitar.com', '/_ugtabs'],
  ['https://lrclib.net', '/_lrclib'],
];

export const isNative = (): boolean => Capacitor.isNativePlatform();

function devUrl(url: string): string {
  for (const [origin, prefix] of DEV_PROXY) {
    if (url.startsWith(origin)) return prefix + url.slice(origin.length);
  }
  return url;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
}

export async function getText(url: string, headers: Record<string, string> = {}): Promise<string> {
  if (isNative()) {
    const res = await CapacitorHttp.get({
      url,
      headers: { 'User-Agent': MOBILE_UA, ...headers },
      responseType: 'text',
      connectTimeout: 15000,
      readTimeout: 20000,
    });
    if (res.status < 200 || res.status >= 300) throw new HttpError(res.status, url);
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
  }
  const res = await fetch(devUrl(url), { headers });
  if (!res.ok) throw new HttpError(res.status, url);
  return res.text();
}

export async function getJson<T>(url: string): Promise<T> {
  return JSON.parse(await getText(url, { Accept: 'application/json' })) as T;
}
