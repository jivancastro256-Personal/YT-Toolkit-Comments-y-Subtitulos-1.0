import { NextRequest, NextResponse } from 'next/server';
import {
  getEffectivePromptText,
  readStoredServerConfig,
} from '@/lib/server-script-config';
import { runWithConfiguredProvider } from '@/lib/llm-provider';
import {
  estimateTokensConservative,
  getModelTokenBudgets,
} from '@/lib/script-persuader-utils';
import { ScriptAiProvider } from '@/lib/types';

export const maxDuration = 180;

const VALID_PROVIDERS: ScriptAiProvider[] = ['openai', 'deepseek', 'gemini'];

interface AvatarRequestBody {
  inputText?: string;
  sourceTitle?: string;
  sourceTab?: 'refined' | 'formatted';
  includeMaestroSystem?: boolean;
  providerOverride?: ScriptAiProvider;
  modelOverride?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as AvatarRequestBody;

    const inputText = (body.inputText || '').trim();
    if (!inputText || inputText.length < 30) {
      return NextResponse.json(
        {
          error:
            'El guion de entrada está vacío o es demasiado corto (mínimo 30 caracteres) para extraer el avatar.',
        },
        { status: 400 }
      );
    }

    const sourceTitle = (body.sourceTitle || '').trim();
    const sourceTab = body.sourceTab === 'formatted' ? 'formatted' : 'refined';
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

    // Leer Prompt 2.3 dinámicamente desde la biblioteca editable en cada ejecución
    const avatarPrompt = getEffectivePromptText('02-3-avatar-extractor');
    const systemPrompt = includeMaestroSystem
      ? `${getEffectivePromptText('00-prompt-maestro')}\n\n---\n\n${avatarPrompt}`
      : avatarPrompt;

    const budget = getModelTokenBudgets(provider, model);
    const estSystemTokens = estimateTokensConservative(systemPrompt);
    const estInputTokens = estimateTokensConservative(inputText);
    const reservedOutputTokens = Math.min(budget.maxOutputTokens, 10000);

    if (estSystemTokens + estInputTokens + reservedOutputTokens > budget.contextWindowTokens * 0.96) {
      return NextResponse.json(
        {
          error: `El guion (${estInputTokens.toLocaleString()} tokens est.) más el prompt de sistema supera la ventana de contexto de ${model || provider} (~${budget.contextWindowTokens.toLocaleString()} tokens). Cambia a un modelo con mayor contexto como gpt-4.1 o gemini-3.1-flash-lite.`,
        },
        { status: 400 }
      );
    }

    const userPrompt = [
      sourceTitle ? `TÍTULO O REFERENCIA DEL GUION: ${sourceTitle}` : '',
      `ORIGEN DEL TEXTO: ${sourceTab === 'refined' ? 'Guion Refinado (Prompt 2.1)' : 'Guion Formateado (Prompt 2)'}`,
      '',
      '<GUION>',
      inputText,
      '</GUION>',
    ]
      .filter(Boolean)
      .join('\n');

    const llmRes = await runWithConfiguredProvider({
      systemPrompt,
      userPrompt,
      providerOverride: provider,
      modelOverride: model || undefined,
      maxOutputTokens: budget.maxOutputTokens,
      signal: req.signal,
    });

    return NextResponse.json({
      avatarMarkdown: llmRes.text,
      truncated: Boolean(llmRes.truncated),
      finishReason: llmRes.finishReason || null,
      providerUsed: llmRes.provider,
      modelUsed: llmRes.model,
      includeMaestroSystem,
      sourceTab,
    });
  } catch (err: unknown) {
    const error = err as Error;
    if (error?.name === 'AbortError' || req.signal.aborted) {
      return NextResponse.json(
        { error: 'Extracción de avatar cancelada por el usuario.', aborted: true },
        { status: 499 }
      );
    }
    return NextResponse.json(
      { error: error.message || 'Error ejecutando el Extractor de Avatar (Prompt 2.3).' },
      { status: 500 }
    );
  }
}
