import { ScriptIntelligencePublicConfig, ScriptPromptConfigItem } from './types';

function findPrompt(
  config: ScriptIntelligencePublicConfig | null,
  id: string
): ScriptPromptConfigItem | undefined {
  return config?.prompts.find((p) => p.id === id);
}

/**
 * Genera el paquete completo en Markdown (.md) listo para migrar el sub-módulo
 * "YouTube Script" (Formatter 2 + Refiner 2.1 + Persuader 2.2 -> PDF) a Google Apps Script.
 */
export function buildYouTubeScriptGasMarkdownKit(
  config: ScriptIntelligencePublicConfig | null
): string {
  const p00 = findPrompt(config, '00-prompt-maestro');
  const p02 = findPrompt(config, '02-script-formatter');
  const p21 = findPrompt(config, '02-1-script-refiner');
  const p22 = findPrompt(config, '02-2-script-persuader');
  const defaults = config?.defaults;

  const exportedAt = new Date().toISOString();

  return `# PAQUETE DE EXPORTACIÓN — MÓDULO "YOUTUBE SCRIPT" (GUION A PDF)
Exportado desde Script Intelligence el ${exportedAt}

Este archivo contiene **todo** lo necesario para llevar el flujo completo de **Formatear (Prompt 2) → Refinar (Prompt 2.1) → Persuadir (Prompt 2.2) → PDF** a otro proyecto en **Google Apps Script (GAS)**.

---

## 1. PARÁMETROS EXACTOS DEL MÓDULO

### Fase 2 — Script Formatter (Prompt 2)
- \`interventionLevel\` (Nivel de intervención): \`1\` (Conservador), \`2\` (Estándar — predeterminado: \`${defaults?.interventionLevel ?? 2}\`), \`3\` (Reestructuración clara)
- \`timestamps\`: \`"keep"\` (Conservar) | \`"remove"\` (Retirar) — predeterminado: \`"${defaults?.timestamps ?? 'keep'}"\`
- \`refineAfter\`: \`true\` | \`false\` (Encadenar Prompt 2.1 automáticamente) — predeterminado: \`${defaults?.refineAfter ?? true}\`

### Fase 2.1 — Script Refiner (Prompt 2.1)
- \`intensity\`: \`"suave"\` | \`"intermedia"\` — predeterminado: \`"${defaults?.intensity ?? 'suave'}"\`
- \`preserveParagraphs\`: \`"auto"\` | \`"yes"\` | \`"no"\` — predeterminado: \`"${defaults?.preserveParagraphs ?? 'auto'}"\`
- \`targetLanguage\`: texto libre — predeterminado: \`"${defaults?.targetLanguage ?? 'Español latinoamericano'}"\`

### Fase 2.2 — Script Persuader (Prompt 2.2)
- \`underlineEnabled\`: \`true\` (\`Subrayado: sí\`) | \`false\` (\`Subrayado: no\`) — apagado por defecto
- \`includeMaestroSystem\`: \`true\` | \`false\` (Enviar Prompt Maestro Central como sistema) — apagado por defecto
- Umbrales de auditoría de palabras: mínimo \`${defaults?.persuaderMinWordPct ?? 95}%\`, máximo \`${defaults?.persuaderMaxWordPct ?? 125}%\`

---

## 2. DELIMITADORES Y REGLAS DE ENSAMBLADO

1. **Prompt 2 (Formatter):**
   - \`systemPrompt\`: **Prompt 00 (Maestro Central)**
   - \`userPrompt\`: texto completo de **Prompt 2** + bloque \`## PARÁMETROS SOLICITADOS\` + \`## TRANSCRIPCIÓN EN BRUTO DE ENTRADA\` + instrucción de cerrar documento con la línea exacta \`=== FIN DEL DOCUMENTO ===\` antes de la Nota de edición.
2. **Prompt 2.1 (Refiner):**
   - \`systemPrompt\`: **Prompt 00 (Maestro Central)**
   - Entrada: **ÚNICAMENTE** el documento anterior a \`=== FIN DEL DOCUMENTO ===\` (sin pasar la Nota de edición del Prompt 2).
   - \`userPrompt\`: texto completo de **Prompt 2.1** + \`Intensidad\`, \`Conservar párrafos\` e \`Idioma de destino\` + documento + cierre \`=== FIN DEL DOCUMENTO ===\`.
3. **Prompt 2.2 (Persuader):**
   - \`systemPrompt\`: **Prompt 2.2** (opcionalmente precedido por Prompt 00 si \`includeMaestroSystem === true\`).
   - \`userPrompt\`:
     \`\`\`
     Subrayado: no   (o "Subrayado: sí")

     <TEXTO>
     [aquí va el documento refinado (2.1) tal como esté editado]
     </TEXTO>
     \`\`\`
   - Separar la salida en la línea exacta \`=== OBSERVACIONES ===\` (lo de arriba es el guion persuasivo listo para PDF; lo de abajo son las observaciones breves).

---

## 3. PROMPTS COMPLETOS LISTOS PARA COPIAR

### 3.1. Prompt 00 — ${p00?.name || 'Prompt Maestro Central'} (v${p00?.version || '2.0'})
\`\`\`markdown
${p00?.text || 'No cargado'}
\`\`\`

---

### 3.2. Prompt 2 — ${p02?.name || 'Script Formatter'} (v${p02?.version || '2.0'})
\`\`\`markdown
${p02?.text || 'No cargado'}
\`\`\`

---

### 3.3. Prompt 2.1 — ${p21?.name || 'Script Refiner'} (v${p21?.version || '2.0'})
\`\`\`markdown
${p21?.text || 'No cargado'}
\`\`\`

---

### 3.4. Prompt 2.2 — ${p22?.name || 'Script Persuader'} (v${p22?.version || '1.1'})
\`\`\`markdown
${p22?.text || 'No cargado'}
\`\`\`

---

## 4. PLANTILLA BASE DE GOOGLE APPS SCRIPT (Code.gs — YouTube Script a PDF)

> Guarda los 4 prompts anteriores en archivos HTML/texto dentro de tu proyecto de Apps Script (o en una hoja de Google Sheets / \`PropertiesService\`), configura \`OPENAI_API_KEY\` o \`GEMINI_API_KEY\` en Propiedades del Script, y usa esta estructura:

\`\`\`javascript
/**
 * Módulo "YouTube Script": Formatear (2) -> Refinar (2.1) -> Persuadir (2.2) -> PDF
 */

function splitByMarker(rawText, marker) {
  var normalized = (rawText || '').replace(/\\r\\n/g, '\\n').trim();
  var idx = normalized.indexOf(marker);
  if (idx === -1) {
    return { body: normalized, note: '', found: false };
  }
  return {
    body: normalized.slice(0, idx).trim(),
    note: normalized.slice(idx + marker.length).trim(),
    found: true,
  };
}

function callGemini(systemPrompt, userPrompt, model) {
  var apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) throw new Error('Configura GEMINI_API_KEY en Propiedades del Script.');
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model || 'gemini-2.5-flash') +
    ':generateContent?key=' + encodeURIComponent(apiKey);

  var payload = {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    generationConfig: { maxOutputTokens: 32768 }
  };

  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  var json = JSON.parse(res.getContentText());
  if (res.getResponseCode() >= 400) {
    throw new Error((json.error && json.error.message) || res.getContentText());
  }
  return json.candidates[0].content.parts[0].text;
}

function callOpenAI(systemPrompt, userPrompt, model) {
  var apiKey = PropertiesService.getScriptProperties().getProperty('OPENAI_API_KEY');
  if (!apiKey) throw new Error('Configura OPENAI_API_KEY en Propiedades del Script.');

  var res = UrlFetchApp.fetch('https://api.openai.com/v1/chat/completions', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + apiKey },
    payload: JSON.stringify({
      model: model || 'gpt-4.1',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    }),
    muteHttpExceptions: true
  });

  var json = JSON.parse(res.getContentText());
  if (res.getResponseCode() >= 400) {
    throw new Error((json.error && json.error.message) || res.getContentText());
  }
  return json.choices[0].message.content;
}

function runYouTubeScriptPipeline(transcriptText, options) {
  var opts = options || {};
  var interventionLevel = opts.interventionLevel || 2; // 1, 2 o 3
  var timestamps = opts.timestamps || 'keep'; // 'keep' | 'remove'
  var refineAfter = opts.refineAfter !== false;
  var intensity = opts.intensity || 'suave'; // 'suave' | 'intermedia'
  var preserveParagraphs = opts.preserveParagraphs || 'auto'; // 'auto' | 'yes' | 'no'
  var targetLanguage = opts.targetLanguage || 'Español latinoamericano';
  var runPersuader = Boolean(opts.runPersuader);
  var underlineEnabled = Boolean(opts.underlineEnabled);
  var includeMaestroInPersuader = Boolean(opts.includeMaestroSystem);

  var prompts = getYouTubeScriptPrompts(); // Lee tus 4 prompts desde Drive, Sheet o archivos del proyecto
  var callAi = opts.provider === 'openai' ? callOpenAI : callGemini;

  // 1) Prompt 2 — Formatter
  var formatterUser = [
    prompts.formatter,
    '\\n---\\n## PARÁMETROS SOLICITADOS PARA ESTA EJECUCIÓN',
    '- **Nivel de intervención:** Nivel ' + interventionLevel,
    '- **Timestamps:** ' + (timestamps === 'keep' ? 'Conservar' : 'Retirar'),
    opts.sourceTitle ? '- **Título o referencia de origen:** ' + opts.sourceTitle : '',
    '\\n---\\n## TRANSCRIPCIÓN EN BRUTO DE ENTRADA:\\n',
    transcriptText,
    '\\n---\\nEjecuta exclusivamente la **Fase 2 (Prompt 2 — Script Formatter)**. Entrega el documento formateado en el idioma original, seguido en una línea aparte de \`=== FIN DEL DOCUMENTO ===\` y después la Nota de edición breve.'
  ].filter(Boolean).join('\\n');

  var rawFormatter = callAi(prompts.maestro, formatterUser, opts.model);
  var formatted = splitByMarker(rawFormatter, '=== FIN DEL DOCUMENTO ===');

  var refined = { body: '', note: '' };
  if (refineAfter) {
    var preserveLabel = preserveParagraphs === 'yes'
      ? 'Sí (mantener la misma cantidad de párrafos y, en lo posible, de oraciones)'
      : preserveParagraphs === 'no'
        ? 'No (puedes dividir o unir párrafos y oraciones si mejora la lectura)'
        : 'Automático (Sí si el texto ya está en el idioma de destino; correspondencia aproximada de párrafos si se traduce)';

    var refinerUser = [
      prompts.refiner,
      '\\n---\\n## PARÁMETROS SOLICITADOS PARA ESTA EJECUCIÓN',
      '- **Intensidad:** ' + intensity,
      '- **Conservar cantidad de párrafos y oraciones:** ' + preserveLabel,
      '- **Idioma de destino:** ' + targetLanguage,
      '\\n---\\n## DOCUMENTO DE ENTRADA PROCEDENTE DEL PROMPT 2 (solo documento, sin nota de edición):\\n',
      formatted.body,
      '\\n---\\nEjecuta exclusivamente la **Fase 2.1 (Prompt 2.1 — Script Refiner)** entregando el Documento editorial final seguido de \`=== FIN DEL DOCUMENTO ===\` y luego la Nota de control editorial.'
    ].join('\\n');

    var rawRefiner = callAi(prompts.maestro, refinerUser, opts.model);
    refined = splitByMarker(rawRefiner, '=== FIN DEL DOCUMENTO ===');
  }

  var persuader = { body: '', note: '' };
  if (runPersuader) {
    var sourceForPersuader = refined.body || formatted.body;
    var systemPersuader = includeMaestroInPersuader
      ? prompts.maestro + '\\n\\n---\\n\\n' + prompts.persuader
      : prompts.persuader;
    var userPersuader = (underlineEnabled ? 'Subrayado: sí' : 'Subrayado: no') +
      '\\n\\n<TEXTO>\\n' + sourceForPersuader + '\\n</TEXTO>';

    var rawPersuader = callAi(systemPersuader, userPersuader, opts.model);
    persuader = splitByMarker(rawPersuader, '=== OBSERVACIONES ===');
  }

  return {
    formatted: formatted,
    refined: refined,
    persuader: persuader,
    finalDocument: persuader.body || refined.body || formatted.body
  };
}

/**
 * Convierte el guion Markdown final a PDF en Google Drive (limpio y con estilos editoriales)
 */
function exportScriptMarkdownToPdf(title, markdownText) {
  var htmlBody = markdownToBasicHtml(markdownText);
  var fullHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,sans-serif;line-height:1.65;color:#1a1a1a;padding:36px;max-width:740px;margin:auto;}' +
    'h1{font-size:22px;border-bottom:2px solid #CC0000;padding-bottom:8px;}' +
    'h2{font-size:17px;margin-top:22px;color:#111;}' +
    'h3{font-size:14px;margin-top:16px;color:#333;}' +
    'p{margin:0 0 10px 0;} ul,ol{margin:6px 0 12px 20px;}' +
    '</style></head><body>' + htmlBody + '</body></html>';

  var pdfBlob = Utilities.newBlob(fullHtml, MimeType.HTML, (title || 'YouTube-Script') + '.html')
    .getAs(MimeType.PDF)
    .setName((title || 'YouTube-Script') + '.pdf');

  var file = DriveApp.createFile(pdfBlob);
  return { fileId: file.getId(), url: file.getUrl() };
}
\`\`\`
`;
}

