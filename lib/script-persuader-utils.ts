import { ScriptAiProvider } from './types';

/**
 * Constante base única para los umbrales de comparación de palabras de Script Persuader.
 * Editable por el usuario únicamente desde Configuración de Script Intelligence.
 */
export const PERSUADER_WORD_THRESHOLD_DEFAULTS = {
  minPct: 95,
  maxPct: 125,
} as const;

export const PERSUADER_OBSERVATIONS_MARKER = '=== OBSERVACIONES ===';

export interface SplitPersuaderOutput {
  persuasiveText: string;
  observations: string;
  hasSeparator: boolean;
  suggestedTitle: string;
}

export interface PersuaderModelBudget {
  contextWindowTokens: number;
  maxOutputTokens: number;
}

export interface PersuaderPreflightCheck {
  ok: boolean;
  estimatedInputTokens: number;
  estimatedSystemTokens: number;
  expectedOutputTokens: number;
  contextWindowTokens: number;
  maxOutputTokens: number;
  reason?: 'context_overflow' | 'output_limit';
  warningMessage?: string;
}

export interface PersuaderAuditResult {
  inputWords: number;
  outputWords: number;
  wordRatioPct: number;
  minWordPct: number;
  maxWordPct: number;
  wordRatioStatus: 'ok' | 'too_short' | 'too_long';
  missingNumbers: string[];
  addedNumbers: string[];
  hasNumberIssue: boolean;
  inputHeadingsCount: number;
  outputHeadingsCount: number;
  hasHeadingsMismatch: boolean;
  hasAnyWarning: boolean;
}

/**
 * Estima tokens de forma conservadora para texto en español / Markdown (~3.4 caracteres/token).
 */
export function estimateTokensConservative(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.4);
}

/**
 * Devuelve presupuestos aproximados de ventana de contexto y límite máximo de salida
 * según proveedor y modelo seleccionado.
 */
export function getModelTokenBudgets(
  provider: ScriptAiProvider,
  model: string
): PersuaderModelBudget {
  const m = (model || '').toLowerCase().trim();

  if (provider === 'gemini') {
    // Gemini 4 Hydrogen incluye thinking tokens dentro de maxOutputTokens
    if (m.includes('gemini-4')) {
      return { contextWindowTokens: 1_000_000, maxOutputTokens: 32768 };
    }
    if (m.includes('flash') || m.includes('gemini-3') || m.includes('gemini-2.5')) {
      return { contextWindowTokens: 1_000_000, maxOutputTokens: 32768 };
    }
    return { contextWindowTokens: 1_000_000, maxOutputTokens: 16384 };
  }

  if (provider === 'deepseek') {
    if (m.includes('reasoner')) {
      return { contextWindowTokens: 64_000, maxOutputTokens: 16384 };
    }
    // deepseek-chat admite 64k-128k de entrada pero tope seguro de 8192 tokens de salida en API chat
    return { contextWindowTokens: 64_000, maxOutputTokens: 8192 };
  }

  // OpenAI
  if (m.includes('gpt-4.1')) {
    return { contextWindowTokens: 1_000_000, maxOutputTokens: 32768 };
  }
  if (/^(o1|o3|o4)\b/.test(m)) {
    return { contextWindowTokens: 200_000, maxOutputTokens: 32768 };
  }
  if (m.includes('gpt-4o')) {
    return { contextWindowTokens: 128_000, maxOutputTokens: 16384 };
  }
  return { contextWindowTokens: 128_000, maxOutputTokens: 16384 };
}

/**
 * Validación previa al envío (pre-flight): detecta si el texto + sistema supera la ventana del modelo
 * o si la salida estimada (~1.30x la entrada) excede el máximo de tokens de salida del modelo.
 * Nunca recorta el texto de entrada en silencio.
 */
