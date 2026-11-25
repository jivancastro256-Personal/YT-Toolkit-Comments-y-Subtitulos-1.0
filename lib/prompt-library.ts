import { PAU_PROMPT_V1, PAU_PROMPT_V2 } from './pau-prompt';
import { getContentRepository } from './repository';
import {
  ScriptIntelligencePublicConfig,
  ScriptPromptConfigItem,
  StoredPromptRecord,
} from './types';

export type DefaultPromptGroup =
  | 'Análisis PAU'
  | 'Script Intelligence'
  | 'Guiones de YouTube'
  | 'Miniaturas'
  | 'Edición';

export type PromptGroup = DefaultPromptGroup | string;

export type StoredPrompt = StoredPromptRecord;

export const PRECONFIGURED_PROMPT_GROUPS: DefaultPromptGroup[] = [
  'Análisis PAU',
  'Script Intelligence',
  'Guiones de YouTube',
  'Miniaturas',
  'Edición',
];

export const COMMON_PROMPT_VARIABLES = [
  { tag: '{{COMENTARIOS}}', desc: 'Comentarios preprocesados y ordenados por likes' },
  { tag: '{{GUION}}', desc: 'Transcripción o guión completo del video con marcas de tiempo' },
  { tag: '{{TITULO}}', desc: 'Título oficial del video de YouTube' },
  { tag: '{{DESCRIPCION}}', desc: 'Descripción y enlaces del video' },
  { tag: '{{DURACION}}', desc: 'Duración total formateada del video' },
];

