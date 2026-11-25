import { NextRequest, NextResponse } from 'next/server';
import {
  getEffectivePromptText,
  readStoredServerConfig,
} from '@/lib/server-script-config';
import { runWithConfiguredProvider } from '@/lib/llm-provider';
import {
  parsePhase3PolisherOutput,
  parsePhase3ReplicatorOutput,
  verifyMarkPreservation,
  countPersonalizationMarks,
} from '@/lib/script-phase3-parser';
import { ScriptAiProvider } from '@/lib/types';

export const maxDuration = 180;

const VALID_PROVIDERS: ScriptAiProvider[] = ['openai', 'deepseek', 'gemini'];

interface Phase3RequestBody {
  mode?: 'full' | 'polish_only';
  structureSheetMarkdown?: string;
  structureTitle?: string;
  structureStatus?: string;
  contentBText?: string;
  contentBTitle?: string;
  draftScriptOverride?: string;
  existingAdaptationMap?: string;
  ctaOrOffer?: string;
  targetLength?: string;
  additionalInstructions?: string;
  polishAfter?: boolean;
  intensity?: 'suave' | 'intermedia';
  preserveParagraphs?: 'auto' | 'yes' | 'no';
  targetLanguage?: string;
  providerOverride?: ScriptAiProvider;
  modelOverride?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Phase3RequestBody;
    const storedDefaults = readStoredServerConfig().defaults;

    const mode = body.mode || 'full';
    const polishAfter = body.polishAfter ?? true;
    const intensity = body.intensity ?? storedDefaults.intensity ?? 'suave';
    const preserveParagraphs = body.preserveParagraphs ?? storedDefaults.preserveParagraphs ?? 'auto';
    const targetLanguage = (
      body.targetLanguage ||
      storedDefaults.targetLanguage ||
      'Español latinoamericano'
    ).trim();
    const contentBTitle = (body.contentBTitle || '').trim();
    const structureTitle = (body.structureTitle || '').trim();
    const providerOverride =
      body.providerOverride && VALID_PROVIDERS.includes(body.providerOverride)
        ? body.providerOverride
        : undefined;
    const modelOverride = body.modelOverride?.trim() || undefined;

    const maestroPrompt = getEffectivePromptText('00-prompt-maestro');
    const replicatorPrompt = getEffectivePromptText('03-script-replicator');
    const polisherPrompt = getEffectivePromptText('03-1-script-polisher');

    const preserveParagraphLabel =
      preserveParagraphs === 'yes'
        ? 'Sí (mantener la misma cantidad de párrafos y, en lo posible, de oraciones; las marcas de personalización no cuentan como oraciones)'
        : preserveParagraphs === 'no'
          ? 'No (puedes dividir o unir párrafos y oraciones cuando ayude a la comprensión)'
          : 'Automático (Sí si el guion ya está en el idioma de destino; correspondencia aproximada de párrafos si se traduce)';

