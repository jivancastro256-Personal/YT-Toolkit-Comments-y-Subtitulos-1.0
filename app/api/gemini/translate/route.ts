import { GoogleGenAI, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { getResolvedServerSecrets } from '@/lib/server-script-config';

const LANGUAGE_NAME_MAP: Record<string, string> = {
  en: 'Inglés',
  es: 'Español',
  fr: 'Francés',
  pt: 'Portugués',
  it: 'Italiano',
  ru: 'Ruso',
  de: 'Alemán',
};

function resolveLanguageName(lang?: string): string {
  if (!lang || !lang.trim()) return 'Español';
  const normalized = lang.trim().toLowerCase();
  const base = normalized.split('-')[0];
  return LANGUAGE_NAME_MAP[normalized] || LANGUAGE_NAME_MAP[base] || lang.trim();
}

export async function POST(req: NextRequest) {
  try {
    const apiKey = getResolvedServerSecrets().geminiApiKey;
    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          error: 'No se encontró la clave de Gemini. Configúrala en Configuración > Proveedores de IA.',
        },
        { status: 500 }
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const body = await req.json();
    const { text, phrases, targetLanguage, sourceLanguage } = body as {
      text?: string;
      phrases?: string[];
      targetLanguage?: string;
      sourceLanguage?: string;
    };

    const resolvedTarget = resolveLanguageName(targetLanguage);
    const resolvedSource = sourceLanguage ? resolveLanguageName(sourceLanguage) : 'el idioma original';

    if (!text && (!phrases || phrases.length === 0)) {
      return NextResponse.json(
        { success: false, error: 'Se requiere texto o lista de frases para traducir.' },
        { status: 400 }
      );
    }

    if (text) {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Traduce el siguiente texto desde ${resolvedSource} al idioma ${resolvedTarget} de forma natural, precisa y fluida.\n\nTexto original:\n"${text}"`,
        config: {
          systemInstruction:
            'Eres un traductor profesional. Devuelve únicamente la traducción directa en el idioma solicitado, sin comillas envolventes ni explicaciones adicionales.',
        },
      });

      const translated = (response.text || '').trim().replace(/^["']|["']$/g, '');
      return NextResponse.json({ success: true, translation: translated });
    }

    if (phrases && phrases.length > 0) {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Traduce cada una de las ${phrases.length} frases desde ${resolvedSource} al idioma ${resolvedTarget}. Mantén exactamente el mismo orden y devuelve exactamente ${phrases.length} elementos en el arreglo JSON.\n\nFrases:\n${JSON.stringify(phrases)}`,
        config: {
          systemInstruction:
            'Eres un traductor experto de subtítulos y transcripciones de video. Traduce cada segmento al idioma destino manteniendo un tono natural y fiel al contenido original. Nunca combines ni omitas elementos; el arreglo JSON devuelto debe tener exactamente la misma cantidad de elementos que la entrada.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.STRING,
            },
          },
        },
      });

      let clean = (response.text || '').trim();
      if (clean.startsWith('```json')) {
        clean = clean.replace(/^```json\s*/i, '').replace(/\s*```$/, '');
      } else if (clean.startsWith('```')) {
        clean = clean.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }

      const parsed = JSON.parse(clean);
      if (!Array.isArray(parsed)) {
        throw new Error('La respuesta de Gemini no devolvió un arreglo válido de traducciones.');
      }

      const normalizedTranslations = phrases.map((original, idx) => {
        const candidate = parsed[idx];
        return typeof candidate === 'string' && candidate.trim().length > 0
          ? candidate.trim()
          : original;
      });

      return NextResponse.json({
        success: true,
        targetLanguage: resolvedTarget,
        translations: normalizedTranslations,
      });
    }

    return NextResponse.json({ success: false, error: 'Parámetros inválidos' }, { status: 400 });
  } catch (error: unknown) {
    const err = error as Error;
    console.error('Error en /api/gemini/translate:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Error al traducir con la API de Gemini.' },
      { status: 500 }
    );
  }
}

