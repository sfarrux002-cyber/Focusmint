import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = process.env.CAPACITOR_SERVER_URL || 'https://focusmint-six.vercel.app';
const isLocalHttp = serverUrl.startsWith('http://');

const config: CapacitorConfig = {
  appId: 'app.focusmint.timebank',
  appName: 'FocusMint',
  webDir: 'capacitor-www',
  backgroundColor: '#090D16',
  server: {
    url: serverUrl,
    cleartext: isLocalHttp,
    androidScheme: 'https',
    allowNavigation: ['focusmint-six.vercel.app', '*.vercel.app', '*.supabase.co'],
  },
  android: {
    allowMixedContent: isLocalHttp,
    webContentsDebuggingEnabled: true,
  },
};

export default config;
