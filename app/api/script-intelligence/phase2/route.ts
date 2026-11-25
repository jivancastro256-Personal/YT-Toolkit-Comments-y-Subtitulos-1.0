import { NextRequest, NextResponse } from 'next/server';
import {
  getEffectivePromptText,
  readStoredServerConfig,
} from '@/lib/server-script-config';
import { runWithConfiguredProvider } from '@/lib/llm-provider';
import { splitPhase2DocumentAndNote } from '@/lib/script-phase2-parser';
import { ScriptAiProvider } from '@/lib/types';

export const maxDuration = 180;

const VALID_PROVIDERS: ScriptAiProvider[] = ['openai', 'deepseek', 'gemini'];

interface Phase2RequestBody {
  mode?: 'full' | 'refine_only';
  transcriptText?: string;
  formattedDocumentOverride?: string;
  sourceTitle?: string;
  interventionLevel?: 1 | 2 | 3;
  timestamps?: 'keep' | 'remove';
  refineAfter?: boolean;
  intensity?: 'suave' | 'intermedia';
  preserveParagraphs?: 'auto' | 'yes' | 'no';
  targetLanguage?: string;
  providerOverride?: ScriptAiProvider;
  modelOverride?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Phase2RequestBody;
    const storedDefaults = readStoredServerConfig().defaults;

    const mode = body.mode || 'full';
    const interventionLevel = (body.interventionLevel ?? storedDefaults.interventionLevel ?? 2) as 1 | 2 | 3;
    const timestamps = body.timestamps ?? storedDefaults.timestamps ?? 'keep';
    const refineAfter = body.refineAfter ?? storedDefaults.refineAfter ?? true;
    const intensity = body.intensity ?? storedDefaults.intensity ?? 'suave';
    const preserveParagraphs = body.preserveParagraphs ?? storedDefaults.preserveParagraphs ?? 'auto';
    const targetLanguage = (body.targetLanguage || storedDefaults.targetLanguage || 'Español latinoamericano').trim();
    const sourceTitle = (body.sourceTitle || '').trim();
    const providerOverride =
      body.providerOverride && VALID_PROVIDERS.includes(body.providerOverride)
        ? body.providerOverride
        : undefined;
    const modelOverride = body.modelOverride?.trim() || undefined;

    const maestroPrompt = getEffectivePromptText('00-prompt-maestro');
    const formatterPrompt = getEffectivePromptText('02-script-formatter');
    const refinerPrompt = getEffectivePromptText('02-1-script-refiner');

    const preserveParagraphLabel =
      preserveParagraphs === 'yes'
        ? 'Sí (mantener la misma cantidad de párrafos y, en lo posible, de oraciones)'
        : preserveParagraphs === 'no'
          ? 'No (puedes dividir o unir párrafos y oraciones si mejora la lectura)'
          : 'Automático (Sí si el texto ya está en el idioma de destino; correspondencia aproximada de párrafos si se traduce)';

    // MODO OPCIONAL: Refinar un documento ya formateado por Prompt 2 sin volver a correr Prompt 2
    if (mode === 'refine_only') {
      const formattedDoc = (body.formattedDocumentOverride || '').trim();
      if (!formattedDoc || formattedDoc.length < 30) {
        return NextResponse.json(
          { error: 'No hay suficiente texto formateado para ejecutar el Prompt 2.1.' },
          { status: 400 }
        );
      }

      const refineUserPrompt = [
        refinerPrompt,
        '\n---\n',
        '## PARÁMETROS SOLICITADOS PARA ESTA EJECUCIÓN',
        `- **Intensidad:** ${intensity}`,
        `- **Conservar cantidad de párrafos y oraciones:** ${preserveParagraphLabel}`,
        `- **Idioma de destino:** ${targetLanguage}`,
        '\n---\n',
        '## DOCUMENTO DE ENTRADA PROCEDENTE DEL PROMPT 2 (solo documento, sin nota de edición):\n',
        formattedDoc,
        '\n---\n',
        'Ejecuta exclusivamente la **Fase 2.1 (Prompt 2.1 — Script Refiner)** entregando el Documento editorial final (Título, Índice breve y texto completo sin timestamps) seguido de la línea exacta `=== FIN DEL DOCUMENTO ===` y luego la Nota de control editorial.',
      ].join('\n');

      const refineRes = await runWithConfiguredProvider({
        systemPrompt: maestroPrompt,
        userPrompt: refineUserPrompt,
        providerOverride,
        modelOverride,
      });

      const refinedSplit = splitPhase2DocumentAndNote(refineRes.text);

      return NextResponse.json({
        suggestedTitle: sourceTitle || refinedSplit.suggestedTitle,
        formattedDocument: formattedDoc,
        formattedNote: '',
        refinedDocument: refinedSplit.documentText,
        refinedNote: refinedSplit.controlNote,
        refineApplied: true,
        appliedParams: {
          interventionLevel,
          timestamps,
          refineAfter: true,
          intensity,
          preserveParagraphs,
          targetLanguage,
        },
        providerUsed: refineRes.provider,
        modelUsed: refineRes.model,
      });
    }

