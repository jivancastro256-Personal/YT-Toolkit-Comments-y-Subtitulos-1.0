import { NextRequest, NextResponse } from 'next/server';
import {
  getEffectivePromptText,
  readStoredServerConfig,
} from '@/lib/server-script-config';
import { runWithConfiguredProvider } from '@/lib/llm-provider';
import {
  splitPersuaderOutput,
  validatePersuaderInputLength,
} from '@/lib/script-persuader-utils';
import { ScriptAiProvider } from '@/lib/types';

export const maxDuration = 180;

const VALID_PROVIDERS: ScriptAiProvider[] = ['openai', 'deepseek', 'gemini'];

interface PersuaderRequestBody {
  inputText?: string;
  underlineEnabled?: boolean;
  includeMaestroSystem?: boolean;
  providerOverride?: ScriptAiProvider;
  modelOverride?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as PersuaderRequestBody;

    const inputText = (body.inputText || '').trim();
    if (!inputText || inputText.length < 20) {
      return NextResponse.json(
        {
          error:
            'El texto de entrada está vacío o es demasiado corto (mínimo 20 caracteres) para ejecutar Script Persuader.',
        },
        { status: 400 }
      );
    }

    const underlineEnabled = Boolean(body.underlineEnabled);
    const includeMaestroSystem = Boolean(body.includeMaestroSystem);

    const cfg = readStoredServerConfig();
    const provider: ScriptAiProvider =
      body.providerOverride && VALID_PROVIDERS.includes(body.providerOverride)
        ? body.providerOverride
        : cfg.activeProvider || 'openai';

    const model = (
      body.modelOverride?.trim() ||
      cfg.modelsByProvider[provider] ||
      ''
    ).trim();

    // Leer Prompt 2.2 dinámicamente desde la biblioteca editable en cada ejecución (nunca hardcodeado)
    const persuaderPrompt = getEffectivePromptText('02-2-script-persuader');
    const systemPrompt = includeMaestroSystem
      ? `${getEffectivePromptText('00-prompt-maestro')}\n\n---\n\n${persuaderPrompt}`
      : persuaderPrompt;

    // Validación previa al envío contra ventana del modelo y límite de salida (nunca recortar en silencio)
    const preflight = validatePersuaderInputLength({
      inputText,
      systemPromptChars: systemPrompt.length,
      provider,
      model,
    });

    if (!preflight.ok) {
      return NextResponse.json(
        {
          error:
            preflight.warningMessage ||
            'El texto es demasiado largo para el modelo seleccionado.',
          preflight,
        },
        { status: 400 }
      );
    }

    const underlineLine = underlineEnabled ? 'Subrayado: sí' : 'Subrayado: no';
    const userPrompt = `${underlineLine}\n\n<TEXTO>\n${inputText}\n</TEXTO>`;

    const llmRes = await runWithConfiguredProvider({
      systemPrompt,
      userPrompt,
      providerOverride: provider,
      modelOverride: model || undefined,
      maxOutputTokens: preflight.maxOutputTokens,
      signal: req.signal,
    });

    const split = splitPersuaderOutput(llmRes.text);

    return NextResponse.json({
      persuasiveText: split.persuasiveText,
      observations: split.observations,
      hasSeparator: split.hasSeparator,
      suggestedTitle: split.suggestedTitle,
      truncated: Boolean(llmRes.truncated),
      finishReason: llmRes.finishReason || null,
      providerUsed: llmRes.provider,
      modelUsed: llmRes.model,
      underlineEnabled,
      includeMaestroSystem,
    });
  } catch (err: unknown) {
    const error = err as Error;
    if (error?.name === 'AbortError' || req.signal.aborted) {
      return NextResponse.json(
        { error: 'Ejecución cancelada por el usuario.', aborted: true },
        { status: 499 }
      );
    }
    return NextResponse.json(
      { error: error.message || 'Error ejecutando Script Persuader (Prompt 2.2).' },
      { status: 500 }
    );
  }
}
