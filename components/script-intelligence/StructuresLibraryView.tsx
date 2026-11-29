'use client';

import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  Eye,
  Copy,
  Archive,
  ArchiveRestore,
  Download,
  Trash2,
  CheckCircle2,
  Clock,
  FileText,
  PenTool,
} from 'lucide-react';
import { ScriptStructureRecord, ScriptStructureStatus } from '@/lib/types';
import { formatDateSafe } from '@/lib/youtube';

interface StructuresLibraryViewProps {
  structures: ScriptStructureRecord[];
  onOpenStructure: (record: ScriptStructureRecord) => void;
  onUseInPhase3?: (record: ScriptStructureRecord) => void;
  onDuplicateStructure: (record: ScriptStructureRecord) => Promise<void>;
  onToggleArchiveStructure: (record: ScriptStructureRecord) => Promise<void>;
  onDeleteStructure: (id: string) => Promise<void>;
  onCreateNew: () => void;
}

export function StructuresLibraryView({
  structures,
  onOpenStructure,
  onUseInPhase3,
  onDuplicateStructure,
  onToggleArchiveStructure,
  onDeleteStructure,
  onCreateNew,
}: StructuresLibraryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ScriptStructureStatus>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const counts = useMemo(() => {
    return {
      all: structures.filter((s) => s.status !== 'archived').length,
      approved: structures.filter((s) => s.status === 'approved').length,
      draft: structures.filter((s) => s.status === 'draft').length,
      archived: structures.filter((s) => s.status === 'archived').length,
    };
  }, [structures]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return structures.filter((s) => {
      if (statusFilter === 'all' && s.status === 'archived') return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.sourceTitleOrUrl.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [structures, searchQuery, statusFilter]);

  const handleExportMd = (record: ScriptStructureRecord) => {
    const slug = record.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/(^-|-$)/g, '') || 'estructura';
    const content = [
      `<!-- Script Intelligence · ${record.versionLabel} · Estado: ${record.status} -->`,
      `<!-- Origen: ${record.sourceTitleOrUrl || 'No especificado'} -->`,
      `<!-- Etiquetas: ${record.tags.join(', ') || 'Ninguna'} -->\n`,
      record.structureSheetMarkdown,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-${record.versionLabel}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar superior */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nombre, origen o etiqueta..."
              className="pl-8 pr-3.5 py-2 w-64 sm:w-72 rounded-full border border-[#CCCCCC] dark:border-[#303030] bg-white dark:bg-[#121212] text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
            />
          </div>

          <div className="flex items-center rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0F0F0F] p-0.5 text-xs">
            {(
              [
                { id: 'all', label: `Activas (${counts.all})` },
                { id: 'approved', label: `Aprobadas (${counts.approved})` },
                { id: 'draft', label: `Borradores (${counts.draft})` },
                { id: 'archived', label: `Archivadas (${counts.archived})` },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                      : 'text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2 text-xs font-bold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Analizar nuevo guion (Fase 1)</span>
        </button>
      </div>

      {/* Tabla limpia de biblioteca */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 bg-neutral-50/50 dark:bg-[#181818] p-10 text-center space-y-3">
          <FileText className="h-8 w-8 mx-auto text-[#606060] dark:text-[#AAAAAA]" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
              {structures.length === 0
                ? 'Todavía no hay estructuras guardadas en la biblioteca'
                : 'Ninguna estructura coincide con los filtros actuales'}
            </h3>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md mx-auto">
              Analiza un guion de referencia en la Fase 1 y guárdalo o valídalo para reutilizar su Ficha de Estructura en la Fase 3.
            </p>
          </div>
          {structures.length === 0 && (
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2 text-xs font-bold text-white cursor-pointer transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Crear primera estructura</span>
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#212121] text-[#606060] dark:text-[#AAAAAA]">
                <th className="py-3 px-4 font-semibold">Nombre</th>
                <th className="py-3 px-3 font-semibold">Origen</th>
                <th className="py-3 px-3 font-semibold">Estado</th>
                <th className="py-3 px-3 font-semibold">Versión</th>
                <th className="py-3 px-3 font-semibold">Fecha</th>
                <th className="py-3 px-3 font-semibold">Etiquetas</th>
                <th className="py-3 px-4 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-white/10">
              {filtered.map((item) => {
                const isConfirmingDelete = confirmDeleteId === item.id;
                return (
                  <tr
                    key={item.id}
                    className="hover:bg-neutral-50/70 dark:hover:bg-[#212121] transition-colors"
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenStructure(item)}
                        className="font-bold text-[#0F0F0F] dark:text-white hover:text-[#065FD4] dark:hover:text-[#3EA6FF] text-left cursor-pointer"
                      >
                        {item.name}
                      </button>
                    </td>
                    <td className="py-3 px-3 max-w-[220px]">
                      <span
                        className="block truncate text-[#606060] dark:text-[#AAAAAA]"
                        title={item.sourceTitleOrUrl}
                      >
                        {item.sourceTitleOrUrl || 'Entrada manual'}
                      </span>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {item.status === 'approved' && (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Aprobada</span>
                        </span>
                      )}
                      {item.status === 'draft' && (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                          <Clock className="h-3.5 w-3.5" />
                          <span>Borrador</span>
                        </span>
                      )}
                      {item.status === 'archived' && (
                        <span className="inline-flex items-center gap-1 font-medium text-[#606060] dark:text-[#717171]">
                          <Archive className="h-3.5 w-3.5" />
                          <span>Archivada</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-[#0F0F0F] dark:text-[#F1F1F1] whitespace-nowrap">
                      {item.versionLabel}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA] whitespace-nowrap">
                      {formatDateSafe(item.updatedAt)}
                    </td>
                    <td className="py-3 px-3 max-w-[180px]">
                      <span className="text-[#606060] dark:text-[#AAAAAA] truncate block">
                        {item.tags.length > 0 ? item.tags.join(' · ') : '—'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        {onUseInPhase3 && item.status !== 'archived' && (
                          <button
                            type="button"
                            onClick={() => onUseInPhase3(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0F0F0F] hover:bg-[#272727] text-white dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] dark:text-[#0F0F0F] text-[11px] font-bold cursor-pointer transition-colors"
                            title="Usar esta estructura para crear un guion nuevo en Fase 3"
                          >
                            <PenTool className="h-3 w-3" />
                            <span>Crear guion</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenStructure(item)}
                          className="p-1.5 rounded-lg text-[#606060] hover:text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#AAAAAA] dark:hover:text-white dark:hover:bg-[#272727] cursor-pointer"
                          title="Ver y editar"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateStructure(item)}
                          className="p-1.5 rounded-lg text-[#606060] hover:text-[#0F0F0F] hover:bg-neutral-100 dark:text-[#AAAAAA] dark:hover:text-white dark:hover:bg-[#272727] cursor-pointer"
                          title="Duplicar estructura"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleArchiveStructure(item)}
                          className="p-1.5 rounded-lg text-[#606060] hover:text-[#0F0F0F] hover:bg-neutral-100 dark:text-[#AAAAAA] dark:hover:text-white dark:hover:bg-[#272727] cursor-pointer"
                          title={item.status === 'archived' ? 'Restaurar' : 'Archivar'}
                        >
                          {item.status === 'archived' ? (
                            <ArchiveRestore className="h-3.5 w-3.5" />
                          ) : (
                            <Archive className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportMd(item)}
                          className="p-1.5 rounded-lg text-[#606060] hover:text-[#0F0F0F] hover:bg-neutral-100 dark:text-[#AAAAAA] dark:hover:text-white dark:hover:bg-[#272727] cursor-pointer"
                          title="Exportar .md"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1 ml-1">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                void onDeleteStructure(item.id);
                              }}
                              className="px-2 py-0.5 rounded bg-rose-600 dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white text-[11px] font-bold cursor-pointer"
                            >
                              Borrar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 rounded border border-neutral-200 dark:border-white/10 text-[11px] text-[#606060] dark:text-[#F1F1F1] cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="p-1.5 rounded-lg text-[#606060] hover:text-rose-600 hover:bg-rose-50 dark:text-[#AAAAAA] dark:hover:text-[#FF8983] dark:hover:bg-[#2A1517] cursor-pointer"
                            title="Eliminar"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
