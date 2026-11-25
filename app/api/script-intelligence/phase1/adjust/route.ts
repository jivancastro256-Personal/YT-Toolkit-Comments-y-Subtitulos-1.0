import { NextRequest, NextResponse } from 'next/server';
import { getEffectivePromptText } from '@/lib/server-script-config';
import { runWithConfiguredProvider } from '@/lib/llm-provider';
import { ScriptAiProvider } from '@/lib/types';

export const maxDuration = 120;

const VALID_PROVIDERS: ScriptAiProvider[] = ['openai', 'deepseek', 'gemini'];

interface Phase1AdjustBody {
  currentStructureSheet?: string;
  analysisContext?: string;
  instruction?: string;
  sourceTitleOrUrl?: string;
  providerOverride?: ScriptAiProvider;
  modelOverride?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Phase1AdjustBody;
    const currentSheet = (body.currentStructureSheet || '').trim();
    const instruction = (body.instruction || '').trim();

    if (!currentSheet) {
      return NextResponse.json(
        { error: 'No hay ninguna Ficha de Estructura actual para ajustar.' },
        { status: 400 }
      );
    }

    if (!instruction) {
      return NextResponse.json(
        { error: 'Escribe la instrucción de ajuste que deseas solicitar a la IA.' },
        { status: 400 }
      );
    }

    const maestroPrompt = getEffectivePromptText('00-prompt-maestro');
    const phase1Prompt = getEffectivePromptText('01-script-intelligence');

    const userPrompt = [
      'Estás asistiendo en la revisión editorial de la **Fase 1 (Prompt 1 — Script Intelligence)**.',
      'Recuerda las reglas del Prompt Maestro (§9 y §13): integra las correcciones solicitadas en la revisión en curso sin alterar en silencio decisiones previas que no fueron objetadas, manteniendo el rigor y la transferibilidad de la Ficha de Estructura.',
      '\n### Reglas de formato de la Ficha de Estructura (referencia de Prompt 1):',
      'Debe mantener exactamente las subsecciones **A. Identidad** hasta **H. Preguntas pendientes** (con tabla completa en **B. Secuencia de etapas** y ejemplos en otro tema).',
      '\n---\n',
      body.sourceTitleOrUrl ? `**Origen del Guion A:** ${body.sourceTitleOrUrl}\n` : '',
      '### FICHA DE ESTRUCTURA ACTUAL:',
      currentSheet,
      body.analysisContext
        ? `\n### ANÁLISIS DE APOYO PREVIO (contexto verificable):\n${body.analysisContext.slice(0, 14000)}`
        : '',
      '\n---\n',
      `### INSTRUCCIÓN DE AJUSTE DEL USUARIO:\n${instruction}`,
      '\n---\n',
      'Entrega ÚNICAMENTE la **Ficha de Estructura actualizada** en Markdown limpio (empezando con su título `## 1. Ficha de Estructura (borrador)`), aplicando con precisión el cambio pedido y conservando el estado actual salvo que se indique lo contrario. No incluyas explicaciones largas fuera de la ficha.\n\n### REFERENCIA DE FORMATO (Prompt 1 — Etapa 6):\n' +
        phase1Prompt.slice(0, 2200),
    ].join('\n');

    const providerOverride =
      body.providerOverride && VALID_PROVIDERS.includes(body.providerOverride)
        ? body.providerOverride
        : undefined;
    const modelOverride = body.modelOverride?.trim() || undefined;

    const result = await runWithConfiguredProvider({
      systemPrompt: maestroPrompt,
      userPrompt,
      providerOverride,
      modelOverride,
    });

    return NextResponse.json({
      structureSheetMarkdown: result.text.trim(),
      providerUsed: result.provider,
      modelUsed: result.model,
    });
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: error.message || 'No se pudo aplicar el ajuste a la Ficha de Estructura.' },
      { status: 500 }
    );
  }
}
