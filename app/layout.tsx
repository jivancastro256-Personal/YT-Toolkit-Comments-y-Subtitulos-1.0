import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import './globals.css';
import { PWARegister } from '@/components/PWARegister';
import { OfflineIndicator } from '@/components/OfflineIndicator';
import { MobileMiniPlayerProvider } from '@/components/MobileMiniPlayerContext';
import { MobileFloatingMiniPlayer } from '@/components/MobileFloatingMiniPlayer';

const THEME_INIT_SCRIPT = `(function(){try{var m=window.matchMedia('(max-width: 767px)').matches;var k=m?'yt_setting_yt_theme_mobile':'yt_setting_yt_theme_desktop';var s=localStorage.getItem(k);var t=(s==='light'||s==='dark')?s:(m?'dark':'light');var r=document.documentElement;if(t==='dark'){r.classList.add('dark');r.style.colorScheme='dark';}else{r.classList.remove('dark');r.style.colorScheme='light';}}catch(e){}})();`;

export const viewport: Viewport = {
  themeColor: '#0F0F0F',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  applicationName: 'YT Content',
  title: 'YT Content — Inspector, Miniaturas, Transcripción e IA',
  description: 'Herramienta profesional para creadores de YouTube: extracción de metadatos reales, miniaturas en máxima resolución, transcripciones sincronizadas y repurposing con IA.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'YT Content',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icon-64.png', sizes: '64x64', type: 'image/png' },
      { url: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    title: 'YT Content',
    description: 'Herramienta profesional para creadores de YouTube: extracción de metadatos reales, miniaturas en máxima resolución, transcripciones sincronizadas y repurposing con IA.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'YT Content',
    description: 'Herramienta profesional para creadores de YouTube: extracción de metadatos reales, miniaturas en máxima resolución, transcripciones sincronizadas y repurposing con IA.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body className="min-h-screen bg-white text-[#121111] dark:bg-slate-950 dark:text-slate-100 antialiased selection:bg-[#2848F0] selection:text-white dark:selection:bg-rose-500 font-sans" suppressHydrationWarning>
        <Script id="yt-theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <PWARegister />
        <MobileMiniPlayerProvider>
          {children}
          <MobileFloatingMiniPlayer />
        </MobileMiniPlayerProvider>
        <OfflineIndicator />
      </body>
    </html>
  );
}