export const INITIAL_DEFAULT_PROMPTS: StoredPrompt[] = [
  {
    id: 'prompt-pau-v2',
    title: 'Detector de Problemas Urgentes PAU',
    group: 'Análisis PAU',
    version: 'v2.0',
    isDefaultExecution: true,
    description:
      'Versión 2.0 avanzada: Metodología de productos de alta utilidad 1-3 días, nivel de conciencia 3, dolor antropológico, dolor futuro a 1 mes, disposición de compra profunda ($5-$47 USD) y evaluación honesta de brecha de mercado y saturación.',
    promptText: PAU_PROMPT_V2,
    isBuiltIn: true,
    createdAt: 1730000000000,
    updatedAt: 1730000000000,
    supportedVariables: ['{{COMENTARIOS}}'],
  },
  {
    id: 'prompt-pau-v1',
    title: 'Detector de Problemas Urgentes PAU',
    group: 'Análisis PAU',
    version: 'v1.0',
    isDefaultExecution: false,
    description:
      'Versión 1.0 estándar del detector PAU: Detección Voice of Customer, problema principal, termómetro de urgencia, matriz de dolores y catálogo de ideas PAU de $5 a $47 USD.',
    promptText: PAU_PROMPT_V1,
    isBuiltIn: true,
    createdAt: 1729000000000,
    updatedAt: 1729000000000,
    supportedVariables: ['{{COMENTARIOS}}'],
  },
  {
    id: 'prompt-script-cleanup',
    title: 'Limpieza y Estructuración de Guión con Marcas de Tiempo',
    group: 'Guiones de YouTube',
    description:
      'Limpia transcripciones sin editar de videos largos o Shorts, eliminando muletillas, pausas y errores de reconocimiento, segmentando el contenido en secciones lógicas con sus marcas de tiempo para YouTube Script Intelligence.',
    promptText: `Eres un editor jefe y guionista senior de YouTube.

Tu tarea es tomar la siguiente transcripción sin procesar y transformarla en un guión limpio, legible y listo para producción.

TÍTULO DEL VIDEO:
{{TITULO}}

GUION / TRANSCRIPCIÓN CON TIEMPOS:
{{GUION}}

INSTRUCCIONES ESPECÍFICAS:
1. Limpia muletillas ("ehh", "bueno", "o sea", repeticiones involuntarias) respetando la voz natural del creador.
2. Organiza el contenido en bloques temáticos claros con su marca de tiempo de inicio (formato [MM:SS]).
3. Identifica y resalta el GANCHO INICIAL (los primeros 30 segundos).
4. Agrega llamadas a la acción (CTA) sugeridas en los momentos de mayor interés.
5. Devuelve el contenido estructurado con títulos de sección en negrita y viñetas de soporte.`,
    isBuiltIn: true,
    createdAt: 1730000001000,
    updatedAt: 1730000001000,
    supportedVariables: ['{{GUION}}', '{{TITULO}}'],
  },
  {
    id: 'prompt-thumb-concepts',
    title: 'Generador de Conceptos Visuales para Miniaturas',
    group: 'Miniaturas',
    description:
      'Analiza el ángulo emocional del video y diseña 3 conceptos contrastantes de miniatura de alta retención (curiosidad, impacto y transformación) con textos de gancho de menos de 4 palabras.',
    promptText: `Eres un director de arte y estratega de CTR para canales de YouTube con millones de suscriptores.

A partir del título y la descripción del video, diseña 3 conceptos visuales de miniatura altamente clicables y contrastantes entre sí.

TÍTULO DEL VIDEO:
{{TITULO}}

DESCRIPCIÓN DEL VIDEO:
{{DESCRIPCION}}

Genera 3 conceptos en las siguientes categorías:
1. CONCEPTO CURIOSIDAD (Genera una pregunta visual abierta o revela un detalle incompleto).
2. CONCEPTO IMPACTO / CONTRASTE (Enfrenta dos estados antes/después o una expresión exagerada y limpia).
3. CONCEPTO TRANSFORMACIÓN / RESULTADO (Demuestra el resultado final tangible con claridad absoluta).

Para cada concepto proporciona:
- Composición visual y plano de cámara (primer plano, plano medio, ángulo holandés).
- Elemento visual focal y contraste de color recomendado.
- Texto en la miniatura (máximo 4 palabras, fuente sin serifa gruesa, alto contraste).
- Justificación psicológica del clic.`,
    isBuiltIn: true,
    createdAt: 1730000002000,
    updatedAt: 1730000002000,
    supportedVariables: ['{{TITULO}}', '{{DESCRIPCION}}'],
  },
  {
    id: 'prompt-retention-hooks',
    title: 'Auditor de Retención y Puntos de Fuga para Edición',
    group: 'Edición',
    description:
      'Detecta caídas de energía y momentos donde el espectador podría aburrirse en el guión, recomendando patrones de interrupción, B-rolls dinámicos, efectos de sonido y zoom punches.',
    promptText: `Eres un editor de video y especialista en retención de audiencia para videos de YouTube.

Analiza el siguiente guión y duración para auditar los puntos de fuga del espectador y elevar la retención en los primeros minutos.

DURACIÓN TOTAL ESTIMADA:
{{DURACION}}

GUION / TRANSCRIPCIÓN:
{{GUION}}

TAREAS:
1. Diagnostica los 3 momentos con mayor riesgo de caída de retención (monotonía verbal o explicaciones teóricas densas).
2. Para cada momento crítico, sugiere:
   - Tipo de interrupción de patrón (Zoom punch in/out, pantalla completa con meme contextual, cambio de cámara o B-roll de soporte).
   - Efecto sonoro sugerido (Whoosh, Pop, Rise o corte repentino de música de fondo).
   - Elemento gráfico en pantalla (gráfica flotante, flecha cinética, texto tipográfico cinético).
3. Proporciona una recomendación de tempo musical para mantener la inercia hasta el final.`,
    isBuiltIn: true,
    createdAt: 1730000003000,
    updatedAt: 1730000003000,
    supportedVariables: ['{{GUION}}', '{{DURACION}}'],
  },
];

export const ACTIVE_PAU_STORAGE_KEY = 'active_pau_prompt_id';

/**
 * Extrae todas las variables en formato {{VARIABLE}} de un texto de prompt
 */
export function extractPromptVariables(text: string): string[] {
  const matches = text.match(/\{\{([A-Z0-9_]+)\}\}/g);
  if (!matches) return [];
  return Array.from(new Set(matches));
}

export async function fetchActivePauPromptIdFromSupabase(): Promise<string> {
  try {
    const stored = await getContentRepository().getSetting<string>(ACTIVE_PAU_STORAGE_KEY);
    if (stored && typeof stored === 'string') {
      return stored === 'prompt-pau-default' ? 'prompt-pau-v2' : stored;
    }
  } catch {
    // Fallback al prompt recomendado por defecto
  }
  return 'prompt-pau-v2';
}

