import fs from 'fs';
import path from 'path';
import { ScriptPromptId } from './types';

export interface ScriptPromptDefinition {
  id: ScriptPromptId;
  code: string;
  name: string;
  version: string;
  fileName: string;
  assetFileName: string;
  description: string;
}

export const SCRIPT_PROMPT_DEFINITIONS: ScriptPromptDefinition[] = [
  {
    id: '00-prompt-maestro',
    code: 'Prompt 00',
    name: 'Prompt Maestro Central',
    version: '2.0',
    fileName: '00-prompt-maestro.md',
    assetFileName: '00-prompt-maestro_682b6cc8.md',
    description: 'Arnés central del sistema: fija las reglas comunes de fidelidad, evidencia, autoría y aprobación humana.',
  },
  {
    id: '01-script-intelligence',
    code: 'Prompt 1',
    name: 'Script Intelligence',
    version: '2.0',
    fileName: '01-script-intelligence.md',
    assetFileName: '01-script-intelligence_a73145e6.md',
    description: 'Fase 1: Extracción de arquitectura narrativa y persuasiva del guion A en Ficha de Estructura reutilizable.',
  },
  {
    id: '02-script-formatter',
    code: 'Prompt 2',
    name: 'Script Formatter',
    version: '2.0',
    fileName: '02-script-formatter.md',
    assetFileName: '02-script-formatter_f9bafc6a.md',
    description: 'Fase 2: Limpieza, organización y formateo editorial de transcripciones conservando fidelidad e idioma original.',
  },
  {
    id: '02-1-script-refiner',
    code: 'Prompt 2.1',
    name: 'Script Refiner',
    version: '2.0',
    fileName: '02-1-script-refiner.md',
    assetFileName: '02-1-script-refiner_e27e4fb5.md',
    description: 'Fase 2.1: Traducción natural y refinamiento de lectura del documento generado por Prompt 2.',
  },
  {
    id: '02-2-script-persuader',
    code: 'Prompt 2.2',
    name: 'Script Persuader',
    version: '1.1',
    fileName: '02-2-script-persuader.md',
    assetFileName: 'prompt-2-2-script-persuader_2ac9497a.md',
    description: 'Fase 2.2: Pulido persuasivo línea por línea estilo carta de ventas o advertorial sin omitir ni inventar contenido.',
  },
  {
    id: '02-3-avatar-extractor',
    code: 'Prompt 2.3',
    name: 'Extractor de Avatar y Cliente Ideal',
    version: '1.0',
    fileName: '02-3-avatar-extractor.md',
    assetFileName: '02-3-avatar-extractor.md',
    description: 'Fase 2.3: Extracción del nicho, subnicho, avatar principal, 2 secundarios, perfiles adyacentes, mapa de empatía, motivadores Life-Force 8 y voz del usuario.',
  },
  {
    id: '03-script-replicator',
    code: 'Prompt 3',
    name: 'Script Replicator',
    version: '2.0',
    fileName: '03-script-replicator.md',
    assetFileName: '03-script-replicator_f7327522.md',
    description: 'Fase 3: Creación de un guion hablado nuevo aplicando Estructura A aprobada a Contenido B con marcas (CAMBIAR)/(OPCIONAL).',
  },
  {
    id: '03-1-script-polisher',
    code: 'Prompt 3.1',
    name: 'Script Polisher',
    version: '1.0',
    fileName: '03-1-script-polisher.md',
    assetFileName: '03-1-script-polisher_265d4ff7.md',
    description: 'Fase 3.1: Traducción, pulido hablado y preservación intacta de marcas del guion generado por Prompt 3.',
  },
];

const cachedPromptTexts = new Map<ScriptPromptId, string>();

export function getDefaultPromptText(promptId: ScriptPromptId): string {
  const cached = cachedPromptTexts.get(promptId);
  if (cached) return cached;

  const def = SCRIPT_PROMPT_DEFINITIONS.find((d) => d.id === promptId);
  if (!def) {
    throw new Error(`Prompt no reconocido: ${promptId}`);
  }

  const candidatePaths = [
    path.join(process.cwd(), 'public', 'assets', 'aistudio', def.assetFileName),
    path.join(process.cwd(), 'public', 'assets', 'aistudio', def.fileName),
  ];

  for (const p of candidatePaths) {
    try {
      if (fs.existsSync(p)) {
        const content = fs.readFileSync(p, 'utf8');
        cachedPromptTexts.set(promptId, content);
        return content;
      }
    } catch {
      // Continuar con siguiente ruta
    }
  }

  throw new Error(`No se encontró el archivo fuente del prompt ${def.fileName}.`);
}
