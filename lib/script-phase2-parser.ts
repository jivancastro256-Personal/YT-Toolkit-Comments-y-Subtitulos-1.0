export interface SplitPhase2Output {
  documentText: string;
  controlNote: string;
  suggestedTitle: string;
}

const START_DELIMITER_REGEX = /^[`*>#\s]*===\s*INICIO\s+DEL\s+DOCUMENTO\s*===[`*\s]*$/im;
const END_DELIMITER_REGEX = /^[`*>#\s]*===\s*FIN\s+DEL\s+DOCUMENTO\s*===[`*\s]*$/im;

/**
 * Separa el documento limpio de la nota de control usando las líneas delimitadoras exactas
 * definidas en el Prompt Maestro y Prompts 2 / 2.1.
 */
export function splitPhase2DocumentAndNote(rawOutput: string): SplitPhase2Output {
  let clean = (rawOutput || '').replace(/\r\n/g, '\n').trim();

  // Si trae delimitador de inicio, tomar desde después de esa línea
  const startMatch = START_DELIMITER_REGEX.exec(clean);
  if (startMatch && typeof startMatch.index === 'number') {
    clean = clean.slice(startMatch.index + startMatch[0].length).trim();
  }

  let documentText = clean;
  let controlNote = '';

  const endMatch = END_DELIMITER_REGEX.exec(clean);
  if (endMatch && typeof endMatch.index === 'number') {
    documentText = clean.slice(0, endMatch.index).trim();
    controlNote = clean.slice(endMatch.index + endMatch[0].length).trim();
  } else {
    // Fallback suave si el modelo escribió encabezado de nota sin delimitador exacto
    const noteFallbackRegex = /^#{1,4}\s*(?:[BC]\.\s*)?Nota\s+de\s+(?:edici[óo]n|control(?:\s+editorial)?)\b.*$/im;
    const fallbackMatch = noteFallbackRegex.exec(clean);
    if (fallbackMatch && typeof fallbackMatch.index === 'number') {
      documentText = clean.slice(0, fallbackMatch.index).trim();
      controlNote = clean.slice(fallbackMatch.index).trim();
    }
  }

  // Extraer título sugerido desde el primer heading H1/H2 o primera línea no vacía
  let suggestedTitle = 'Guion Formateado';
  const headingMatch = documentText.match(/^#{1,3}\s+(.+)$/m);
  if (headingMatch?.[1]) {
    const candidate = headingMatch[1].replace(/[*_`]/g, '').trim();
    if (candidate && candidate.length > 2) {
      suggestedTitle = candidate.slice(0, 120);
    }
  } else {
    const firstLine = documentText
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 4);
    if (firstLine) {
      suggestedTitle = firstLine.replace(/[*_`#]/g, '').slice(0, 90);
    }
  }

  return {
    documentText,
    controlNote: controlNote || 'Sin incidencias relevantes.',
    suggestedTitle,
  };
}