export function validatePersuaderInputLength(params: {
  inputText: string;
  systemPromptChars?: number;
  provider: ScriptAiProvider;
  model: string;
}): PersuaderPreflightCheck {
  const budget = getModelTokenBudgets(params.provider, params.model);
  const estimatedInputTokens = estimateTokensConservative(params.inputText);
  // Prompt 2.2 (~7.8 KB) + Prompt Maestro opcional (~12 KB) si no viene medido exactamente
  const systemChars = params.systemPromptChars ?? 9000;
  const estimatedSystemTokens = Math.ceil(systemChars / 3.4);

  // Prompt 2.2 puede expandir conectores, bucles cortos y observaciones (~25-30% máximo)
  const expectedOutputTokens = Math.ceil(estimatedInputTokens * 1.3 + 450);
  const totalRequiredWindow = estimatedSystemTokens + estimatedInputTokens + expectedOutputTokens;

  if (totalRequiredWindow > budget.contextWindowTokens * 0.96) {
    return {
      ok: false,
      estimatedInputTokens,
      estimatedSystemTokens,
      expectedOutputTokens,
      contextWindowTokens: budget.contextWindowTokens,
      maxOutputTokens: budget.maxOutputTokens,
      reason: 'context_overflow',
      warningMessage: `El texto (${estimatedInputTokens.toLocaleString()} tokens est. + sistema y salida) excede la ventana de contexto de ${params.model || params.provider} (~${budget.contextWindowTokens.toLocaleString()} tokens). Cambia a un modelo con mayor contexto (como gpt-4.1 o gemini-3.1-flash-lite) o divide el texto por secciones antes de ejecutar.`,
    };
  }

  if (expectedOutputTokens > budget.maxOutputTokens * 0.95) {
    return {
      ok: false,
      estimatedInputTokens,
      estimatedSystemTokens,
      expectedOutputTokens,
      contextWindowTokens: budget.contextWindowTokens,
      maxOutputTokens: budget.maxOutputTokens,
      reason: 'output_limit',
      warningMessage: `El texto es demasiado largo para la respuesta única de ${params.model || params.provider}: la salida estimada (~${expectedOutputTokens.toLocaleString()} tokens) superaría su límite de salida (~${budget.maxOutputTokens.toLocaleString()} tokens) y podría cortarse. Cambia a un modelo con mayor límite de salida (como gpt-4.1 o gemini-3.1-flash-lite) o procésalo en partes.`,
    };
  }

  return {
    ok: true,
    estimatedInputTokens,
    estimatedSystemTokens,
    expectedOutputTokens,
    contextWindowTokens: budget.contextWindowTokens,
    maxOutputTokens: budget.maxOutputTokens,
  };
}

/**
 * Divide la respuesta de Prompt 2.2 exactamente en la línea `=== OBSERVACIONES ===`.
 * Si la línea no aparece, devuelve el texto completo como resultado persuasivo y marca hasSeparator = false.
 */
