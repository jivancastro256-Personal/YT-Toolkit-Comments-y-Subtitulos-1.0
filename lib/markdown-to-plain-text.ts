/**
 * Convierte un documento Markdown en texto plano limpio, preservando títulos,
 * saltos de párrafo, viñetas y tablas de forma legible para pegar directo en Word,
 * Google Docs o correo electrónico sin marcas sintácticas (#, **, `, >).
 */
export function markdownToPlainText(markdown: string): string {
  if (!markdown) return '';

  let text = markdown.replace(/\r\n/g, '\n');

  // Retirar bloques de código cercados conservando su contenido
  text = text.replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, '$1');

  const lines = text.split('\n');
  const outLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    // Ignorar filas separadoras de tablas Markdown (|---|---|)
    if (/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/.test(line)) {
      continue;
    }

    // Convertir reglas horizontales (---, ***, ___) en espacio limpio
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
      outLines.push('');
      continue;
    }

    // Convertir filas de tablas Markdown en columnas separadas por tabulador
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => stripInlineMarkdown(cell.trim()));
      outLines.push(cells.join('\t'));
      continue;
    }

    // Encabezados (#, ##, ###...) -> texto limpio sin almohadillas
    const headingMatch = line.match(/^\s*#{1,6}\s+(.+?)\s*#*$/);
    if (headingMatch) {
      outLines.push(stripInlineMarkdown(headingMatch[1]));
      continue;
    }

    // Citas (> texto) -> quitar prefijo >
    line = line.replace(/^\s*(?:>\s?)+/, '');

    // Listas no ordenadas (- item, * item, + item) -> viñeta limpia (• item)
    const bulletMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);
    if (bulletMatch) {
      const indent = bulletMatch[1].length >= 2 ? '  ' : '';
      outLines.push(`${indent}• ${stripInlineMarkdown(bulletMatch[2])}`);
      continue;
    }

    // Listas ordenadas (1. item)
    const orderedMatch = line.match(/^(\s*)(\d+[.)])\s+(.+)$/);
    if (orderedMatch) {
      const indent = orderedMatch[1].length >= 2 ? '  ' : '';
      outLines.push(`${indent}${orderedMatch[2]} ${stripInlineMarkdown(orderedMatch[3])}`);
      continue;
    }

    outLines.push(stripInlineMarkdown(line));
  }

  return outLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripInlineMarkdown(input: string): string {
  let s = input;

  // Enlaces [texto](url) -> texto
  s = s.replace(/!?\[([^\]]+)\]\(([^)]+)\)/g, '$1');

  // Código inline `texto` -> texto
  s = s.replace(/`([^`]+)`/g, '$1');

  // Negrita + cursiva (***texto*** o ___texto___)
  s = s.replace(/\*\*\*([\s\S]+?)\*\*\*/g, '$1');
  s = s.replace(/___([\s\S]+?)___/g, '$1');

  // Negrita (**texto** o __texto__)
  s = s.replace(/\*\*([\s\S]+?)\*\*/g, '$1');
  s = s.replace(/__([\s\S]+?)__/g, '$1');

  // Cursiva (*texto* o _texto_) sin romper guiones bajos dentro de palabras/snake_case
  s = s.replace(/(^|[^\w\\])\*([^*\n]+)\*(?!\w)/g, '$1$2');
  s = s.replace(/(^|[^\w\\])_([^_\n]+)_(?!\w)/g, '$1$2');

  // Tachado ~~texto~~ y subrayado seguro <u>texto</u>
  s = s.replace(/~~([\s\S]+?)~~/g, '$1');
  s = s.replace(/<\/?u\b[^>]*>/gi, '');

  // Desescapar caracteres Markdown comunes (\*, \#, \-, \", \_)
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!">])/g, '$1');

  return s.replace(/[ \t]+$/g, '');
}