    // MODO POLISH_ONLY: Pulir un guion ya creado por Prompt 3 con Prompt 3.1
    if (mode === 'polish_only') {
      const draftScript = (body.draftScriptOverride || '').trim();
      if (!draftScript || draftScript.length < 40) {
        return NextResponse.json(
          { error: 'No hay suficiente texto del guion generado por Prompt 3 para pulir.' },
          { status: 400 }
        );
      }

      const polisherUserPrompt = [
        polisherPrompt,
        '\n---\n',
        '## PARÁMETROS SOLICITADOS PARA ESTA EJECUCIÓN',
        `- **Intensidad:** ${intensity}`,
        `- **Conservar cantidad de párrafos y oraciones:** ${preserveParagraphLabel}`,
        `- **Idioma de destino:** ${targetLanguage}`,
        '\n---\n',
        '## GUION DE ENTRADA PROCEDENTE DEL PROMPT 3 (solo guion entre delimitadores, sin mapa ni nota):\n',
        '=== INICIO DEL DOCUMENTO ===',
        draftScript,
        '=== FIN DEL DOCUMENTO ===',
        '\n---\n',
        'Ejecuta exclusivamente la **Fase 3.1 (Prompt 3.1 — Script Polisher)**. Entrega el Guion final entre `=== INICIO DEL DOCUMENTO ===` y `=== FIN DEL DOCUMENTO ===` conservando TODAS las marcas `(CAMBIAR: …)` y `(OPCIONAL: …)` intactas y en la misma cantidad exacta, seguido después por la Nota de control.',
      ].join('\n');

      const polishRes = await runWithConfiguredProvider({
        systemPrompt: maestroPrompt,
        userPrompt: polisherUserPrompt,
        providerOverride,
        modelOverride,
      });

      const polishedSplit = parsePhase3PolisherOutput(polishRes.text);
      const marksAudit = verifyMarkPreservation(draftScript, polishedSplit.polishedScript);

      return NextResponse.json({
        suggestedTitle: contentBTitle || polishedSplit.suggestedTitle,
        adaptationMap: body.existingAdaptationMap || '',
        draftScript,
        draftControlNote: '',
        polishedScript: polishedSplit.polishedScript,
        polishedControlNote: polishedSplit.controlNote,
        polishApplied: true,
        marksAudit,
        appliedParams: {
          polishAfter: true,
          intensity,
          preserveParagraphs,
          targetLanguage,
        },
        providerUsed: polishRes.provider,
        modelUsed: polishRes.model,
      });
    }

    // MODO COMPLETO: Prompt 3 -> (opcionalmente encadenado) Prompt 3.1
    const structureSheet = (body.structureSheetMarkdown || '').trim();
    const contentBText = (body.contentBText || '').trim();

    if (!structureSheet || structureSheet.length < 40) {
      return NextResponse.json(
        {
          error:
            'Debes seleccionar una Estructura A de la biblioteca o subir una ficha válida antes de crear el guion.',
        },
        { status: 400 }
      );
    }

    if (!contentBText || contentBText.length < 40) {
      return NextResponse.json(
        {
          error:
            'Debes pegar o subir el Contenido B (guion, transcripción o material fuente de al menos 40 caracteres).',
        },
        { status: 400 }
      );
    }

    const ctaOrOffer = (body.ctaOrOffer || '').trim();
    const targetLength = (body.targetLength || '').trim();
    const additionalInstructions = (body.additionalInstructions || '').trim();

    // PASO 1: Prompt 3 — Script Replicator
    const replicatorUserPrompt = [
      replicatorPrompt,
      '\n---\n',
      '## ENTRADAS Y PARÁMETROS PARA ESTA EJECUCIÓN',
      structureTitle
        ? `- **Referencia de Estructura A:** ${structureTitle}${
            body.structureStatus ? ` (${body.structureStatus})` : ''
          }`
        : '',
      contentBTitle ? `- **Título o referencia del Contenido B:** ${contentBTitle}` : '',
      `- **CTA u oferta propia:** ${
        ctaOrOffer ||
        'No especificada (redacta una CTA genérica al final y márcala con (CAMBIAR: reemplaza por tu CTA u oferta))'
      }`,
      targetLength ? `- **Duración o extensión objetivo:** ${targetLength}` : '',
      additionalInstructions ? `- **Instrucciones adicionales del usuario:** ${additionalInstructions}` : '',
      '\n---\n',
      '## ESTRUCTURA A (FICHA DE ESTRUCTURA):\n',
      structureSheet,
      '\n---\n',
      '## CONTENIDO B (MATERIAL FUENTE):\n',
      contentBText,
      '\n---\n',
      'Ejecuta exclusivamente la **Fase 3 (Prompt 3 — Script Replicator)**. Entrega en orden:\n1) ### BLOQUE A — Mapa de adaptación A → B\n2) ### BLOQUE B — Guion hablado completo (estrictamente entre `=== INICIO DEL DOCUMENTO ===` y `=== FIN DEL DOCUMENTO ===`)\n3) ### BLOQUE C — Nota de control.\nRecuerda escribir en el idioma del Contenido B, pero escribir TODAS las marcas `(CAMBIAR: …)` y `(OPCIONAL: …)` en español.',
    ]
      .filter(Boolean)
      .join('\n');

