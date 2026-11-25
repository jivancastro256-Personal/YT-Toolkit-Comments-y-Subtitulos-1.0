import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'YouTube Content Toolkit — Inspector, Miniaturas, Transcripción e IA',
  description: 'Herramienta profesional para creadores de YouTube: extracción de metadatos reales, miniaturas en máxima resolución, transcripciones sincronizadas y repurposing con IA.',
  openGraph: {
    title: 'YouTube Content Toolkit',
    description: 'Herramienta profesional para creadores de YouTube: extracción de metadatos reales, miniaturas en máxima resolución, transcripciones sincronizadas y repurposing con IA.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'YouTube Content Toolkit',
    description: 'Herramienta profesional para creadores de YouTube: extracción de metadatos reales, miniaturas en máxima resolución, transcripciones sincronizadas y repurposing con IA.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body className="min-h-screen bg-white text-[#121111] dark:bg-slate-950 dark:text-slate-100 antialiased selection:bg-[#2848F0] selection:text-white dark:selection:bg-rose-500 font-sans" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
