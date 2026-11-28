import { jsPDF } from 'jspdf';

function sanitizeForPdf(raw: string): string {
  return (raw || '')
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/\u2014/g, ' - ')
    .replace(/[\u2013\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u25CF\u25AA]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/[\u2713\u2714]/g, '[OK]')
    .replace(/[\u2717\u2718]/g, '[X]')
    .replace(/\u2605/g, '*')
    .replace(/[\uFE00-\uFE0F\u200D]/g, '')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '')
    .replace(/[ \t]+\n/g, '\n');
}

function cleanInlineMarkdownSyntax(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1');
}

interface InlineRun {
  text: string;
  bold: boolean;
}

function parseBoldRuns(rawText: string): InlineRun[] {
  const cleaned = sanitizeForPdf(cleanInlineMarkdownSyntax(rawText));
  const parts = cleaned.split(/(\*\*[^*]+\*\*|__[^_]+__)/g);
  const runs: InlineRun[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (
      (part.startsWith('**') && part.endsWith('**') && part.length > 4) ||
      (part.startsWith('__') && part.endsWith('__') && part.length > 4)
    ) {
      runs.push({ text: part.slice(2, -2).replace(/\*/g, ''), bold: true });
    } else {
      runs.push({ text: part.replace(/\*([^*]+)\*/g, '$1').replace(/_/g, ' '), bold: false });
    }
  }
  return runs;
}

interface StyledWord {
  text: string;
  bold: boolean;
}

