import React, { useMemo } from 'react';
import { marked } from 'marked';
import katex from 'katex';
import DOMPurify from 'dompurify';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderSanitizedScientificMarkdown(content: string): string {
  if (!content) return '';

  // Step 1: Extract KaTeX Display Math ($$ ... $$) and Inline Math ($ ... $)
  const mathTokens: { [key: string]: string } = {};
  let tokenIndex = 0;

  let processed = content.replace(/\$\$([\s\S]+?)\$\$/g, (_, math) => {
    const token = `KATEXBLOCKTOKEN${tokenIndex++}X`;
    try {
      mathTokens[token] = katex.renderToString(math.trim(), {
        displayMode: true,
        throwOnError: false,
      });
    } catch {
      mathTokens[token] = `<div class="katex-error my-2 p-2 rounded bg-rose-950/50 text-rose-300 font-mono text-xs">${escapeHtml(
        String(math)
      )}</div>`;
    }
    return token;
  });

  processed = processed.replace(/(?<!\\)\$([^\$\n]+?)(?<!\\)\$/g, (_, math) => {
    const token = `KATEXINLINETOKEN${tokenIndex++}X`;
    try {
      mathTokens[token] = katex.renderToString(math.trim(), {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      mathTokens[token] = `<span class="katex-error text-rose-300 font-mono text-xs">${escapeHtml(
        String(math)
      )}</span>`;
    }
    return token;
  });

  // Step 2: Parse Markdown into HTML via marked
  marked.setOptions({
    gfm: true,
    breaks: true,
  });

  let html = marked.parse(processed) as string;

  // Step 3: Replace tokens back with KaTeX rendered HTML
  for (const [token, katexHtml] of Object.entries(mathTokens)) {
    html = html.split(token).join(katexHtml);
  }

  // Step 4: Sanitize HTML with DOMPurify (preserving safe KaTeX HTML/MathML/SVG, stripping scripts & event handlers)
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, mathMl: true, svg: true },
  });
}

interface MarkdownViewerProps {
  content: string;
  className?: string;
}

export const MarkdownViewer: React.FC<MarkdownViewerProps> = ({
  content,
  className = '',
}) => {
  const renderedHtml = useMemo(() => renderSanitizedScientificMarkdown(content), [content]);

  return (
    <div
      className={`markdown-scientific-content text-slate-200 text-xs leading-relaxed ${className}`}
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
};
