import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { ScriptAiProvider } from './types';
import { getResolvedServerSecrets, readStoredServerConfig } from './server-script-config';

export interface LlmExecutionRequest {
  systemPrompt: string;
  userPrompt: string;
  providerOverride?: ScriptAiProvider;
  modelOverride?: string;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface LlmExecutionResult {
  text: string;
  provider: ScriptAiProvider;
  model: string;
  finishReason?: string;
  truncated?: boolean;
}

const DEPRECATED_GEMINI_MAP: Record<string, string> = {
  'gemini-1.5-flash': 'gemini-4-hydrogen',
  'gemini-1.5-pro': 'gemini-4-hydrogen',
  'gemini-pro': 'gemini-4-hydrogen',
  'gemini-2.0-flash': 'gemini-4-hydrogen',
  'gemini-2.0-pro': 'gemini-4-hydrogen',
  'gemini-2.0-flash-thinking': 'gemini-4-hydrogen',
  'gemini-flash-latest': 'gemini-4-hydrogen',
};

function createAbortError(message = 'Ejecución cancelada por el usuario.'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function isAbortLikeError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  return (
    e.name === 'AbortError' ||
    Boolean(e.message && e.message.toLowerCase().includes('aborted'))
  );
}

function combineSignalsWithTimeout(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new Error('Tiempo de espera agotado al contactar al proveedor de IA.'));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason || createAbortError());
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

