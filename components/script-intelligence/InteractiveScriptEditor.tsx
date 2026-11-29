'use client';

import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  Pencil,
  Eye,
  Undo2,
  ArrowRight,
  X,
  Check,
  Eraser,
  AlertCircle,
  Info,
} from 'lucide-react';
import {
  extractPersonalizationMarks,
  PersonalizationMark,
} from '@/lib/script-phase3-parser';

interface InteractiveScriptEditorProps {
  scriptText: string;
  onChangeScript: (nextText: string) => void;
  onCommitManualEdit?: () => Promise<void>;
}

interface TextSegment {
  kind: 'text';
  text: string;
}

interface MarkSegment {
  kind: 'mark';
  mark: PersonalizationMark;
}

type ParagraphSegment = TextSegment | MarkSegment;

interface ScriptParagraphBlock {
  key: string;
  startOffset: number;
  endOffset: number;
  rawLine: string;
  headingLevel: 0 | 1 | 2 | 3;
  segments: ParagraphSegment[];
  marksInBlock: PersonalizationMark[];
}

function buildParagraphBlocks(
  scriptText: string,
  marks: PersonalizationMark[]
): ScriptParagraphBlock[] {
  if (!scriptText) return [];

  // Encontrar saltos de línea que NO caigan dentro de una marca (CAMBIAR)/(OPCIONAL)
  const splitPoints: number[] = [];
  for (let i = 0; i < scriptText.length; i++) {
    if (scriptText[i] === '\n') {
      const insideMark = marks.some((m) => i > m.startOffset && i < m.endOffset);
      if (!insideMark) {
        splitPoints.push(i);
      }
    }
  }

  const lineRanges: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (const sp of splitPoints) {
    lineRanges.push({ start: cursor, end: sp });
    cursor = sp + 1;
  }
  lineRanges.push({ start: cursor, end: scriptText.length });

  return lineRanges.map((range, idx) => {
    const rawLine = scriptText.slice(range.start, range.end);
    const marksInBlock = marks.filter(
      (m) => m.startOffset >= range.start && m.endOffset <= range.end
    );

    let headingLevel: 0 | 1 | 2 | 3 = 0;
    let contentStart = range.start;
    const hMatch = rawLine.match(/^(#{1,3})\s+/);
    if (hMatch) {
      headingLevel = hMatch[1].length as 1 | 2 | 3;
      contentStart = range.start + hMatch[0].length;
    }

    const segments: ParagraphSegment[] = [];
    let segCursor = contentStart;

    for (const m of marksInBlock) {
      if (m.startOffset > segCursor) {
        segments.push({
          kind: 'text',
          text: scriptText.slice(segCursor, m.startOffset),
        });
      }
      segments.push({ kind: 'mark', mark: m });
      segCursor = m.endOffset;
    }

    if (segCursor < range.end) {
      segments.push({
        kind: 'text',
        text: scriptText.slice(segCursor, range.end),
      });
    }

    return {
      key: `p_${idx}_${range.start}`,
      startOffset: range.start,
      endOffset: range.end,
      rawLine,
      headingLevel,
      segments,
      marksInBlock,
    };
  });
}

function cleanSpacingAroundRemoval(before: string, after: string): string {
  // Evitar dobles espacios o espacios antes de punto/coma al quitar una marca
  const trimmedBefore = before.replace(/[ \t]+$/, '');
  const trimmedAfter = after.replace(/^[ \t]+/, '');

  if (!trimmedAfter) return trimmedBefore;
  if (/^[.,;:!?]/.test(trimmedAfter)) {
    return `${trimmedBefore}${trimmedAfter}`;
  }
  if (!trimmedBefore || /\n$/.test(trimmedBefore)) {
    return `${trimmedBefore}${trimmedAfter}`;
  }
  return `${trimmedBefore} ${trimmedAfter}`;
}

export function InteractiveScriptEditor({
  scriptText,
  onChangeScript,
  onCommitManualEdit,
}: InteractiveScriptEditorProps) {
  const [viewMode, setViewMode] = useState<'interactive' | 'raw'>('interactive');
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const [replacementDraft, setReplacementDraft] = useState('');
  const [undoStack, setUndoStack] = useState<string[]>([]);

  const marks = useMemo(() => extractPersonalizationMarks(scriptText), [scriptText]);
  const cambiarCount = useMemo(
    () => marks.filter((m) => m.type === 'CAMBIAR').length,
    [marks]
  );
  const optionalCount = useMemo(
    () => marks.filter((m) => m.type === 'OPCIONAL').length,
    [marks]
  );

  const blocks = useMemo(
    () => buildParagraphBlocks(scriptText, marks),
    [scriptText, marks]
  );

  const activeMark = useMemo(
    () => marks.find((m) => m.id === activeMarkId) || null,
    [marks, activeMarkId]
  );

  const openMarkEditor = (mark: PersonalizationMark) => {
    setActiveMarkId(mark.id);
    setReplacementDraft('');
  };

  const handleJumpToNextMark = () => {
    if (marks.length === 0) return;
    const currentIdx = marks.findIndex((m) => m.id === activeMarkId);
    const nextMark = currentIdx >= 0 ? marks[(currentIdx + 1) % marks.length] : marks[0];
    openMarkEditor(nextMark);
    const el = document.getElementById(`script-mark-${nextMark.id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleApplyReplacement = (mark: PersonalizationMark) => {
    const replacement = replacementDraft.trim();
    if (!replacement) return;

    setUndoStack((prev) => [...prev.slice(-14), scriptText]);

    const before = scriptText.slice(0, mark.startOffset);
    const after = scriptText.slice(mark.endOffset);
    const needsLeadingSpace =
      before.length > 0 && !/[\s\n(\["'¿¡]$/.test(before) && !/^[.,;:!?)]/.test(replacement);
    const needsTrailingSpace =
      after.length > 0 && !/^[\s\n.,;:!?)\]"']/.test(after);

    const inserted = `${needsLeadingSpace ? ' ' : ''}${replacement}${needsTrailingSpace ? ' ' : ''}`;
    const nextText = `${before}${inserted}${after}`;

    onChangeScript(nextText);
    setActiveMarkId(null);
    setReplacementDraft('');
  };

  const handleRemoveMark = (mark: PersonalizationMark) => {
    setUndoStack((prev) => [...prev.slice(-14), scriptText]);
    const before = scriptText.slice(0, mark.startOffset);
    const after = scriptText.slice(mark.endOffset);
    const nextText = cleanSpacingAroundRemoval(before, after);
    onChangeScript(nextText);
    setActiveMarkId(null);
    setReplacementDraft('');
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setActiveMarkId(null);
    setReplacementDraft('');
    onChangeScript(previous);
  };

  return (
    <div className="space-y-4">
      {/* Barra superior de pendientes y controles */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {marks.length === 0 ? (
            <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              <span>0 marcas pendientes — guion listo para grabar</span>
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-300 font-mono tabular-nums">
                <AlertCircle className="h-4 w-4" />
                <span>{cambiarCount} (CAMBIAR)</span>
              </span>
              <span className="text-neutral-300 dark:text-white/20">·</span>
              <span className="inline-flex items-center gap-1.5 font-bold text-sky-700 dark:text-sky-400 font-mono tabular-nums">
                <Info className="h-4 w-4" />
                <span>{optionalCount} (OPCIONAL)</span>
              </span>
              <span className="text-[#606060] dark:text-[#AAAAAA] hidden sm:inline">
                Haz clic en cualquier marca resaltada para reemplazarla en su lugar
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {marks.length > 0 && viewMode === 'interactive' && (
            <button
              type="button"
              onClick={handleJumpToNextMark}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-xs font-bold text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Siguiente pendiente</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}

          {undoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] px-2.5 py-1 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>Deshacer ({undoStack.length})</span>
            </button>
          )}

          <div className="flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-white/10 p-0.5 bg-white dark:bg-[#181818] text-xs">
            <button
              type="button"
              onClick={() => setViewMode('interactive')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                viewMode === 'interactive'
                  ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                  : 'text-[#606060] dark:text-[#AAAAAA]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Interactivo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveMarkId(null);
                setViewMode('raw');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                viewMode === 'raw'
                  ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                  : 'text-[#606060] dark:text-[#AAAAAA]'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Editar texto</span>
            </button>
          </div>
        </div>
      </div>

      {/* Lista rápida de marcas pendientes si hay varias */}
      {marks.length > 0 && viewMode === 'interactive' && (
        <details className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] px-4 py-2.5">
          <summary className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer select-none">
            Ver índice rápido de {marks.length} puntos a personalizar
          </summary>
          <div className="mt-2.5 divide-y divide-neutral-100 dark:divide-white/10 max-h-56 overflow-y-auto">
            {marks.map((m, idx) => (
              <div
                key={m.id}
                className="py-2 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums text-[11px] text-[#606060] dark:text-[#717171]">
                      #{idx + 1}
                    </span>
                    <span
                      className={`font-bold text-[11px] ${
                        m.type === 'CAMBIAR'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-sky-700 dark:text-sky-400'
                      }`}
                    >
                      {m.type}
                    </span>
                    <span className="font-medium text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                      {m.instruction}
                    </span>
                  </div>
                  {m.contextExcerpt && (
                    <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                      {m.contextExcerpt}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    openMarkEditor(m);
                    const el = document.getElementById(`script-mark-${m.id}`);
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  className="px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-white/10 hover:bg-neutral-100 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] text-[11px] font-semibold text-[#0F0F0F] dark:text-white shrink-0 cursor-pointer"
                >
                  Reemplazar
                </button>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Cuerpo del guion */}
      {viewMode === 'raw' ? (
        <div className="space-y-3">
          <textarea
            value={scriptText}
            onChange={(e) => onChangeScript(e.target.value)}
            rows={22}
            className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-4 text-xs font-mono leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9]"
          />
          {onCommitManualEdit && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void onCommitManualEdit()}
                className="px-4 py-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] text-xs font-bold text-white cursor-pointer transition-colors"
              >
                Guardar edición manual
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 text-sm leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1]">
          {blocks.map((block) => {
            if (!block.rawLine.trim()) {
              return <div key={block.key} className="h-2" />;
            }

            const hasActiveMark =
              activeMark && block.marksInBlock.some((m) => m.id === activeMark.id);

            const headingClasses =
              block.headingLevel === 1
                ? 'text-lg font-bold tracking-tight text-[#0F0F0F] dark:text-white font-heading pt-2 pb-1 border-b border-neutral-200 dark:border-white/10'
                : block.headingLevel === 2
                  ? 'text-base font-bold tracking-tight text-[#0F0F0F] dark:text-white font-heading pt-3 pb-1 border-b border-neutral-200/70 dark:border-white/10'
                  : block.headingLevel === 3
                    ? 'text-sm font-bold text-[#0F0F0F] dark:text-white font-heading pt-2'
                    : 'text-sm leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1]';

            return (
              <div key={block.key} className="space-y-2">
                <p className={headingClasses}>
                  {block.segments.map((seg, sIdx) => {
                    if (seg.kind === 'text') {
                      // Limpiar ** simples solo visualmente si quedan sueltos en texto hablado
                      const display = seg.text.replace(/\*\*([^*]+)\*\*/g, '$1');
                      return <React.Fragment key={sIdx}>{display}</React.Fragment>;
                    }

                    const m = seg.mark;
                    const isSelected = activeMark?.id === m.id;
                    const isCambiar = m.type === 'CAMBIAR';

                    return (
                      <button
                        key={m.id}
                        id={`script-mark-${m.id}`}
                        type="button"
                        onClick={() =>
                          isSelected ? setActiveMarkId(null) : openMarkEditor(m)
                        }
                        title="Haz clic para personalizar o quitar esta marca en su lugar"
                        className={`inline-flex items-center gap-1 mx-0.5 px-2 py-0.5 rounded-md border text-xs font-semibold align-baseline transition-colors cursor-pointer text-left ${
                          isCambiar
                            ? isSelected
                              ? 'bg-amber-200 border-amber-500 text-amber-950 dark:bg-amber-900 dark:border-amber-400 dark:text-amber-50'
                              : 'bg-amber-100/90 border-amber-300 text-amber-900 hover:bg-amber-200/80 dark:bg-amber-950/60 dark:border-amber-700/80 dark:text-amber-200'
                            : isSelected
                              ? 'bg-sky-100 border-sky-500 text-sky-900 dark:bg-sky-900 dark:border-sky-400 dark:text-sky-50'
                              : 'bg-sky-50 border-sky-300 text-sky-700 hover:bg-sky-100 dark:bg-sky-950/50 dark:border-sky-700/80 dark:text-sky-300'
                        }`}
                      >
                        <Pencil className="h-3 w-3 shrink-0" />
                        <span>{m.fullMatch}</span>
                      </button>
                    );
                  })}
                </p>

                {/* Editor in-situ justo debajo del párrafo seleccionado */}
                {hasActiveMark && activeMark && (
                  <div className="rounded-xl border border-neutral-300 dark:border-white/15 bg-neutral-50 dark:bg-[#212121] p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <span
                          className={`text-[11px] font-bold uppercase tracking-wider ${
                            activeMark.type === 'CAMBIAR'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-sky-700 dark:text-sky-400'
                          }`}
                        >
                          Reemplazar {activeMark.type} en este lugar
                        </span>
                        <p className="text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1]">
                          {activeMark.instruction}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveMarkId(null)}
                        className="p-1 rounded-lg text-[#606060] hover:bg-neutral-200 dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F] cursor-pointer"
                        title="Cerrar editor de marca"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <textarea
                      value={replacementDraft}
                      onChange={(e) => setReplacementDraft(e.target.value)}
                      rows={3}
                      autoFocus
                      placeholder={
                        activeMark.type === 'CAMBIAR'
                          ? 'Escribe aquí tu propia historia, cifra, herramienta o CTA para reemplazar esta marca...'
                          : 'Escribe tu ejemplo o aporte propio, o pulsa "Quitar marca" si prefieres omitirlo...'
                      }
                      className="w-full rounded-lg border border-[#CCCCCC] dark:border-[#303030] bg-white dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9]"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleRemoveMark(activeMark)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] cursor-pointer"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        <span>
                          {activeMark.type === 'OPCIONAL'
                            ? 'Omitir y quitar marca'
                            : 'Quitar marca (ya lo ajusté)'}
                        </span>
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveMarkId(null)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyReplacement(activeMark)}
                          disabled={!replacementDraft.trim()}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50 cursor-pointer transition-colors"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Reemplazar aquí</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
