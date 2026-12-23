import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pianochords.app',
  appName: 'Piano Chords',
  webDir: 'dist',
  plugins: {
    // Route fetch/XHR through native HTTP so scraping is not blocked by CORS.
    CapacitorHttp: { enabled: true },
  },
};

export default config;