    // MODO COMPLETO: Prompt 2 -> (opcionalmente encadenado) Prompt 2.1
    const transcriptText = (body.transcriptText || '').trim();
    if (!transcriptText || transcriptText.length < 30) {
      return NextResponse.json(
        {
          error:
            'La transcripción está vacía o es demasiado corta (mínimo 30 caracteres) para formatearla.',
        },
        { status: 400 }
      );
    }

    // PASO 1: Prompt 2 — Script Formatter
    const formatterUserPrompt = [
      formatterPrompt,
      '\n---\n',
      '## PARÁMETROS SOLICITADOS PARA ESTA EJECUCIÓN',
      `- **Nivel de intervención:** Nivel ${interventionLevel}`,
      `- **Timestamps:** ${timestamps === 'keep' ? 'Conservar' : 'Retirar'}`,
      sourceTitle ? `- **Título o referencia de origen:** ${sourceTitle}` : '',
      '\n---\n',
      '## TRANSCRIPCIÓN EN BRUTO DE ENTRADA:\n',
      transcriptText,
      '\n---\n',
      'Ejecuta exclusivamente la **Fase 2 (Prompt 2 — Script Formatter)**. Entrega el documento formateado en el idioma original, seguido en una línea aparte de `=== FIN DEL DOCUMENTO ===` y después la Nota de edición breve.',
    ]
      .filter(Boolean)
      .join('\n');

    const step1Res = await runWithConfiguredProvider({
      systemPrompt: maestroPrompt,
      userPrompt: formatterUserPrompt,
      providerOverride,
      modelOverride,
    });

    const formattedSplit = splitPhase2DocumentAndNote(step1Res.text);

    // Si NO se pidió refinar después, devolver solo el resultado de Prompt 2
    if (!refineAfter) {
      return NextResponse.json({
        suggestedTitle: sourceTitle || formattedSplit.suggestedTitle,
        formattedDocument: formattedSplit.documentText,
        formattedNote: formattedSplit.controlNote,
        refinedDocument: '',
        refinedNote: '',
        refineApplied: false,
        appliedParams: {
          interventionLevel,
          timestamps,
          refineAfter: false,
          intensity,
          preserveParagraphs,
          targetLanguage,
        },
        providerUsed: step1Res.provider,
        modelUsed: step1Res.model,
      });
    }

    // PASO 2 ENCADENADO: Prompt 2.1 — Script Refiner
    // Regla estricta: pasar al Prompt 2.1 ÚNICAMENTE el documento (lo que estaba antes de === FIN DEL DOCUMENTO ===)
    const refinerUserPrompt = [
      refinerPrompt,
      '\n---\n',
      '## PARÁMETROS SOLICITADOS PARA ESTA EJECUCIÓN',
      `- **Intensidad:** ${intensity}`,
      `- **Conservar cantidad de párrafos y oraciones:** ${preserveParagraphLabel}`,
      `- **Idioma de destino:** ${targetLanguage}`,
      '\n---\n',
      '## DOCUMENTO DE ENTRADA PROCEDENTE DEL PROMPT 2 (solo documento, sin nota de edición):\n',
      formattedSplit.documentText,
      '\n---\n',
      'Ejecuta exclusivamente la **Fase 2.1 (Prompt 2.1 — Script Refiner)** entregando el Documento editorial final (Título, Índice breve y texto completo sin timestamps) seguido de la línea exacta `=== FIN DEL DOCUMENTO ===` y luego la Nota de control editorial.',
    ].join('\n');

    const step2Res = await runWithConfiguredProvider({
      systemPrompt: maestroPrompt,
      userPrompt: refinerUserPrompt,
      providerOverride,
      modelOverride,
    });

    const refinedSplit = splitPhase2DocumentAndNote(step2Res.text);

    return NextResponse.json({
      suggestedTitle: refinedSplit.suggestedTitle || sourceTitle || formattedSplit.suggestedTitle,
      formattedDocument: formattedSplit.documentText,
      formattedNote: formattedSplit.controlNote,
      refinedDocument: refinedSplit.documentText,
      refinedNote: refinedSplit.controlNote,
      refineApplied: true,
      appliedParams: {
        interventionLevel,
        timestamps,
        refineAfter: true,
        intensity,
        preserveParagraphs,
        targetLanguage,
      },
      providerUsed: step2Res.provider,
      modelUsed: step2Res.model,
    });
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: error.message || 'Error ejecutando la Fase 2 (Formatear guion).' },
      { status: 500 }
    );
  }
}
