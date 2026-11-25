import { NextRequest, NextResponse } from 'next/server';
import {
  getPublicScriptConfig,
  UpdateScriptConfigInput,
  updateStoredServerConfig,
} from '@/lib/server-script-config';
import { ScriptAiProvider, ScriptPromptId } from '@/lib/types';

const VALID_PROVIDERS: ScriptAiProvider[] = ['openai', 'deepseek', 'gemini'];
const VALID_PROMPT_IDS: ScriptPromptId[] = [
  '00-prompt-maestro',
  '01-script-intelligence',
  '02-script-formatter',
  '02-1-script-refiner',
  '02-2-script-persuader',
  '02-3-avatar-extractor',
  '03-script-replicator',
  '03-1-script-polisher',
];

export async function GET() {
  try {
    const config = getPublicScriptConfig();
    return NextResponse.json(config);
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: `No se pudo leer la configuración: ${error.message || 'Error desconocido'}` },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<UpdateScriptConfigInput>;

    if (body.activeProvider && !VALID_PROVIDERS.includes(body.activeProvider)) {
      return NextResponse.json(
        { error: 'Proveedor de IA no válido. Usa openai, deepseek o gemini.' },
        { status: 400 }
      );
    }

    if (body.promptOverride && !VALID_PROMPT_IDS.includes(body.promptOverride.id)) {
      return NextResponse.json(
        { error: 'Identificador de prompt no válido.' },
        { status: 400 }
      );
    }

    const updated = updateStoredServerConfig({
      activeProvider: body.activeProvider,
      activeCustomProviderId: body.activeCustomProviderId,
      modelsByProvider: body.modelsByProvider,
      secrets: body.secrets,
      clearSecrets: body.clearSecrets,
      upsertCustomProvider: body.upsertCustomProvider,
      deleteCustomProviderId: body.deleteCustomProviderId,
      defaults: body.defaults,
      promptOverride: body.promptOverride,
    });

    return NextResponse.json(updated);
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: `No se pudo guardar la configuración: ${error.message || 'Error desconocido'}` },
      { status: 500 }
    );
  }
}