function tokenizeRunsToLines(
  doc: jsPDF,
  runs: InlineRun[],
  maxWidth: number,
  fontSize: number
): StyledWord[][] {
  doc.setFontSize(fontSize);
  const words: StyledWord[] = [];

  for (const run of runs) {
    const tokens = run.text.split(/(\s+)/);
    for (const tok of tokens) {
      if (!tok) continue;
      if (/^\s+$/.test(tok)) {
        if (words.length > 0) {
          words.push({ text: ' ', bold: run.bold });
        }
      } else {
        words.push({ text: tok, bold: run.bold });
      }
    }
  }

  const lines: StyledWord[][] = [];
  let currentLine: StyledWord[] = [];
  let currentWidth = 0;

  for (const word of words) {
    if (word.text === ' ' && currentLine.length === 0) continue;
    doc.setFont('helvetica', word.bold ? 'bold' : 'normal');
    const wordWidth = doc.getTextWidth(word.text);

    if (word.text !== ' ' && currentWidth + wordWidth > maxWidth && currentLine.length > 0) {
      // Trim trailing space on previous line
      while (currentLine.length > 0 && currentLine[currentLine.length - 1].text === ' ') {
        currentLine.pop();
      }
      lines.push(currentLine);
      currentLine = [word];
      currentWidth = wordWidth;
    } else if (wordWidth > maxWidth && currentLine.length === 0) {
      // Break an overly long single token (e.g. URL)
      const splitChunks = doc.splitTextToSize(word.text, maxWidth) as string[];
      for (let i = 0; i < splitChunks.length; i++) {
        if (i < splitChunks.length - 1) {
          lines.push([{ text: splitChunks[i], bold: word.bold }]);
        } else {
          currentLine = [{ text: splitChunks[i], bold: word.bold }];
          currentWidth = doc.getTextWidth(splitChunks[i]);
        }
      }
    } else {
      currentLine.push(word);
      currentWidth += wordWidth;
    }
  }

  while (currentLine.length > 0 && currentLine[currentLine.length - 1].text === ' ') {
    currentLine.pop();
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  return lines;
}

export interface DownloadMarkdownPdfOptions {
  title: string;
  subtitle?: string;
  markdown: string;
  filename: string;
}

export function downloadMarkdownAsPdf({
  title,
  subtitle,
  markdown,
  filename,
}: DownloadMarkdownPdfOptions): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 18;
  const topMargin = 18;
  const bottomMargin = 18;
  const contentWidth = pageWidth - marginX * 2;
  let y = topMargin;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - bottomMargin) {
      doc.addPage();
      y = topMargin;
    }
  };

  const renderStyledParagraph = (
    rawText: string,
    opts: {
      fontSize?: number;
      lineHeight?: number;
      indentMm?: number;
      color?: [number, number, number];
      forceBold?: boolean;
      italic?: boolean;
      prefix?: string;
    } = {}
  ) => {
    const fontSize = opts.fontSize ?? 10;
    const lineHeight = opts.lineHeight ?? fontSize * 0.48;
    const indentMm = opts.indentMm ?? 0;
    const color = opts.color ?? [30, 41, 59];
    const availWidth = Math.max(40, contentWidth - indentMm);

    const runs = opts.forceBold
      ? [{ text: sanitizeForPdf(cleanInlineMarkdownSyntax(rawText)).replace(/\*\*/g, ''), bold: true }]
      : parseBoldRuns(rawText);

    const lines = tokenizeRunsToLines(doc, runs, availWidth, fontSize);
    if (lines.length === 0) return;

    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);

    lines.forEach((lineWords, lineIdx) => {
      ensureSpace(lineHeight + 1);
      let cursorX = marginX + indentMm;

      if (lineIdx === 0 && opts.prefix) {
        doc.setFont('helvetica', 'bold');
        doc.text(sanitizeForPdf(opts.prefix), marginX + Math.max(0, indentMm - 5), y);
      }

      for (const word of lineWords) {
        const style = opts.italic
          ? word.bold
            ? 'bolditalic'
            : 'italic'
          : word.bold
            ? 'bold'
            : 'normal';
        doc.setFont('helvetica', style);
        doc.text(word.text, cursorX, y);
        cursorX += doc.getTextWidth(word.text);
      }
      y += lineHeight;
    });
  };

  // Cabecera editorial en página 1
  const cleanTitle = sanitizeForPdf(title || 'Documento');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(18, 17, 17);
  const titleLines = doc.splitTextToSize(cleanTitle, contentWidth) as string[];
  for (const tl of titleLines) {
    ensureSpace(8);
    doc.text(tl, marginX, y);
    y += 7.2;
  }

  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(91, 91, 102);
    const subLines = doc.splitTextToSize(sanitizeForPdf(subtitle), contentWidth) as string[];
    for (const sl of subLines) {
      ensureSpace(5);
      doc.text(sl, marginX, y);
      y += 4.5;
    }
  }

  y += 2;
  doc.setDrawColor(204, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 7;

  // Procesar contenido Markdown línea por línea
  const rawLines = (markdown || '').replace(/\r\n/g, '\n').split('\n');
  let inCodeBlock = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      y += 2;
      continue;
    }

    if (inCodeBlock) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      const codeLines = doc.splitTextToSize(sanitizeForPdf(line), contentWidth - 6) as string[];
      for (const cl of codeLines) {
        ensureSpace(4.5);
        doc.text(cl, marginX + 3, y);
        y += 4.2;
      }
      continue;
    }

    if (!trimmed) {
      y += 2.6;
      continue;
    }

    // Separadores horizontales
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      ensureSpace(6);
      y += 2;
      doc.setDrawColor(220, 224, 232);
      doc.setLineWidth(0.3);
      doc.line(marginX, y, pageWidth - marginX, y);
      y += 4;
      continue;
    }

    // Encabezados Markdown
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].replace(/\s+#*$/, '');
      if (level === 1) {
        ensureSpace(14);
        y += 3;
        renderStyledParagraph(headingText, {
          fontSize: 14,
          lineHeight: 6.4,
          color: [18, 17, 17],
          forceBold: true,
        });
        y += 2;
      } else if (level === 2) {
        ensureSpace(12);
        y += 3;
        renderStyledParagraph(headingText, {
          fontSize: 12,
          lineHeight: 5.6,
          color: [204, 0, 0],
          forceBold: true,
        });
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.25);
        doc.line(marginX, y - 1, pageWidth - marginX, y - 1);
        y += 2.5;
      } else {
        ensureSpace(10);
        y += 2;
        renderStyledParagraph(headingText, {
          fontSize: 10.5,
          lineHeight: 5.0,
          color: [15, 23, 42],
          forceBold: true,
        });
        y += 1.2;
      }
      continue;
    }

    // Citas >
    if (trimmed.startsWith('>')) {
      const quoteText = trimmed.replace(/^>\s*/, '');
      const startY = y;
      renderStyledParagraph(quoteText, {
        fontSize: 9.8,
        lineHeight: 4.8,
        indentMm: 5,
        color: [71, 85, 105],
        italic: true,
      });
      const endY = y;
      if (endY > startY) {
        doc.setDrawColor(204, 0, 0);
        doc.setLineWidth(0.7);
        doc.line(marginX + 1.5, startY - 3.2, marginX + 1.5, endY - 1.5);
      }
      y += 1;
      continue;
    }

    // Tablas Markdown
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      if (/^\|[\s:-]+\|$/.test(trimmed.replace(/\|/g, '|').replace(/[^|:-\s]/g, ''))) {
        // Fila separadora de tabla
        continue;
      }
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length > 0) {
        renderStyledParagraph(cells.join('  |  '), {
          fontSize: 9.2,
          lineHeight: 4.6,
          indentMm: 2,
          color: [30, 41, 59],
        });
        y += 0.8;
      }
      continue;
    }

    // Listas con viñeta (- / *)
    const bulletMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);
    if (bulletMatch) {
      const depth = Math.min(2, Math.floor(bulletMatch[1].length / 2));
      const indent = 6 + depth * 5;
      renderStyledParagraph(bulletMatch[2], {
        fontSize: 10,
        lineHeight: 4.8,
        indentMm: indent,
        color: [30, 41, 59],
        prefix: '-',
      });
      y += 0.8;
      continue;
    }

    // Listas numeradas (1. / 2.)
    const numMatch = line.match(/^(\s*)(\d+[.)])\s+(.+)$/);
    if (numMatch) {
      const depth = Math.min(2, Math.floor(numMatch[1].length / 2));
      const indent = 7 + depth * 5;
      renderStyledParagraph(numMatch[3], {
        fontSize: 10,
        lineHeight: 4.8,
        indentMm: indent,
        color: [30, 41, 59],
        prefix: numMatch[2],
      });
      y += 0.8;
      continue;
    }

    // Párrafo normal
    renderStyledParagraph(trimmed, {
      fontSize: 10,
      lineHeight: 4.9,
      color: [30, 41, 59],
    });
    y += 1.2;
  }

  // Numeración de páginas en pie de página
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    const footerY = pageHeight - 9;
    doc.text(cleanTitle.slice(0, 65), marginX, footerY);
    const pageLabel = `Página ${p} de ${totalPages}`;
    const labelW = doc.getTextWidth(pageLabel);
    doc.text(pageLabel, pageWidth - marginX - labelW, footerY);
  }

  const normalizedName = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  doc.save(normalizedName);
}
