import { GoogleGenAI, Schema, ThinkingLevel, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_PAU_DETECTOR_PROMPT } from '@/lib/pau-prompt';
import { getResolvedServerSecrets } from '@/lib/server-script-config';
import { PauAnalysisResult } from '@/lib/types';

function createGeminiClient() {
  const apiKey = getResolvedServerSecrets().geminiApiKey;
  if (!apiKey) {
    throw new Error('Falta la clave de Gemini. Configúrala en Configuración > Proveedores de IA o en GEMINI_API_KEY.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ALLOWED_PRICES = [5, 9, 17, 27, 47];

function snapToAllowedPrice(price: number): number {
  if (ALLOWED_PRICES.includes(price)) return price;
  return ALLOWED_PRICES.reduce((prev, curr) =>
    Math.abs(curr - price) < Math.abs(prev - price) ? curr : prev
  );
}

const CANDIDATE_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

const MODEL_ALIAS_MAP: Record<string, string> = {
  'gemini-3.8-flash': 'gemini-4-hydrogen',
  'gemini-flash-latest': 'gemini-4-hydrogen',
  'gemini-4-hydrogen': 'gemini-4-hydrogen',
  'gemini-3.1-flash-lite': 'gemini-3.1-flash-lite',
};

const PAU_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    meta: {
      type: Type.OBJECT,
      properties: {
        comentarios_recibidos: { type: Type.INTEGER },
        comentarios_analizados: { type: Type.INTEGER },
        comentarios_descartados: { type: Type.INTEGER },
        idioma: { type: Type.STRING },
        confianza: { type: Type.STRING },
        notas: { type: Type.STRING, nullable: true },
      },
      required: ['idioma', 'confianza'],
    },
    avatar: {
      type: Type.OBJECT,
      properties: {
        nombre_ficticio: { type: Type.STRING },
        edad_aproximada: { type: Type.STRING, nullable: true },
        situacion_actual: { type: Type.STRING },
        nivel_conciencia: { type: Type.STRING, nullable: true },
        que_ha_intentado: { type: Type.ARRAY, items: { type: Type.STRING } },
        que_lo_bloquea: { type: Type.ARRAY, items: { type: Type.STRING } },
        que_quiere_conseguir: { type: Type.STRING },
        frase_caracteristica: { type: Type.STRING, nullable: true },
      },
      required: ['nombre_ficticio', 'situacion_actual', 'que_ha_intentado', 'que_lo_bloquea', 'que_quiere_conseguir'],
    },
    problema_principal: {
      type: Type.OBJECT,
      properties: {
        titulo: { type: Type.STRING },
        descripcion: { type: Type.STRING },
        urgencia: { type: Type.INTEGER },
        intensidad: { type: Type.INTEGER },
        frecuencia: { type: Type.STRING },
        menciones_estimadas: { type: Type.INTEGER },
        evidencia: { type: Type.ARRAY, items: { type: Type.STRING } },
        por_que_es_prioritario: { type: Type.STRING },
      },
      required: ['titulo', 'descripcion', 'urgencia', 'intensidad', 'frecuencia', 'menciones_estimadas', 'evidencia', 'por_que_es_prioritario'],
    },
    urgencia_general: {
      type: Type.OBJECT,
      properties: {
        nivel: { type: Type.INTEGER },
        senales: { type: Type.ARRAY, items: { type: Type.STRING } },
        explicacion: { type: Type.STRING },
      },
      required: ['nivel', 'senales', 'explicacion'],
    },
    emocion_raiz: {
      type: Type.OBJECT,
      properties: {
        emocion_dominante: { type: Type.STRING },
        intensidad: { type: Type.INTEGER },
        explicacion: { type: Type.STRING },
        evidencia: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['emocion_dominante', 'intensidad', 'explicacion', 'evidencia'],
    },
    problemas: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          titulo: { type: Type.STRING },
          descripcion: { type: Type.STRING },
          menciones_estimadas: { type: Type.INTEGER },
          intensidad: { type: Type.INTEGER },
          urgencia: { type: Type.INTEGER },
          frecuencia: { type: Type.STRING },
          citas: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['titulo', 'descripcion', 'menciones_estimadas', 'intensidad', 'urgencia', 'frecuencia', 'citas'],
      },
    },
    dolores: { type: Type.ARRAY, items: { type: Type.STRING } },
    miedos: { type: Type.ARRAY, items: { type: Type.STRING } },
    deseos: { type: Type.ARRAY, items: { type: Type.STRING } },
    que_ha_intentado: { type: Type.ARRAY, items: { type: Type.STRING } },
    voz_del_cliente: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          frase: { type: Type.STRING },
          traduccion_espanol: { type: Type.STRING, nullable: true },
          tema: { type: Type.STRING },
          likes: { type: Type.INTEGER },
          por_que_es_relevante: { type: Type.STRING },
        },
        required: ['frase', 'tema', 'likes', 'por_que_es_relevante'],
      },
    },
    dolor_futuro: {
      type: Type.OBJECT,
      properties: {
        descripcion: { type: Type.STRING },
        evidencia: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['descripcion', 'evidencia'],
    },
    disposicion_compra: {
      type: Type.OBJECT,
      properties: {
        nivel: { type: Type.STRING },
        nivel_numerico: { type: Type.INTEGER },
        senales: { type: Type.ARRAY, items: { type: Type.STRING } },
        motivo: { type: Type.STRING },
      },
      required: ['nivel', 'nivel_numerico', 'senales', 'motivo'],
    },
    brecha_mercado: {
      type: Type.OBJECT,
      properties: {
        saturacion: { type: Type.STRING },
        oportunidad: { type: Type.STRING },
        evidencia: { type: Type.ARRAY, items: { type: Type.STRING } },
        limitaciones: { type: Type.STRING, nullable: true },
        recomendacion: { type: Type.STRING },
      },
      required: ['saturacion', 'oportunidad', 'evidencia', 'recomendacion'],
    },
    ideas_pau: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          nombre: { type: Type.STRING },
          problema_que_resuelve: { type: Type.STRING },
          promesa: { type: Type.STRING },
          formato: { type: Type.STRING },
          resultado_visible: { type: Type.STRING },
          tiempo_resultado_dias: { type: Type.STRING },
          precio_sugerido_usd: { type: Type.INTEGER },
          urgencia: { type: Type.INTEGER },
          potencial_compra: { type: Type.INTEGER },
          potencial_comercial: { type: Type.INTEGER },
          por_que: { type: Type.STRING },
          evidencia_relacionada: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'nombre',
          'problema_que_resuelve',
          'promesa',
          'formato',
          'resultado_visible',
          'tiempo_resultado_dias',
          'precio_sugerido_usd',
          'urgencia',
          'potencial_compra',
          'potencial_comercial',
          'por_que',
          'evidencia_relacionada',
        ],
      },
    },
    recomendacion_final: {
      type: Type.OBJECT,
      properties: {
        idea_elegida: { type: Type.STRING, nullable: true },
        problema_que_debe_resolver: { type: Type.STRING, nullable: true },
        motivo: { type: Type.STRING },
        por_que_ahora: { type: Type.STRING },
        siguiente_paso: { type: Type.STRING },
      },
      required: ['motivo', 'por_que_ahora', 'siguiente_paso'],
    },
  },
  required: [
    'meta',
    'avatar',
    'problema_principal',
    'urgencia_general',
    'emocion_raiz',
    'problemas',
    'dolores',
    'miedos',
    'deseos',
    'que_ha_intentado',
    'voz_del_cliente',
    'dolor_futuro',
    'disposicion_compra',
    'brecha_mercado',
    'ideas_pau',
    'recomendacion_final',
  ],
};

