import { DEFAULT_PAU_DETECTOR_PROMPT, PAU_PROMPT_V1, PAU_PROMPT_V2 } from './pau-prompt';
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

const STORAGE_KEY = 'yt_prompts_library';

/**
 * Extrae todas las variables en formato {{VARIABLE}} de un texto de prompt
 */
export function extractPromptVariables(text: string): string[] {
  const matches = text.match(/\{\{([A-Z0-9_]+)\}\}/g);
  if (!matches) return [];
  return Array.from(new Set(matches));
}

export const ACTIVE_PAU_STORAGE_KEY = 'active_pau_prompt_id';

/**
 * Obtiene el ID del prompt PAU actualmente activo para ejecución automática
 */
export function getActivePauPromptId(): string {
  if (typeof window === 'undefined') return 'prompt-pau-v2';
  try {
    const stored = localStorage.getItem(ACTIVE_PAU_STORAGE_KEY);
    if (stored) {
      // Si el id guardado era el genérico 'prompt-pau-default', migrar a 'prompt-pau-v2'
      if (stored === 'prompt-pau-default') return 'prompt-pau-v2';
      return stored;
    }
    return 'prompt-pau-v2';
  } catch {
    return 'prompt-pau-v2';
  }
}

/**
 * Establece el prompt de PAU activo para ejecución
 */
export function setActivePauPromptId(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ACTIVE_PAU_STORAGE_KEY, id);
    // Sincronizar también con la variable pau_detector_prompt si corresponde
    const list = getStoredPrompts();
    const target = list.find((p) => p.id === id);
    if (target && target.promptText) {
      localStorage.setItem('pau_detector_prompt', target.promptText);
    }
  } catch (err) {
    console.warn('Error setting active PAU prompt:', err);
  }
}

/**
 * Obtiene el prompt activo completo para ejecutar el análisis PAU
 */
export function getActivePauPrompt(): StoredPrompt {
  const list = getStoredPrompts();
  const activeId = getActivePauPromptId();
  const found = list.find((p) => p.id === activeId);
  if (found) return found;
  const v2 = list.find((p) => p.id === 'prompt-pau-v2');
  if (v2) return v2;
  const anyPau = list.find((p) => p.group === 'Análisis PAU');
  return anyPau || INITIAL_DEFAULT_PROMPTS[0];
}

/**
 * Obtiene la biblioteca completa de prompts desde localStorage con sincronización
 */
export function getStoredPrompts(): StoredPrompt[] {
  if (typeof window === 'undefined') {
    return INITIAL_DEFAULT_PROMPTS;
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    let list: StoredPrompt[] = raw ? JSON.parse(raw) : [];

    // Si está vacío, cargar los preconfigurados
    if (!list || !Array.isArray(list) || list.length === 0) {
      list = [...INITIAL_DEFAULT_PROMPTS];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    }

    // Asegurar que prompt-pau-v2 y prompt-pau-v1 existen en la lista
    let updated = false;
    const hasV2 = list.some((p) => p.id === 'prompt-pau-v2');
    const hasV1 = list.some((p) => p.id === 'prompt-pau-v1');

    if (!hasV2) {
      const v2Seed = INITIAL_DEFAULT_PROMPTS.find((p) => p.id === 'prompt-pau-v2')!;
      list.unshift({ ...v2Seed });
      updated = true;
    }
    if (!hasV1) {
      const v1Seed = INITIAL_DEFAULT_PROMPTS.find((p) => p.id === 'prompt-pau-v1')!;
      const v2Idx = list.findIndex((p) => p.id === 'prompt-pau-v2');
      list.splice(v2Idx + 1, 0, { ...v1Seed });
      updated = true;
    }

    // Sincronizar el prompt PAU si el usuario lo modificó anteriormente en ajustes
    const pauInStorage = localStorage.getItem('pau_detector_prompt');
    const activeId = getActivePauPromptId();
    const activePauIndex = list.findIndex((p) => p.id === activeId);
    if (pauInStorage && pauInStorage.trim().length > 50) {
      if (activePauIndex >= 0 && list[activePauIndex].promptText !== pauInStorage) {
        list[activePauIndex].promptText = pauInStorage;
        list[activePauIndex].updatedAt = Date.now();
        updated = true;
      }
    }

    if (updated) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    }

    return list;
  } catch (err) {
    console.warn('Error reading stored prompts:', err);
    return INITIAL_DEFAULT_PROMPTS;
  }
}

/**
 * Guarda o actualiza un prompt en la biblioteca
 */
