export interface SplitPhase3ReplicatorOutput {
  adaptationMap: string;
  draftScript: string;
  controlNote: string;
  suggestedTitle: string;
}

export interface SplitPhase3PolisherOutput {
  polishedScript: string;
  controlNote: string;
  suggestedTitle: string;
}

export interface PersonalizationMark {
  id: string;
  index: number;
  type: 'CAMBIAR' | 'OPCIONAL';
  fullMatch: string;
  instruction: string;
  startOffset: number;
  endOffset: number;
  contextExcerpt: string;
}

export interface PersonalizationMarkCounts {
  cambiarCount: number;
  optionalCount: number;
  totalCount: number;
}

export interface MarkPreservationAudit {
  before: PersonalizationMarkCounts;
  after: PersonalizationMarkCounts;
  exactMatch: boolean;
  summaryLine: string;
}

const START_DELIMITER_REGEX = /^[`*>#\s]*===\s*INICIO\s+DEL\s+DOCUMENTO\s*===[`*\s]*$/im;
const END_DELIMITER_REGEX = /^[`*>#\s]*===\s*FIN\s+DEL\s+DOCUMENTO\s*===[`*\s]*$/im;

function extractSuggestedTitle(scriptText: string, fallback = 'Guion Creado'): string {
  const headingMatch = scriptText.match(/^#{1,3}\s+(.+)$/m);
  if (headingMatch?.[1]) {
    const candidate = headingMatch[1].replace(/[*_`]/g, '').trim();
    if (candidate.length > 2) return candidate.slice(0, 120);
  }
  const firstLine = scriptText
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 4 && !l.startsWith('('));
  if (firstLine) {
    return firstLine.replace(/[*_`#]/g, '').slice(0, 90);
  }
  return fallback;
}

/**
 * Separa la salida del Prompt 3 (Script Replicator) en:
 * - Bloque A: Mapa de adaptación A -> B
 * - Bloque B: Guion hablado completo (estrictamente entre INICIO y FIN)
 * - Bloque C: Nota de control
 */
export function parsePhase3ReplicatorOutput(rawOutput: string): SplitPhase3ReplicatorOutput {
  const normalized = (rawOutput || '').replace(/\r\n/g, '\n').trim();

  let adaptationMap = '';
  let remainder = normalized;

  const startMatch = START_DELIMITER_REGEX.exec(normalized);
  if (startMatch && typeof startMatch.index === 'number') {
    adaptationMap = normalized.slice(0, startMatch.index).trim();
    remainder = normalized.slice(startMatch.index + startMatch[0].length).trim();
  } else {
    // Fallback si no apareció el delimitador exacto de inicio
    const blockBHeading = /^#{1,4}\s*BLOQUE\s*B\b.*$/im.exec(normalized);
    if (blockBHeading && typeof blockBHeading.index === 'number') {
      adaptationMap = normalized.slice(0, blockBHeading.index).trim();
      remainder = normalized.slice(blockBHeading.index + blockBHeading[0].length).trim();
    }
  }

  // Limpiar encabezado redundante de BLOQUE B al final del mapa si vino pegado
  adaptationMap = adaptationMap
    .replace(/\n#{1,4}\s*BLOQUE\s*B[^\n]*$/i, '')
    .trim();

  let draftScript = remainder;
  let controlNote = '';

  const endMatch = END_DELIMITER_REGEX.exec(remainder);
  if (endMatch && typeof endMatch.index === 'number') {
    draftScript = remainder.slice(0, endMatch.index).trim();
    controlNote = remainder.slice(endMatch.index + endMatch[0].length).trim();
  } else {
    const blockCFallback = /^#{1,4}\s*(?:BLOQUE\s*C\b[^\n]*|Nota\s+de\s+control\b[^\n]*)$/im.exec(
      remainder
    );
    if (blockCFallback && typeof blockCFallback.index === 'number') {
      draftScript = remainder.slice(0, blockCFallback.index).trim();
      controlNote = remainder.slice(blockCFallback.index).trim();
    }
  }

  return {
    adaptationMap:
      adaptationMap ||
      '| Etapa de A | Función | Material de B | Decisión |\n|---|---|---|---|\n| — | Mapa no incluido en esta respuesta | — | — |',
    draftScript,
    controlNote: controlNote || 'Sin limitaciones estructurales relevantes.',
    suggestedTitle: extractSuggestedTitle(draftScript, 'Guion Replicado'),
  };
}

/**
 * Separa la salida del Prompt 3.1 (Script Polisher) en:
 * - Guion hablado final (entre INICIO y FIN)
 * - Nota de control (después de FIN)
 */
export function parsePhase3PolisherOutput(rawOutput: string): SplitPhase3PolisherOutput {
  let clean = (rawOutput || '').replace(/\r\n/g, '\n').trim();

  const startMatch = START_DELIMITER_REGEX.exec(clean);
  if (startMatch && typeof startMatch.index === 'number') {
    clean = clean.slice(startMatch.index + startMatch[0].length).trim();
  }

  let polishedScript = clean;
  let controlNote = '';

  const endMatch = END_DELIMITER_REGEX.exec(clean);
  if (endMatch && typeof endMatch.index === 'number') {
    polishedScript = clean.slice(0, endMatch.index).trim();
    controlNote = clean.slice(endMatch.index + endMatch[0].length).trim();
  } else {
    const noteFallback = /^#{1,4}\s*(?:[BC]\.\s*)?Nota\s+de\s+control\b.*$/im.exec(clean);
    if (noteFallback && typeof noteFallback.index === 'number') {
      polishedScript = clean.slice(0, noteFallback.index).trim();
      controlNote = clean.slice(noteFallback.index).trim();
    }
  }

  return {
    polishedScript,
    controlNote: controlNote || 'Sin incidencias relevantes.',
    suggestedTitle: extractSuggestedTitle(polishedScript, 'Guion Final'),
  };
}

/**
 * Escanea de forma determinista todas las marcas (CAMBIAR: ...) y (OPCIONAL: ...)
 * tolerando paréntesis anidados dentro de la descripción.
 */
export function extractPersonalizationMarks(scriptText: string): PersonalizationMark[] {
  if (!scriptText) return [];

  const marks: PersonalizationMark[] = [];
  const openerRegex = /\(\s*(CAMBIAR|OPCIONAL)\b/gi;
  let match: RegExpExecArray | null;
  let lastScannedEnd = 0;

  while ((match = openerRegex.exec(scriptText)) !== null) {
    const startOffset = match.index;
    if (startOffset < lastScannedEnd) continue;

    const type = match[1].toUpperCase() === 'OPCIONAL' ? 'OPCIONAL' : 'CAMBIAR';
    let depth = 1;
    let cursor = startOffset + 1;
    const maxCursor = Math.min(scriptText.length, startOffset + 600);

    while (cursor < maxCursor && depth > 0) {
      const ch = scriptText[cursor];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      cursor++;
    }

    if (depth !== 0) {
      // Paréntesis sin cierre razonable; evitar capturar texto entero
      continue;
    }

    const endOffset = cursor;
    lastScannedEnd = endOffset;

    const fullMatch = scriptText.slice(startOffset, endOffset);
    const inner = fullMatch.slice(1, -1).trim();
    const afterKeyword = inner.replace(/^(?:CAMBIAR|OPCIONAL)\s*[:\-–—]?\s*/i, '').trim();

    const excerptStart = Math.max(0, startOffset - 75);
    const rawExcerpt = scriptText.slice(excerptStart, startOffset).replace(/\s+/g, ' ').trim();
    const contextExcerpt = excerptStart > 0 && rawExcerpt ? `…${rawExcerpt}` : rawExcerpt;

    marks.push({
      id: `mark_${marks.length}_${startOffset}`,
      index: marks.length,
      type,
      fullMatch,
      instruction:
        afterKeyword ||
        (type === 'CAMBIAR'
          ? 'Reemplaza por tu propia experiencia, ejemplo o dato'
          : 'Añade un ejemplo o caso propio si aporta valor'),
      startOffset,
      endOffset,
      contextExcerpt,
    });
  }

  return marks;
}

export function countPersonalizationMarks(scriptText: string): PersonalizationMarkCounts {
  const marks = extractPersonalizationMarks(scriptText);
  const cambiarCount = marks.filter((m) => m.type === 'CAMBIAR').length;
  const optionalCount = marks.filter((m) => m.type === 'OPCIONAL').length;
  return {
    cambiarCount,
    optionalCount,
    totalCount: marks.length,
  };
}

export function verifyMarkPreservation(
  beforeScript: string,
  afterScript: string
): MarkPreservationAudit {
  const before = countPersonalizationMarks(beforeScript);
  const after = countPersonalizationMarks(afterScript);
  const exactMatch =
    before.cambiarCount === after.cambiarCount &&
    before.optionalCount === after.optionalCount;

  const summaryLine = exactMatch
    ? `Integridad verificada (Prompt 3 → 3.1): ${after.cambiarCount}/${before.cambiarCount} marcas (CAMBIAR) y ${after.optionalCount}/${before.optionalCount} marcas (OPCIONAL) conservadas intactas.`
    : `Atención (Prompt 3 → 3.1): la entrada tenía ${before.cambiarCount} (CAMBIAR) y ${before.optionalCount} (OPCIONAL), pero la salida tiene ${after.cambiarCount} (CAMBIAR) y ${after.optionalCount} (OPCIONAL). Revisa el borrador de Prompt 3 si falta alguna marca.`;

  return {
    before,
    after,
    exactMatch,
    summaryLine,
  };
}
