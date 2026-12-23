/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// Mobile Chrome UA: the site serves simple server-rendered HTML to mobile browsers.
const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 15; SM-S931B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const proxy = (target: string, prefix: string) => ({
  target,
  changeOrigin: true,
  rewrite: (p: string) => p.replace(new RegExp(`^${prefix}`), ''),
  headers: { 'User-Agent': MOBILE_UA },
});

export default defineConfig({
  base: './',
  server: {
    host: true,
    // Dev-only CORS workaround. On the phone, CapacitorHttp makes native requests instead.
    proxy: {
      '/_ugwww': proxy('https://www.ultimate-guitar.com', '/_ugwww'),
      '/_ugtabs': proxy('https://tabs.ultimate-guitar.com', '/_ugtabs'),
      '/_lrclib': proxy('https://lrclib.net', '/_lrclib'),
    },
  },
  build: { target: 'es2022', outDir: 'dist' },
  worker: { format: 'es' },
  test: { environment: 'jsdom', include: ['test/**/*.test.ts'] },
});