export function saveStoredPrompt(prompt: StoredPrompt): StoredPrompt[] {
  if (typeof window === 'undefined') return [];

  const list = getStoredPrompts();
  const existingIdx = list.findIndex((p) => p.id === prompt.id);

  const updatedPrompt: StoredPrompt = {
    ...prompt,
    updatedAt: Date.now(),
    supportedVariables: extractPromptVariables(prompt.promptText),
  };

  if (existingIdx >= 0) {
    list[existingIdx] = updatedPrompt;
  } else {
    list.unshift(updatedPrompt);
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));

  // Si se editó el prompt PAU activo, sincronizar con pau_detector_prompt
  const activePauId = getActivePauPromptId();
  if (prompt.id === activePauId || prompt.id === 'prompt-pau-default') {
    localStorage.setItem('pau_detector_prompt', prompt.promptText);
  }

  return list;
}

/**
 * Elimina o vacía un prompt
 */
export function deleteStoredPrompt(id: string): StoredPrompt[] {
  if (typeof window === 'undefined') return [];

  let list = getStoredPrompts();
  const target = list.find((p) => p.id === id);

  if (!target) return list;

  if (target.isBuiltIn && (id === 'prompt-pau-v2' || id === 'prompt-pau-v1' || id === 'prompt-pau-default')) {
    // Si es un PAU incorporado, se vacía o restablece en blanco como pidió el usuario
    list = list.map((p) =>
      p.id === id
        ? {
            ...p,
            promptText: '',
            updatedAt: Date.now(),
            supportedVariables: [],
          }
        : p
    );
    if (id === getActivePauPromptId()) {
      localStorage.setItem('pau_detector_prompt', '');
    }
  } else {
    list = list.filter((p) => p.id !== id);
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  return list;
}

/**
 * Restaura un prompt de fábrica a su valor original
 */
export function restorePromptToDefault(id: string): StoredPrompt[] {
  if (typeof window === 'undefined') return [];

  const defaultSeed = INITIAL_DEFAULT_PROMPTS.find((p) => p.id === id);
  if (!defaultSeed) return getStoredPrompts();

  const list = getStoredPrompts();
  const idx = list.findIndex((p) => p.id === id);

  if (idx >= 0) {
    list[idx] = {
      ...defaultSeed,
      updatedAt: Date.now(),
    };
  } else {
    list.unshift({ ...defaultSeed, updatedAt: Date.now() });
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));

  if (id === getActivePauPromptId()) {
    localStorage.setItem('pau_detector_prompt', defaultSeed.promptText);
  }

  return list;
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

export async function syncPromptLibraryWithIndexedDB(
  scriptConfig?: ScriptIntelligencePublicConfig | null
): Promise<StoredPrompt[]> {
  if (typeof window === 'undefined') return INITIAL_DEFAULT_PROMPTS;

  const repo = getContentRepository();
  const localList = getStoredPrompts();
  let dbList: StoredPrompt[] = [];
  try {
    dbList = await repo.getAllPrompts();
  } catch {
    dbList = [];
  }

  // Combinar IndexedDB y localStorage preservando la versión más reciente
  const combined = new Map<string, StoredPrompt>();
  for (const item of localList) {
    combined.set(item.id, item);
  }
  for (const dbItem of dbList) {
    const existing = combined.get(dbItem.id);
    if (!existing || dbItem.updatedAt >= existing.updatedAt) {
      combined.set(dbItem.id, dbItem);
    }
  }

  let merged = Array.from(combined.values());
  if (scriptConfig?.prompts?.length) {
    merged = mergeScriptIntelligencePrompts(merged, scriptConfig);
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    await repo.saveAllPrompts(merged);
  } catch (err) {
    console.warn('Error sincronizando prompts con IndexedDB:', err);
  }

  return merged;
}

export async function persistPromptInAllStores(prompt: StoredPrompt): Promise<StoredPrompt[]> {
  const updated = saveStoredPrompt(prompt);
  try {
    const saved = updated.find((p) => p.id === prompt.id) || prompt;
    await getContentRepository().savePrompt(saved);
  } catch (err) {
    console.warn('Error guardando prompt en IndexedDB:', err);
  }
  return updated;
}

export async function deletePromptInAllStores(id: string): Promise<StoredPrompt[]> {
  const updated = deleteStoredPrompt(id);
  try {
    const stillExists = updated.find((p) => p.id === id);
    if (stillExists) {
      await getContentRepository().savePrompt(stillExists);
    } else {
      await getContentRepository().deletePrompt(id);
    }
  } catch (err) {
    console.warn('Error eliminando prompt en IndexedDB:', err);
  }
  return updated;
}

export async function restorePromptInAllStores(
  id: string,
  serverRestoredItem?: ScriptPromptConfigItem
): Promise<StoredPrompt[]> {
  if (serverRestoredItem) {
    const existing = getStoredPrompts().find((p) => p.id === id);
    const converted = scriptPromptItemToStoredPrompt(serverRestoredItem, existing);
    return persistPromptInAllStores(converted);
  }
  const updated = restorePromptToDefault(id);
  try {
    const restored = updated.find((p) => p.id === id);
    if (restored) {
      await getContentRepository().savePrompt(restored);
    }
  } catch (err) {
    console.warn('Error restaurando prompt en IndexedDB:', err);
  }
  return updated;
}


