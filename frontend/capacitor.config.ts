import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Android wrapper for the home-screen widget.
 *
 * The app loads the live Vercel site instead of a bundled copy, so:
 *  - /api/v1 calls stay same-origin through the Vercel proxy (auth cookies keep working),
 *  - every Vercel deploy updates the app without shipping a new APK.
 * `webDir` is still required by the Capacitor CLI; it holds a fallback build.
 */
const config: CapacitorConfig = {
  appId: 'com.gainingourlifeback.app',
  appName: 'Gaining Our Life Back',
  webDir: 'dist',
  server: {
    url: 'https://lifeback-beryl.vercel.app',
    cleartext: false,
  },
  android: {
    backgroundColor: '#0B0F20',
  },
};

export default config;