/**
 * Genera el JSON estructurado con los 4 prompts y parámetros exactos para importar directamente en Apps Script.
 */
export function buildYouTubeScriptGasJsonBundle(
  config: ScriptIntelligencePublicConfig | null
): string {
  const p00 = findPrompt(config, '00-prompt-maestro');
  const p02 = findPrompt(config, '02-script-formatter');
  const p21 = findPrompt(config, '02-1-script-refiner');
  const p22 = findPrompt(config, '02-2-script-persuader');

  const payload = {
    moduleName: 'YouTube Script',
    targetPlatform: 'Google Apps Script (Guion a PDF)',
    exportedAt: new Date().toISOString(),
    pipeline: ['02-script-formatter', '02-1-script-refiner', '02-2-script-persuader'],
    defaults: {
      interventionLevel: config?.defaults?.interventionLevel ?? 2,
      timestamps: config?.defaults?.timestamps ?? 'keep',
      refineAfter: config?.defaults?.refineAfter ?? true,
      intensity: config?.defaults?.intensity ?? 'suave',
      preserveParagraphs: config?.defaults?.preserveParagraphs ?? 'auto',
      targetLanguage: config?.defaults?.targetLanguage ?? 'Español latinoamericano',
      underlineEnabled: false,
      includeMaestroSystem: false,
      persuaderMinWordPct: config?.defaults?.persuaderMinWordPct ?? 95,
      persuaderMaxWordPct: config?.defaults?.persuaderMaxWordPct ?? 125,
    },
    delimiters: {
      phase2Start: '=== INICIO DEL DOCUMENTO ===',
      phase2End: '=== FIN DEL DOCUMENTO ===',
      persuaderObservations: '=== OBSERVACIONES ===',
      persuaderInputWrapper: '<TEXTO>...</TEXTO>',
    },
    prompts: {
      '00-prompt-maestro': {
        code: p00?.code || 'Prompt 00',
        name: p00?.name || 'Prompt Maestro Central',
        version: p00?.version || '2.0',
        fileName: p00?.fileName || '00-prompt-maestro.md',
        text: p00?.text || '',
      },
      '02-script-formatter': {
        code: p02?.code || 'Prompt 2',
        name: p02?.name || 'Script Formatter',
        version: p02?.version || '2.0',
        fileName: p02?.fileName || '02-script-formatter.md',
        text: p02?.text || '',
      },
      '02-1-script-refiner': {
        code: p21?.code || 'Prompt 2.1',
        name: p21?.name || 'Script Refiner',
        version: p21?.version || '2.0',
        fileName: p21?.fileName || '02-1-script-refiner.md',
        text: p21?.text || '',
      },
      '02-2-script-persuader': {
        code: p22?.code || 'Prompt 2.2',
        name: p22?.name || 'Script Persuader',
        version: p22?.version || '1.1',
        fileName: p22?.fileName || '02-2-script-persuader.md',
        text: p22?.text || '',
      },
    },
  };

  return JSON.stringify(payload, null, 2);
}

export function triggerTextFileDownload(fileName: string, content: string, mimeType: string): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