export async function fetchStoredPromptsFromSupabase(): Promise<StoredPrompt[]> {
  if (typeof window === 'undefined') return INITIAL_DEFAULT_PROMPTS;
  try {
    const list = await getContentRepository().getAllPrompts();
    if (list.length > 0) return list;
  } catch (err) {
    console.warn('Error obteniendo prompts desde Supabase:', err);
  }
  return [...INITIAL_DEFAULT_PROMPTS];
}

export async function setActivePauPromptId(id: string): Promise<void> {
  const normalized = id === 'prompt-pau-default' ? 'prompt-pau-v2' : id;
  const repo = getContentRepository();
  try {
    const prompts = await repo.getAllPrompts();
    const target =
      prompts.find((p) => p.id === normalized) ||
      INITIAL_DEFAULT_PROMPTS.find((p) => p.id === normalized);
    const updates: Record<string, unknown> = {
      [ACTIVE_PAU_STORAGE_KEY]: normalized,
    };
    if (target && target.promptText) {
      updates.pau_detector_prompt = target.promptText;
    }
    await repo.setSettingsBulk(updates);
  } catch (err) {
    console.warn('Error setting active PAU prompt in Supabase:', err);
  }
}

export function scriptPromptItemToStoredPrompt(
  item: ScriptPromptConfigItem,
  existing?: StoredPrompt
): StoredPrompt {
  return {
    id: `si-${item.id}`,
    title: `${item.code} — ${item.name}`,
    group: 'Script Intelligence',
    description: item.description,
    promptText: item.text,
    defaultText: item.defaultText,
    version: item.version.startsWith('v') ? item.version : `v${item.version}`,
    isBuiltIn: true,
    scriptPromptId: item.id,
    scriptCode: item.code,
    scriptFileName: item.fileName,
    isCustomized: item.isCustomized,
    createdAt: existing?.createdAt || 1731000000000,
    updatedAt: Date.now(),
    supportedVariables: extractPromptVariables(item.text),
  };
}

export function mergeScriptIntelligencePrompts(
  baseList: StoredPrompt[],
  config: ScriptIntelligencePublicConfig
): StoredPrompt[] {
  const mapById = new Map<string, StoredPrompt>();
  for (const item of baseList) {
    mapById.set(item.id, item);
  }

  const siPrompts: StoredPrompt[] = config.prompts.map((cfgItem) => {
    const id = `si-${cfgItem.id}`;
    const existing = mapById.get(id);
    mapById.delete(id);
    return scriptPromptItemToStoredPrompt(cfgItem, existing);
  });

  const nonSiPrompts = Array.from(mapById.values()).filter((p) => !p.scriptPromptId);
  return [...nonSiPrompts, ...siPrompts];
}