function sanitizeAndParseJson(rawText: string): PauAnalysisResult {
  let cleaned = (rawText || '').trim();
  // Eliminar bloques markdown en cualquier posición
  cleaned = cleaned.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();

  // Extraer el objeto JSON más externo si vino texto antes o después
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  try {
    return JSON.parse(cleaned) as PauAnalysisResult;
  } catch {
    // Segundo intento: limpiar comas finales antes de } o ] y caracteres de control no escapados dentro de strings
    let repaired = cleaned.replace(/,\s*([}\]])/g, '$1');

    // Escapar saltos de línea o tabulaciones literales que hayan quedado dentro de comillas JSON
    let inString = false;
    let escaped = false;
    let out = '';
    for (let i = 0; i < repaired.length; i++) {
      const ch = repaired[i];
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        out += ch;
        continue;
      }
      if (inString) {
        if (ch === '\n') {
          out += '\\n';
          continue;
        }
        if (ch === '\r') {
          out += '\\r';
          continue;
        }
        if (ch === '\t') {
          out += '\\t';
          continue;
        }
      }
      out += ch;
    }

    repaired = out;
    return JSON.parse(repaired) as PauAnalysisResult;
  }
}

async function generateParsedAnalysis(prompt: string, preferredModel?: string) {
  let lastError: any = null;
  const ai = createGeminiClient();

  const resolvedPreferred = preferredModel ? MODEL_ALIAS_MAP[preferredModel] || preferredModel : undefined;
  const modelsToTry =
    resolvedPreferred && (CANDIDATE_MODELS as readonly string[]).includes(resolvedPreferred)
      ? [resolvedPreferred, ...CANDIDATE_MODELS.filter((m) => m !== resolvedPreferred)]
      : [...CANDIDATE_MODELS];

  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
        }

        const useSchema = !(attempt === 1 && model !== 'gemini-4-hydrogen');
        const config: Record<string, any> = {
          systemInstruction:
            'Eres un analista experto en Voice of Customer (VOC). Devuelve EXCLUSIVAMENTE un objeto JSON válido que cumpla exactamente el esquema solicitado. Escapa cualquier comilla doble interna dentro de cadenas de texto con \\\".',
          responseMimeType: 'application/json',
        };

        if (useSchema) {
          config.responseSchema = PAU_RESPONSE_SCHEMA;
        }

        if (model === 'gemini-4-hydrogen') {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config,
        });

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new Error('Respuesta vacía del modelo');
        }

        const parsed = sanitizeAndParseJson(rawText);
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('JSON devuelto no es un objeto válido');
        }

        return { parsedResult: parsed, modelUsed: model };
      } catch (err: any) {
        lastError = err;
        const msg = String(err?.message || '');
        const isRetryable =
          err instanceof SyntaxError ||
          msg.includes('JSON') ||
          msg.includes('Unexpected') ||
          msg.includes('Respuesta vacía') ||
          msg.includes('503') ||
          msg.includes('high demand') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('overloaded');

        if (!isRetryable) {
          break;
        }
      }
    }
  }

  throw (
    lastError ||
    new Error('Los servidores de Gemini están experimentando alta demanda. Por favor reintenta en unos instantes.')
  );
}