export function splitPersuaderOutput(rawOutput: string): SplitPersuaderOutput {
  const normalized = (rawOutput || '').replace(/\r\n/g, '\n').trim();
  const lines = normalized.split('\n');

  let splitIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim().replace(/^[`*>#\s]+|[`*\s]+$/g, '');
    if (trimmed === PERSUADER_OBSERVATIONS_MARKER) {
      splitIdx = i;
      break;
    }
  }

  let persuasiveText = normalized;
  let observations = '';
  const hasSeparator = splitIdx !== -1;

  if (hasSeparator) {
    persuasiveText = lines.slice(0, splitIdx).join('\n').trim();
    observations = lines.slice(splitIdx + 1).join('\n').trim();
  }

  let suggestedTitle = 'Guion Persuasivo';
  const headingMatch = persuasiveText.match(/^#{1,3}\s+(.+)$/m);
  if (headingMatch?.[1]) {
    const candidate = headingMatch[1].replace(/<\/?u>/gi, '').replace(/[*_`]/g, '').trim();
    if (candidate.length > 2) {
      suggestedTitle = candidate.slice(0, 120);
    }
  } else {
    const firstLine = persuasiveText
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 4);
    if (firstLine) {
      suggestedTitle = firstLine
        .replace(/<\/?u>/gi, '')
        .replace(/[*_`#]/g, '')
        .slice(0, 90);
    }
  }

  return {
    persuasiveText,
    observations,
    hasSeparator,
    suggestedTitle,
  };
}

function stripVerifyMarkers(text: string): string {
  return text.replace(/\(\s*verificar\s*\)/gi, ' ');
}

function countWordsInText(text: string): number {
  const cleaned = stripVerifyMarkers(text)
    .replace(/<\/?u\b[^>]*>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_`>|]/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function countMarkdownHeadings(text: string): number {
  const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
  let count = 0;
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence && /^\s*#{1,3}\s+\S/.test(line)) {
      count += 1;
    }
  }
  return count;
}

function extractNumbersForComparison(text: string): string[] {
  // Ignorar marcas (verificar), etiquetas <u>, enlaces Markdown [texto](url) y numeración de índice/listas (1. , 2. )
  const cleaned = stripVerifyMarkers(text)
    .replace(/<\/?u\b[^>]*>/gi, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*\d{1,2}[.)]\s+/gm, ' ');

  const matches = cleaned.match(/\d+(?:[.,]\d+)*/g) || [];
  return matches.map((m) => m.replace(/[.,]+$/, ''));
}

function normalizeNumericCanonical(token: string): string {
  // Normalizar separadores de miles comunes (e.g. 1,000 o 1.000 -> 1000) conservando decimales reales (e.g. 2.1, 3,5)
  if (/^\d{1,3}(?:,\d{3})+$/.test(token) || /^\d{1,3}(?:\.\d{3})+$/.test(token)) {
    return token.replace(/[.,]/g, '');
  }
  return token.replace(',', '.');
}

/**
 * Ejecuta las 3 auditorías no bloqueantes entre el texto de entrada y el texto persuasivo resultante
 * (excluyendo observaciones y sin contar marcas `(verificar)`):
 * 1) Cifras faltantes o nuevas
 * 2) Porcentaje de palabras contra los umbrales configurados
 * 3) Cantidad de encabezados Markdown (#, ##, ###)
 */
export function runPersuaderAudit(
  inputText: string,
  persuasiveText: string,
  minWordPct: number = PERSUADER_WORD_THRESHOLD_DEFAULTS.minPct,
  maxWordPct: number = PERSUADER_WORD_THRESHOLD_DEFAULTS.maxPct
): PersuaderAuditResult {
  const inputWords = countWordsInText(inputText);
  const outputWords = countWordsInText(persuasiveText);
  const wordRatioPct =
    inputWords > 0 ? Math.round((outputWords / inputWords) * 1000) / 10 : 100;

  let wordRatioStatus: 'ok' | 'too_short' | 'too_long' = 'ok';
  if (inputWords > 0) {
    if (wordRatioPct < minWordPct) wordRatioStatus = 'too_short';
    else if (wordRatioPct > maxWordPct) wordRatioStatus = 'too_long';
  }

  const inputRawNums = extractNumbersForComparison(inputText);
  const outputRawNums = extractNumbersForComparison(persuasiveText);

  const inputCanonicalMap = new Map<string, string>();
  for (const raw of inputRawNums) {
    const canon = normalizeNumericCanonical(raw);
    if (!inputCanonicalMap.has(canon)) inputCanonicalMap.set(canon, raw);
  }

  const outputCanonicalMap = new Map<string, string>();
  for (const raw of outputRawNums) {
    const canon = normalizeNumericCanonical(raw);
    if (!outputCanonicalMap.has(canon)) outputCanonicalMap.set(canon, raw);
  }

  const missingNumbers: string[] = [];
  for (const [canon, raw] of inputCanonicalMap.entries()) {
    if (!outputCanonicalMap.has(canon)) {
      missingNumbers.push(raw);
    }
  }

  const addedNumbers: string[] = [];
  for (const [canon, raw] of outputCanonicalMap.entries()) {
    if (!inputCanonicalMap.has(canon)) {
      addedNumbers.push(raw);
    }
  }

  const hasNumberIssue = missingNumbers.length > 0 || addedNumbers.length > 0;

  const inputHeadingsCount = countMarkdownHeadings(inputText);
  const outputHeadingsCount = countMarkdownHeadings(persuasiveText);
  const hasHeadingsMismatch = inputHeadingsCount !== outputHeadingsCount;

  return {
    inputWords,
    outputWords,
    wordRatioPct,
    minWordPct,
    maxWordPct,
    wordRatioStatus,
    missingNumbers,
    addedNumbers,
    hasNumberIssue,
    inputHeadingsCount,
    outputHeadingsCount,
    hasHeadingsMismatch,
    hasAnyWarning: wordRatioStatus !== 'ok' || hasNumberIssue || hasHeadingsMismatch,
  };
}