export async function syncPromptLibraryWithSupabase(
  scriptConfig?: ScriptIntelligencePublicConfig | null
): Promise<StoredPrompt[]> {
  if (typeof window === 'undefined') return INITIAL_DEFAULT_PROMPTS;

  const repo = getContentRepository();
  let dbList: StoredPrompt[] = [];
  let settings: Record<string, unknown> = {};

  try {
    [dbList, settings] = await Promise.all([
      repo.getAllPrompts(),
      repo.getAllSettings(),
    ]);
  } catch {
    dbList = [];
  }

  const rawActive = settings[ACTIVE_PAU_STORAGE_KEY];
  const activePauId =
    typeof rawActive === 'string' && rawActive
      ? rawActive === 'prompt-pau-default'
        ? 'prompt-pau-v2'
        : rawActive
      : 'prompt-pau-v2';

  let list = [...dbList];
  let needsSave = false;

  if (list.length === 0) {
    list = [...INITIAL_DEFAULT_PROMPTS];
    needsSave = true;
  } else {
    if (!list.some((p) => p.id === 'prompt-pau-v2')) {
      const v2Seed = INITIAL_DEFAULT_PROMPTS.find((p) => p.id === 'prompt-pau-v2')!;
      list.unshift({ ...v2Seed });
      needsSave = true;
    }
    if (!list.some((p) => p.id === 'prompt-pau-v1')) {
      const v1Seed = INITIAL_DEFAULT_PROMPTS.find((p) => p.id === 'prompt-pau-v1')!;
      const v2Idx = list.findIndex((p) => p.id === 'prompt-pau-v2');
      list.splice(v2Idx + 1, 0, { ...v1Seed });
      needsSave = true;
    }
  }

  const pauOverride = settings.pau_detector_prompt;
  if (typeof pauOverride === 'string' && pauOverride.trim().length > 50) {
    const idx = list.findIndex((p) => p.id === activePauId);
    if (idx >= 0 && list[idx].promptText !== pauOverride) {
      list[idx] = {
        ...list[idx],
        promptText: pauOverride,
        updatedAt: Date.now(),
      };
      needsSave = true;
    }
  }

  if (scriptConfig?.prompts?.length) {
    list = mergeScriptIntelligencePrompts(list, scriptConfig);
    needsSave = true;
  }

  if (needsSave) {
    try {
      await repo.saveAllPrompts(list);
    } catch (err) {
      console.warn('Error sincronizando prompts con Supabase:', err);
    }
  }

  return list;
}

export async function persistPromptInAllStores(prompt: StoredPrompt): Promise<StoredPrompt[]> {
  const repo = getContentRepository();
  const updatedPrompt: StoredPrompt = {
    ...prompt,
    updatedAt: Date.now(),
    supportedVariables: extractPromptVariables(prompt.promptText),
  };

  try {
    await repo.savePrompt(updatedPrompt);
    const activePauId = await fetchActivePauPromptIdFromSupabase();
    if (
      updatedPrompt.id === activePauId ||
      updatedPrompt.id === 'prompt-pau-default'
    ) {
      await repo.setSetting('pau_detector_prompt', updatedPrompt.promptText);
    }
    return await repo.getAllPrompts();
  } catch (err) {
    console.warn('Error guardando prompt en Supabase:', err);
    return await fetchStoredPromptsFromSupabase();
  }
}

export async function deletePromptInAllStores(id: string): Promise<StoredPrompt[]> {
  const repo = getContentRepository();
  const list = await fetchStoredPromptsFromSupabase();
  const target = list.find((p) => p.id === id);

  if (!target) return list;

  if (
    target.isBuiltIn &&
    (id === 'prompt-pau-v2' || id === 'prompt-pau-v1' || id === 'prompt-pau-default')
  ) {
    const cleared: StoredPrompt = {
      ...target,
      promptText: '',
      updatedAt: Date.now(),
      supportedVariables: [],
    };
    try {
      await repo.savePrompt(cleared);
      const activePauId = await fetchActivePauPromptIdFromSupabase();
      if (id === activePauId) {
        await repo.setSetting('pau_detector_prompt', '');
      }
      return await repo.getAllPrompts();
    } catch (err) {
      console.warn('Error vaciando prompt en Supabase:', err);
      return list.map((p) => (p.id === id ? cleared : p));
    }
  } else {
    try {
      await repo.deletePrompt(id);
      return await repo.getAllPrompts();
    } catch (err) {
      console.warn('Error eliminando prompt en Supabase:', err);
      return list.filter((p) => p.id !== id);
    }
  }
}

export async function restorePromptInAllStores(
  id: string,
  serverRestoredItem?: ScriptPromptConfigItem
): Promise<StoredPrompt[]> {
  if (serverRestoredItem) {
    const currentList = await fetchStoredPromptsFromSupabase();
    const existing = currentList.find((p) => p.id === id);
    const converted = scriptPromptItemToStoredPrompt(serverRestoredItem, existing);
    return persistPromptInAllStores(converted);
  }

  const defaultSeed = INITIAL_DEFAULT_PROMPTS.find((p) => p.id === id);
  if (!defaultSeed) return fetchStoredPromptsFromSupabase();

  const restored: StoredPrompt = {
    ...defaultSeed,
    updatedAt: Date.now(),
  };

  return persistPromptInAllStores(restored);
}
