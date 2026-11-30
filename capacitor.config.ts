import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ytcontent2.app',
  appName: 'YT Content 2',
  webDir: 'capacitor-www',
  server: {
    url: 'https://yt-toolkit-gamma.vercel.app/',
    cleartext: false,
    allowNavigation: [
      'yt-toolkit-gamma.vercel.app',
      '*.vercel.app',
      '*.youtube.com',
      'youtube.com',
      'youtu.be',
      '*.ytimg.com',
      '*.googlevideo.com',
      '*.supabase.co',
    ],
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0F0F0F',
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'disable',
    },
  },
};

export default config;
