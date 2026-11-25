'use client';

import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownRendererProps {
  content: string;
  className?: string;
}

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
  data?: Record<string, unknown>;
}

const OPEN_U_REGEX = /^<u\s*>$/i;
const CLOSE_U_REGEX = /^<\/u\s*>$/i;
const SINGLE_LINE_U_REGEX = /^<u\s*>([\s\S]*?)<\/u\s*>$/i;

function transformUnderlineChildren(nodes: MdastNode[], isRootLevel: boolean): MdastNode[] {
  const result: MdastNode[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];

    // Caso 1: bloque/nodo único `<u>texto</u>`
    if (node.type === 'html' && typeof node.value === 'string') {
      const singleMatch = node.value.trim().match(SINGLE_LINE_U_REGEX);
      if (singleMatch) {
        const cleanInner = singleMatch[1].replace(/<[^>]+>/g, '');
        const underlineNode: MdastNode = {
          type: 'underlineSpan',
          data: { hName: 'u' },
          children: [{ type: 'text', value: cleanInner }],
        };
        result.push(
          isRootLevel
            ? { type: 'paragraph', children: [underlineNode] }
            : underlineNode
        );
        continue;
      }

      // Caso 2: apertura `<u>` seguida más adelante por cierre `</u>` en los mismos hermanos
      if (OPEN_U_REGEX.test(node.value.trim())) {
        let closeIdx = -1;
        for (let j = i + 1; j < nodes.length; j++) {
          const candidate = nodes[j];
          if (
            candidate.type === 'html' &&
            typeof candidate.value === 'string' &&
            CLOSE_U_REGEX.test(candidate.value.trim())
          ) {
            closeIdx = j;
            break;
          }
        }
        if (closeIdx !== -1) {
          const inner = transformUnderlineChildren(nodes.slice(i + 1, closeIdx), false);
          result.push({
            type: 'underlineSpan',
            data: { hName: 'u' },
            children: inner,
          });
          i = closeIdx;
          continue;
        }
      }
    }

    if (Array.isArray(node.children)) {
      result.push({
        ...node,
        children: transformUnderlineChildren(node.children, false),
      });
    } else {
      result.push(node);
    }
  }

  return result;
}

function remarkSafeUnderline() {
  return (tree: MdastNode) => {
    if (Array.isArray(tree.children)) {
      tree.children = transformUnderlineChildren(tree.children, true);
    }
  };
}

export function MarkdownRenderer({ content, className = '' }: MarkdownRendererProps) {
  return (
    <div className={`text-sm leading-relaxed text-[#121111] dark:text-slate-200 space-y-3 ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkSafeUnderline]}
        components={{
          h1: ({ children }) => (
            <h1 className="text-lg font-bold tracking-tight text-[#121111] dark:text-white font-heading pt-2 pb-1 border-b border-neutral-200 dark:border-slate-800">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-base font-bold tracking-tight text-[#121111] dark:text-white font-heading pt-3 pb-1 border-b border-neutral-200/70 dark:border-slate-800/80">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-sm font-bold text-[#121111] dark:text-slate-100 font-heading pt-2">
              {children}
            </h3>
          ),
          h4: ({ children }) => (
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#5B5B66] dark:text-slate-400 pt-2">
              {children}
            </h4>
          ),
          p: ({ children }) => (
            <p className="text-sm leading-relaxed text-[#121111] dark:text-slate-200">{children}</p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-[#121111] dark:text-slate-200">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1.5 text-sm text-[#121111] dark:text-slate-200">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-semibold text-[#121111] dark:text-white">{children}</strong>
          ),
          u: ({ children }) => (
            <u className="underline decoration-[#2848F0] dark:decoration-rose-400 decoration-2 underline-offset-4">
              {children}
            </u>
          ),
          blockquote: ({ children }) => (
            <blockquote className="pl-3.5 py-1 border-l-2 border-[#2848F0] dark:border-rose-500 text-[#5B5B66] dark:text-slate-300 bg-neutral-50 dark:bg-slate-900/60 rounded-r-lg">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="border-neutral-200 dark:border-slate-800 my-4" />,
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-slate-800 my-3 bg-white dark:bg-slate-950/60">
              <table className="w-full text-left border-collapse text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-neutral-50 dark:bg-slate-900 text-[#5B5B66] dark:text-slate-300 border-b border-neutral-200 dark:border-slate-800">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-3 py-2.5 font-semibold text-xs whitespace-nowrap">{children}</th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2.5 align-top border-t border-neutral-100 dark:border-slate-800/70 text-xs text-[#121111] dark:text-slate-200 leading-relaxed">
              {children}
            </td>
          ),
          code: ({ children, className: codeClassName }) => {
            const isBlock = Boolean(codeClassName);
            if (isBlock) {
              return (
                <code className="block p-3 rounded-xl bg-neutral-100 dark:bg-slate-900 text-xs font-mono overflow-x-auto text-[#121111] dark:text-slate-200 border border-neutral-200 dark:border-slate-800">
                  {children}
                </code>
              );
            }
            return (
              <code className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-slate-800 text-xs font-mono text-[#2848F0] dark:text-rose-400">
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