// Regex para detectar enlaces y URLs comunes
const LINK_REGEX = /(?:https?:\/\/|www\.|\.com|\.io|\.org|\.net|\.me\/|t\.me\/|bit\.ly\/)/i;

interface CommentInput {
  id?: string;
  text: string;
  authorName?: string;
  likeCount?: number;
}

export async function POST(req: NextRequest) {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        {
          success: false,
          error: 'No se encontró la clave GEMINI_API_KEY en el servidor para ejecutar el análisis.',
        },
        { status: 500 }
      );
    }

    const body = await req.json();
    const {
      comments,
      customPrompt,
      limit = 'all',
      videoTitle = '',
      videoId = '',
      selectedModel,
    } = body as {
      comments: CommentInput[];
      customPrompt?: string;
      limit?: number | 'all';
      videoTitle?: string;
      videoId?: string;
      selectedModel?: string;
    };

    if (!Array.isArray(comments) || comments.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No se recibieron comentarios para analizar.' },
        { status: 400 }
      );
    }

    const comentarios_recibidos = comments.length;

    // 1. Limpieza y preprocesamiento de comentarios
    const seenTexts = new Set<string>();
    const cleanComments: Array<{ text: string; likeCount: number }> = [];

    for (const c of comments) {
      const rawText = (c.text || '').trim();
      const normalizedKey = rawText.toLowerCase().replace(/\s+/g, ' ');

      if (seenTexts.has(normalizedKey)) continue;
      if (LINK_REGEX.test(rawText)) continue;
      if (rawText.length < 25) continue;

      seenTexts.add(normalizedKey);
      const safeText = rawText.length > 500 ? rawText.slice(0, 500) + '...' : rawText;
      cleanComments.push({
        text: safeText,
        likeCount: typeof c.likeCount === 'number' ? c.likeCount : 0,
      });
    }

    // 2. Ordenar por likes de forma descendente
    cleanComments.sort((a, b) => b.likeCount - a.likeCount);

    // 3. Aplicar límite seleccionado (200, 500, 1000, 3000, 5000 o todos)
    let selectedComments = cleanComments;
    if (typeof limit === 'number' && limit > 0) {
      selectedComments = cleanComments.slice(0, limit);
    }

    if (selectedComments.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Todos los comentarios recibidos fueron filtrados por contener enlaces, ser duplicados o tener menos de 25 caracteres.',
        },
        { status: 400 }
      );
    }

    const comentarios_analizados = selectedComments.length;
    const comentarios_descartados = Math.max(0, comentarios_recibidos - comentarios_analizados);

    // 4. Formatear comentarios acotando el bloque total para evitar desbordamiento de contexto
    const MAX_COMMENTS_CHARS = 55000;
    const formattedLines: string[] = [];
    let currentChars = 0;
    for (const c of selectedComments) {
      const line = `[Likes: ${c.likeCount}] ${c.text}`;
      if (currentChars + line.length + 1 > MAX_COMMENTS_CHARS && formattedLines.length >= 20) {
        break;
      }
      formattedLines.push(line);
      currentChars += line.length + 1;
    }
    const formattedCommentsBlock = formattedLines.join('\n');

    // 5. Preparar prompt reemplazando {{COMENTARIOS}} o anexando al final
    const basePrompt =
      customPrompt && customPrompt.trim().length > 50 ? customPrompt : DEFAULT_PAU_DETECTOR_PROMPT;

    let finalPrompt: string;
    if (basePrompt.includes('{{COMENTARIOS}}')) {
      finalPrompt = basePrompt.replace('{{COMENTARIOS}}', formattedCommentsBlock);
    } else {
      finalPrompt = `${basePrompt}\n\nCOMENTARIOS:\n\n${formattedCommentsBlock}`;
    }

    if (videoTitle) {
      finalPrompt = `[Contexto del Video de YouTube: "${videoTitle}"]\n\n${finalPrompt}`;
    }

    // 6. Llamada a Gemini con responseSchema, cascada de modelos y reintento automático
    const { parsedResult, modelUsed } = await generateParsedAnalysis(finalPrompt, selectedModel);

    // 7. Sobrescribir campos meta con los conteos reales del preprocesamiento
    if (!parsedResult.meta) {
      parsedResult.meta = {
        comentarios_recibidos,
        comentarios_analizados,
        comentarios_descartados,
        idioma: 'Español',
        confianza: 'media',
        notas: null,
      };
    } else {
      parsedResult.meta.comentarios_recibidos = comentarios_recibidos;
      parsedResult.meta.comentarios_analizados = comentarios_analizados;
      parsedResult.meta.comentarios_descartados = comentarios_descartados;
    }

    // 8. Verificación de citas literales en los comentarios enviados
    // Creamos un corpus de texto unificado en minúsculas para cotejo exacto/subcadena
    const commentsCorpus = selectedComments
      .map((c) => c.text.toLowerCase().replace(/\s+/g, ' '))
      .join(' \n ');

    const verifyQuote = (quote: string | null | undefined): boolean => {
      if (!quote || typeof quote !== 'string' || quote.trim().length === 0) return false;
      const originalPart = quote.split(/\[(?:traducci[oó]n|trad):/i)[0].trim().replace(/^["']|["']$/g, '');
      const cleanQuote = (originalPart || quote).toLowerCase().trim().replace(/\s+/g, ' ');
      // Subcadena o coincidencia de al menos un fragmento significativo (>15 chars)
      if (commentsCorpus.includes(cleanQuote)) return true;
      if (cleanQuote.length > 20) {
        const sub = cleanQuote.substring(0, Math.min(35, cleanQuote.length));
        if (commentsCorpus.includes(sub)) return true;
      }
      return false;
    };

    // Verificar citas en voz_del_cliente y extraer traduccion_espanol si viene incrustada
    if (Array.isArray(parsedResult.voz_del_cliente)) {
      parsedResult.voz_del_cliente = parsedResult.voz_del_cliente.map((item) => {
        let frase = (item.frase || '').trim();
        let traduccion = item.traduccion_espanol || null;

        const match = frase.match(/^(.*?)(?:\[(?:traducci[oó]n|trad):\s*["']?([^"'\]]+)["']?\])/i);
        if (match) {
          frase = match[1].trim();
          if (!traduccion) {
            traduccion = match[2].trim();
          }
        }

        return {
          ...item,
          frase,
          traduccion_espanol: traduccion,
          verificada: verifyQuote(frase),
        };
      });
    }

    // 9. Verificar y ajustar precios en ideas_pau exclusivamente a 5, 9, 17, 27, 47
    if (Array.isArray(parsedResult.ideas_pau)) {
      parsedResult.ideas_pau = parsedResult.ideas_pau.map((idea) => {
        const currentPrice = Number(idea.precio_sugerido_usd) || 17;
        return {
          ...idea,
          precio_sugerido_usd: snapToAllowedPrice(currentPrice),
        };
      });
    }

    // 10. Añadir metadatos complementarios
    parsedResult.videoId = videoId;
    parsedResult.videoTitle = videoTitle;
    parsedResult.analyzedAt = Date.now();

    return NextResponse.json({
      success: true,
      modelUsed,
      data: parsedResult,
    });
  } catch (error: any) {
    console.error('Error en /api/gemini/analyze-comments:', error);
    let errorMessage = error?.message || 'Error al procesar el análisis con Gemini.';
    if (error instanceof SyntaxError || errorMessage.includes('JSON') || errorMessage.includes('Unexpected')) {
      errorMessage =
        'No se pudo estructurar la respuesta en JSON válido en este intento. Por favor vuelve a intentarlo o reduce la cantidad de comentarios (ej. 200 o 500).';
    } else if (
      errorMessage.includes('503') ||
      errorMessage.includes('high demand') ||
      errorMessage.includes('UNAVAILABLE') ||
      errorMessage.includes('overloaded')
    ) {
      errorMessage =
        'Los servidores de Gemini están experimentando alta demanda momentánea (error 503). Por favor espera unos segundos y pulsa "Reintentar", o prueba seleccionando "200" comentarios para una respuesta más rápida.';
    } else if (
      errorMessage.includes('429') ||
      errorMessage.includes('quota') ||
      errorMessage.includes('RESOURCE_EXHAUSTED')
    ) {
      errorMessage =
        'Límite de solicitudes alcanzado momentáneamente. Por favor espera unos segundos antes de reintentar.';
    }
    return NextResponse.json(
      {
        success: false,
        error: errorMessage,
      },
      { status: 500 }
    );
  }
}
