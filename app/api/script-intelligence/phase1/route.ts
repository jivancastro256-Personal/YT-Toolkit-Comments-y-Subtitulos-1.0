import { NextRequest, NextResponse } from 'next/server';
import { getEffectivePromptText } from '@/lib/server-script-config';
import { runWithConfiguredProvider } from '@/lib/llm-provider';
import { parsePhase1MarkdownOutput } from '@/lib/script-phase1-parser';
import { ScriptAiProvider } from '@/lib/types';

export const maxDuration = 120;

const VALID_PROVIDERS: ScriptAiProvider[] = ['openai', 'deepseek', 'gemini'];

interface Phase1RequestBody {
  scriptText?: string;
  sourceTitleOrUrl?: string;
  likedAspect?: string;
  performanceNotes?: string;
  channelContext?: string;
  providerOverride?: ScriptAiProvider;
  modelOverride?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Phase1RequestBody;
    const scriptText = (body.scriptText || '').trim();

    if (!scriptText || scriptText.length < 30) {
      return NextResponse.json(
        {
          error:
            'El material del guion está vacío o es demasiado corto (mínimo 30 caracteres) para extraer una estructura fiable.',
        },
        { status: 400 }
      );
    }

    const maestroPrompt = getEffectivePromptText('00-prompt-maestro');
    const phase1Prompt = getEffectivePromptText('01-script-intelligence');

    const optionalLines: string[] = [];
    if (body.sourceTitleOrUrl?.trim()) {
      optionalLines.push(`- **Título / Origen:** ${body.sourceTitleOrUrl.trim()}`);
    }
    if (body.likedAspect?.trim()) {
      optionalLines.push(`- **Qué me gustó (priorizar):** ${body.likedAspect.trim()}`);
    }
    if (body.performanceNotes?.trim()) {
      optionalLines.push(`- **Datos de rendimiento (solo contexto):** ${body.performanceNotes.trim()}`);
    }
    if (body.channelContext?.trim()) {
      optionalLines.push(`- **Contexto del canal / audiencia:** ${body.channelContext.trim()}`);
    }

    const userPrompt = [
      phase1Prompt,
      '\n---\n',
      '## MATERIAL DE ENTRADA ENTREGADO POR EL USUARIO (GUION A)',
      optionalLines.length > 0 ? optionalLines.join('\n') : '- Sin campos opcionales adicionales.',
      '\n### Texto / Transcripción del Guion A:\n',
      scriptText,
      '\n---\n',
      'Ejecuta exclusivamente la **Fase 1 (Prompt 1 — Script Intelligence)** respetando exactamente el formato de entrega numerado del 1 al 8:\n' +
        '1. ## 1. Ficha de Estructura (borrador)\n' +
        '2. ## 2. Ficha del guion\n' +
        '3. ## 3. Mapa de bloques\n' +
        '4. ## 4. Hook, open loops y re-hooks\n' +
        '5. ## 5. Técnicas y triggers\n' +
        '6. ## 6. Puente a la oferta, CTA y cierre\n' +
        '7. ## 7. Limitaciones e incertidumbres\n' +
        '8. ## 8. Decisión del usuario',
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

    const parsed = parsePhase1MarkdownOutput(result.text);

    return NextResponse.json({
      parsed,
      rawMarkdown: result.text,
      providerUsed: result.provider,
      modelUsed: result.model,
    });
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: error.message || 'Error ejecutando el análisis de Fase 1.' },
      { status: 500 }
    );
  }
}