    const step1Res = await runWithConfiguredProvider({
      systemPrompt: maestroPrompt,
      userPrompt: replicatorUserPrompt,
      providerOverride,
      modelOverride,
    });

    const replicatorSplit = parsePhase3ReplicatorOutput(step1Res.text);
    const draftMarksCounts = countPersonalizationMarks(replicatorSplit.draftScript);

    if (!polishAfter) {
      return NextResponse.json({
        suggestedTitle: contentBTitle || replicatorSplit.suggestedTitle,
        adaptationMap: replicatorSplit.adaptationMap,
        draftScript: replicatorSplit.draftScript,
        draftControlNote: replicatorSplit.controlNote,
        polishedScript: '',
        polishedControlNote: '',
        polishApplied: false,
        marksAudit: {
          before: draftMarksCounts,
          after: draftMarksCounts,
          exactMatch: true,
          summaryLine: `Prompt 3 generó ${draftMarksCounts.cambiarCount} marcas (CAMBIAR) y ${draftMarksCounts.optionalCount} marcas (OPCIONAL).`,
        },
        appliedParams: {
          polishAfter: false,
          intensity,
          preserveParagraphs,
          targetLanguage,
        },
        providerUsed: step1Res.provider,
        modelUsed: step1Res.model,
      });
    }

    // PASO 2 ENCADENADO: Prompt 3.1 — Script Polisher
    // Regla estricta: pasar únicamente el guion extraído entre === INICIO DEL DOCUMENTO === y === FIN DEL DOCUMENTO ===
    const polisherUserPrompt = [
      polisherPrompt,
      '\n---\n',
      '## PARÁMETROS SOLICITADOS PARA ESTA EJECUCIÓN',
      `- **Intensidad:** ${intensity}`,
      `- **Conservar cantidad de párrafos y oraciones:** ${preserveParagraphLabel}`,
      `- **Idioma de destino:** ${targetLanguage}`,
      `- **Marcas presentes en entrada:** ${draftMarksCounts.cambiarCount} (CAMBIAR) y ${draftMarksCounts.optionalCount} (OPCIONAL). Deben mantenerse TODAS intactas en número y posición relativa.`,
      '\n---\n',
      '## GUION DE ENTRADA PROCEDENTE DEL PROMPT 3 (solo guion entre delimitadores, sin mapa ni nota):\n',
      '=== INICIO DEL DOCUMENTO ===',
      replicatorSplit.draftScript,
      '=== FIN DEL DOCUMENTO ===',
      '\n---\n',
      'Ejecuta exclusivamente la **Fase 3.1 (Prompt 3.1 — Script Polisher)**. Entrega el Guion final entre `=== INICIO DEL DOCUMENTO ===` y `=== FIN DEL DOCUMENTO ===` manteniendo intactas todas las marcas `(CAMBIAR: …)` y `(OPCIONAL: …)`, seguido después por la Nota de control.',
    ].join('\n');

    const step2Res = await runWithConfiguredProvider({
      systemPrompt: maestroPrompt,
      userPrompt: polisherUserPrompt,
      providerOverride,
      modelOverride,
    });

    const polishedSplit = parsePhase3PolisherOutput(step2Res.text);
    const marksAudit = verifyMarkPreservation(
      replicatorSplit.draftScript,
      polishedSplit.polishedScript
    );

    return NextResponse.json({
      suggestedTitle:
        contentBTitle || polishedSplit.suggestedTitle || replicatorSplit.suggestedTitle,
      adaptationMap: replicatorSplit.adaptationMap,
      draftScript: replicatorSplit.draftScript,
      draftControlNote: replicatorSplit.controlNote,
      polishedScript: polishedSplit.polishedScript,
      polishedControlNote: polishedSplit.controlNote,
      polishApplied: true,
      marksAudit,
      appliedParams: {
        polishAfter: true,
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
      { error: error.message || 'Error ejecutando la Fase 3 (Crear guion).' },
      { status: 500 }
    );
  }
}