export async function runWithConfiguredProvider(
  req: LlmExecutionRequest
): Promise<LlmExecutionResult> {
  if (req.signal?.aborted) {
    throw createAbortError();
  }

  const cfg = readStoredServerConfig();
  const secrets = getResolvedServerSecrets();

  // Si no se forzó un proveedor distinto en la ejecución y hay un proveedor personalizado activo, usarlo
  if (!req.providerOverride && cfg.activeCustomProviderId) {
    const custom = (cfg.customProviders || []).find((c) => c.id === cfg.activeCustomProviderId);
    if (custom) {
      if (!custom.baseUrl || !custom.apiKey) {
        throw new Error(
          `El proveedor personalizado "${custom.name}" requiere URL base y clave API configuradas en Ajustes.`
        );
      }
      const endpoint = custom.baseUrl.endsWith('/chat/completions')
        ? custom.baseUrl
        : `${custom.baseUrl.replace(/\/+$/, '')}/chat/completions`;
      const customModel = (req.modelOverride || custom.model || '').trim();
      const res = await callOpenAiCompatible({
        endpoint,
        apiKey: custom.apiKey,
        model: customModel,
        systemPrompt: req.systemPrompt,
        userPrompt: req.userPrompt,
        providerLabel: custom.name,
        maxOutputTokens: req.maxOutputTokens,
        signal: req.signal,
      });
      return {
        text: res.text,
        provider: 'openai',
        model: `${custom.name}:${customModel}`,
        finishReason: res.finishReason,
        truncated: res.truncated,
      };
    }
  }

  const provider: ScriptAiProvider = req.providerOverride || cfg.activeProvider || 'gemini';
  const configuredModel = (req.modelOverride || cfg.modelsByProvider[provider] || '').trim();

  if (provider === 'openai') {
    const apiKey = secrets.openaiApiKey;
    if (!apiKey) {
      throw new Error(
        'Falta la clave de OpenAI en Configuración. Agrégala en Configuración de Script Intelligence o cambia el proveedor activo a Gemini integrado / DeepSeek.'
      );
    }
    const model = configuredModel || 'gpt-4.1';
    const res = await callOpenAiCompatible({
      endpoint: 'https://api.openai.com/v1/chat/completions',
      apiKey,
      model,
      systemPrompt: req.systemPrompt,
      userPrompt: req.userPrompt,
      providerLabel: 'OpenAI',
      maxOutputTokens: req.maxOutputTokens,
      signal: req.signal,
    });
    return {
      text: res.text,
      provider: 'openai',
      model,
      finishReason: res.finishReason,
      truncated: res.truncated,
    };
  }

  if (provider === 'deepseek') {
    const apiKey = secrets.deepseekApiKey;
    if (!apiKey) {
      throw new Error(
        'Falta la clave de DeepSeek en Configuración. Agrégala en Configuración de Script Intelligence o cambia el proveedor activo.'
      );
    }
    const model = configuredModel || 'deepseek-chat';
    const res = await callOpenAiCompatible({
      endpoint: 'https://api.deepseek.com/chat/completions',
      apiKey,
      model,
      systemPrompt: req.systemPrompt,
      userPrompt: req.userPrompt,
      providerLabel: 'DeepSeek',
      maxOutputTokens: req.maxOutputTokens,
      signal: req.signal,
    });
    return {
      text: res.text,
      provider: 'deepseek',
      model,
      finishReason: res.finishReason,
      truncated: res.truncated,
    };
  }

  // Gemini integrado (usa exclusivamente GEMINI_API_KEY del entorno del servidor)
  if (!secrets.geminiApiKey) {
    throw new Error(
      'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Secrets o selecciona OpenAI / DeepSeek.'
    );
  }

  const normalizedGeminiModel =
    DEPRECATED_GEMINI_MAP[configuredModel.toLowerCase()] ||
    configuredModel ||
    'gemini-4-hydrogen';

  const ai = new GoogleGenAI({
    apiKey: secrets.geminiApiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const isGemini4 = normalizedGeminiModel.startsWith('gemini-4');

  let text = '';
  let finishReason: string | undefined;
  let truncated = false;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (req.signal?.aborted) {
      throw createAbortError();
    }
    try {
      const response = await ai.models.generateContent({
        model: normalizedGeminiModel,
        contents: req.userPrompt,
        config: {
          systemInstruction: req.systemPrompt,
          ...(req.maxOutputTokens ? { maxOutputTokens: req.maxOutputTokens } : {}),
          ...(req.signal ? { abortSignal: req.signal } : {}),
          ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        },
      });
      text = (response.text || '').trim();
      const rawFinishReason = response.candidates?.[0]?.finishReason;
      finishReason = rawFinishReason ? String(rawFinishReason) : undefined;
      truncated = finishReason === 'MAX_TOKENS';
      break;
    } catch (err: unknown) {
      if (req.signal?.aborted || isAbortLikeError(err)) {
        throw createAbortError();
      }
      const rawMsg = (err as Error)?.message || String(err);
      const isTransientDemand =
        rawMsg.includes('503') ||
        rawMsg.includes('UNAVAILABLE') ||
        rawMsg.toLowerCase().includes('high demand') ||
        rawMsg.includes('429') ||
        rawMsg.includes('RESOURCE_EXHAUSTED');

      if (isTransientDemand && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      if (isTransientDemand) {
        throw new Error(
          `El modelo ${normalizedGeminiModel} presenta alta demanda temporal (503). Reintenta en unos segundos o cambia de modelo en el selector.`
        );
      }

      throw new Error(`Gemini (${normalizedGeminiModel}): ${rawMsg}`);
    }
  }

  if (!text) {
    throw new Error('Gemini devolvió una respuesta vacía.');
  }

  return {
    text,
    provider: 'gemini',
    model: normalizedGeminiModel,
    finishReason,
    truncated,
  };
}

async function callOpenAiCompatible(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  providerLabel: string;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}): Promise<{ text: string; finishReason?: string; truncated: boolean }> {
  const { signal, cleanup } = combineSignalsWithTimeout(params.signal, 180000);

  const payload: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userPrompt },
    ],
  };

  if (params.maxOutputTokens) {
    if (/^(o1|o3|o4)\b/i.test(params.model.trim())) {
      payload.max_completion_tokens = params.maxOutputTokens;
    } else {
      payload.max_tokens = params.maxOutputTokens;
    }
  }

  try {
    const res = await fetch(params.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal,
    });

    const rawText = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }

    if (!res.ok) {
      const errMsg =
        data?.error?.message ||
        data?.message ||
        `Error HTTP ${res.status} en ${params.providerLabel}`;
      throw new Error(`${params.providerLabel}: ${errMsg}`);
    }

    const choice = data?.choices?.[0];
    const content = choice?.message?.content;
    const finishReason = choice?.finish_reason ? String(choice.finish_reason) : undefined;
    const truncated = finishReason === 'length';

    if (!content || typeof content !== 'string') {
      throw new Error(`${params.providerLabel} devolvió una respuesta vacía o inesperada.`);
    }

    return {
      text: content.trim(),
      finishReason,
      truncated,
    };
  } catch (err: unknown) {
    if (params.signal?.aborted || isAbortLikeError(err)) {
      throw createAbortError();
    }
    throw err;
  } finally {
    cleanup();
  }
}
