import { ScriptStructureAnalysisTabs } from './types';

export interface ParsedPhase1Output {
  summaryLine: string;
  structureSheetMarkdown: string;
  analysisTabs: ScriptStructureAnalysisTabs;
  suggestedName: string;
  suggestedTags: string[];
}

interface SectionRange {
  key:
    | 'structureSheet'
    | 'scriptCard'
    | 'blockMap'
    | 'hooksLoops'
    | 'techniques'
    | 'offerCtaClosing'
    | 'limitations'
    | 'userDecision';
  start: number;
  headerEnd: number;
}

const SECTION_PATTERNS: Array<{
  key: SectionRange['key'];
  regex: RegExp;
}> = [
  {
    key: 'structureSheet',
    regex: /^#{1,4}\s*(?:1\.?\s*)?(?:Ficha\s+de\s+Estructura(?:\s*\([^)]+\))?|ESTRUCTURA\s+A)\b.*$/im,
  },
  {
    key: 'scriptCard',
    regex: /^#{1,4}\s*(?:2\.?\s*)?Ficha\s+del\s+guion\b.*$/im,
  },
  {
    key: 'blockMap',
    regex: /^#{1,4}\s*(?:3\.?\s*)?Mapa\s+de\s+bloques\b.*$/im,
  },
  {
    key: 'hooksLoops',
    regex: /^#{1,4}\s*(?:4\.?\s*)?Hook,?\s*open\s*loops\s*y\s*re-?hooks\b.*$/im,
  },
  {
    key: 'techniques',
    regex: /^#{1,4}\s*(?:5\.?\s*)?T[ée]cnicas\s+y\s+triggers\b.*$/im,
  },
  {
    key: 'offerCtaClosing',
    regex: /^#{1,4}\s*(?:6\.?\s*)?Puente\s+a\s+la\s+oferta.*$/im,
  },
  {
    key: 'limitations',
    regex: /^#{1,4}\s*(?:7\.?\s*)?Limitaciones(?:\s+e\s+incertidumbres)?\b.*$/im,
  },
  {
    key: 'userDecision',
    regex: /^#{1,4}\s*(?:8\.?\s*)?Decisi[óo]n\s+del\s+usuario\b.*$/im,
  },
];

export function parsePhase1MarkdownOutput(markdown: string): ParsedPhase1Output {
  const clean = markdown.trim();
  const ranges: SectionRange[] = [];

  for (const pat of SECTION_PATTERNS) {
    const match = pat.regex.exec(clean);
    if (match && typeof match.index === 'number') {
      ranges.push({
        key: pat.key,
        start: match.index,
        headerEnd: match.index + match[0].length,
      });
    }
  }

  ranges.sort((a, b) => a.start - b.start);

  const firstStart = ranges.length > 0 ? ranges[0].start : 0;
  const summaryLine = firstStart > 0 ? clean.slice(0, firstStart).trim() : '';

  const extracted: Record<SectionRange['key'], string> = {
    structureSheet: '',
    scriptCard: '',
    blockMap: '',
    hooksLoops: '',
    techniques: '',
    offerCtaClosing: '',
    limitations: '',
    userDecision: '',
  };

  for (let i = 0; i < ranges.length; i++) {
    const current = ranges[i];
    const nextStart = i + 1 < ranges.length ? ranges[i + 1].start : clean.length;
    extracted[current.key] = clean.slice(current.start, nextStart).trim();
  }

  // Fallback si el modelo omitió encabezados exactos
  if (!extracted.structureSheet) {
    extracted.structureSheet = clean;
  }

  // Extraer nombre provisional desde "**A. Identidad**" o "Nombre provisional:"
  let suggestedName = 'Estructura de Guion';
  const namePatterns = [
    /Nombre\s+provisional\s*:\**\s*(.+)/i,
    /\*\*Nombre\s+provisional:\*\*\s*(.+)/i,
    /-\s*\*\*Nombre[^:]*:\*\*\s*(.+)/i,
    /\|\s*Nombre[^|]*\|\s*([^|\n]+)\|/i,
  ];
  for (const np of namePatterns) {
    const m = extracted.structureSheet.match(np);
    if (m && m[1]) {
      const candidate = m[1].replace(/\*\*/g, '').replace(/^[-:\s]+/, '').trim();
      if (candidate && candidate.length > 2 && candidate.length < 120) {
        suggestedName = candidate;
        break;
      }
    }
  }

  // Extraer etiquetas sugeridas desde tipo de contenido / tema / nicho
  const suggestedTags: string[] = [];
  const typeMatch = extracted.structureSheet.match(/Tipo\s+de\s+contenido[^:\n]*:\**\s*([^\n]+)/i);
  if (typeMatch?.[1]) {
    const tag = typeMatch[1].replace(/\*\*/g, '').split(',')[0].trim();
    if (tag && tag.length <= 40) suggestedTags.push(tag);
  }
  const nicheMatch = (extracted.scriptCard || clean).match(/(?:Nicho|Tema)\s*:\**\s*([^\n]+)/i);
  if (nicheMatch?.[1]) {
    const tag = nicheMatch[1].replace(/\*\*/g, '').split(/[.,;]/)[0].trim();
    if (tag && tag.length <= 40 && !suggestedTags.includes(tag)) {
      suggestedTags.push(tag);
    }
  }

  return {
    summaryLine: summaryLine || 'Material procesado con éxito.',
    structureSheetMarkdown: extracted.structureSheet,
    analysisTabs: {
      summaryLine: summaryLine || 'Material procesado con éxito.',
      scriptCard: extracted.scriptCard || 'No se detectó la sección Ficha del guion en la respuesta.',
      blockMap: extracted.blockMap || 'No se detectó la sección Mapa de bloques en la respuesta.',
      hooksLoops: extracted.hooksLoops || 'No se detectó la sección Hook, open loops y re-hooks.',
      techniques: extracted.techniques || 'No se detectó la sección Técnicas y triggers.',
      offerCtaClosing: extracted.offerCtaClosing || 'No se detectó la sección Puente a la oferta, CTA y cierre.',
      limitations: extracted.limitations || 'Sin limitaciones reportadas.',
      userDecision: extracted.userDecision || 'Lista para revisar, ajustar o validar.',
    },
    suggestedName,
    suggestedTags: suggestedTags.slice(0, 4),
  };
}

export function stampApprovedVersionInMarkdown(
  markdown: string,
  versionLabel: string,
  approvedDateStr: string
): string {
  let updated = markdown;

  // Actualizar título si dice (borrador)
  updated = updated.replace(
    /Ficha\s+de\s+Estructura\s*\(borrador\)/gi,
    `Ficha de Estructura Aprobada (${versionLabel})`
  );

  // Actualizar estado BORRADOR — no aprobada -> Aprobada · versión · fecha
  if (/BORRADOR\s*[—-]?\s*no aprobada/i.test(updated)) {
    updated = updated.replace(
      /BORRADOR\s*[—-]?\s*no aprobada[^\n]*/gi,
      `Aprobada · ${versionLabel} · ${approvedDateStr}`
    );
  } else if (/Estado\s*:\**\s*[^\n]+/i.test(updated)) {
    updated = updated.replace(
      /(Estado\s*:\**\s*)([^\n]+)/i,
      `$1Aprobada · ${versionLabel} · ${approvedDateStr}`
    );
  }

  return updated;
}
