import type { Metadata, Viewport } from 'next';
import './globals.css';
import { PWARegister } from '@/components/PWARegister';
import { OfflineIndicator } from '@/components/OfflineIndicator';

export const viewport: Viewport = {
  themeColor: '#FFFFFF',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  applicationName: 'YouTube Content Kit',
  title: 'Branding YouTube Content Kit 2.0 - Tema Claro',
  description: 'YouTube Content Kit 2.0: exploración de videos, miniaturas en máxima resolución, transcripciones sincronizadas y estudio de guiones con IA.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'YouTube Content Kit',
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
    title: 'Branding YouTube Content Kit 2.0 - Tema Claro',
    description: 'YouTube Content Kit 2.0: exploración de videos, miniaturas en máxima resolución, transcripciones sincronizadas y estudio de guiones con IA.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Branding YouTube Content Kit 2.0 - Tema Claro',
    description: 'YouTube Content Kit 2.0: exploración de videos, miniaturas en máxima resolución, transcripciones sincronizadas y estudio de guiones con IA.',
  },
};

const THEME_INIT_SCRIPT = `(function(){try{window.addEventListener('error',function(ev){var f=ev&&ev.filename?String(ev.filename):'';var s=ev&&ev.error&&ev.error.stack?String(ev.error.stack):'';if(f.indexOf('chrome-extension://')===0||f.indexOf('moz-extension://')===0||f.indexOf('safari-extension://')===0||s.indexOf('chrome-extension://')!==-1||s.indexOf('moz-extension://')!==-1||s.indexOf('safari-extension://')!==-1){ev.preventDefault();}},true);}catch(e){}try{var d=Object.getOwnPropertyDescriptor(window,'fetch');var p=!d&&typeof Window!=='undefined'?Object.getOwnPropertyDescriptor(Window.prototype,'fetch'):null;var src=d&&d.get&&!d.set&&d.configurable?d:(p&&p.get&&!p.set?p:null);if(src){var origGet=src.get;var hasOv=false;var ov;Object.defineProperty(window,'fetch',{configurable:true,enumerable:src.enumerable!==false,get:function(){return hasOv?ov:origGet.call(this);},set:function(v){hasOv=true;ov=v;}});}}catch(e){}try{var m=window.matchMedia('(max-width: 767px)').matches;var k=m?'yt_theme_mobile':'yt_theme_desktop';var s=window.localStorage.getItem(k);var t=(s==='light'||s==='dark')?s:'light';var r=document.documentElement;if(t==='dark'){r.classList.add('dark');r.style.colorScheme='dark';}else{r.classList.remove('dark');r.style.colorScheme='light';}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-white text-[#0F0F0F] dark:bg-[#0F0F0F] dark:text-[#F1F1F1] antialiased selection:bg-[#0F0F0F] selection:text-white dark:selection:bg-[#FF0000] dark:selection:text-white font-sans" suppressHydrationWarning>
        <PWARegister />
        {children}
        <OfflineIndicator />
      </body>
    </html>
  );
}
