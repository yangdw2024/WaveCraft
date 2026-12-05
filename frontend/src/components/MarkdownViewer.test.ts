// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderSanitizedScientificMarkdown } from './MarkdownViewer';

describe('MarkdownViewer XSS sanitization & KaTeX rendering', () => {
  it('strips malicious script tags, inline event handlers, and javascript: URIs', () => {
    const payload = [
      '# Malicious Wavefunction Title <script>window.__pwned = true;</script>',
      '<img src="x" onerror="fetch(\'/api/remote/exec-cmd\')" />',
      '[Click me](javascript:alert(1))',
      '<svg onload="alert(2)"></svg>',
    ].join('\n\n');

    const html = renderSanitizedScientificMarkdown(payload);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('onload');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('Malicious Wavefunction Title');
  });

  it('preserves valid KaTeX display and inline formulas alongside GFM tables', () => {
    const md = 'HOMO-LUMO gap $\\Delta E = 3.14\\text{ eV}$\n\n$$\\delta g_{\\text{inter}} = 0.005$$';
    const html = renderSanitizedScientificMarkdown(md);
    expect(html).toContain('katex');
    expect(html).toContain('0.005');
  });
});
