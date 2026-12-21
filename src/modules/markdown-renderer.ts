import { marked } from 'marked';

// Configure marked with sensible GitHub-flavored markdown defaults
marked.setOptions({
  gfm: true,
  breaks: true,
});

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Custom renderer for code blocks with copy buttons and language pills
const renderer = new marked.Renderer();

renderer.code = function ({ text, lang }: { text: string; lang?: string }) {
  const language = (lang || 'text').toLowerCase();
  const escapedText = escapeHtml(text);
  const encodedCode = encodeURIComponent(text);

  return `
    <div class="chat-code-block">
      <div class="chat-code-header">
        <span class="chat-code-lang">${escapeHtml(language)}</span>
        <button type="button" class="chat-code-copy-btn" data-code="${encodedCode}" title="Copy code">
          📋 Copy
        </button>
      </div>
      <pre><code class="language-${escapeHtml(language)}">${escapedText}</code></pre>
    </div>
  `;
};

renderer.link = function ({ href, title, text }: { href: string; title?: string | null; text: string }) {
  const safeHref = href.startsWith('javascript:') ? '#' : href;
  const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
  return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer"${titleAttr} class="chat-md-link">${text}</a>`;
};

marked.use({ renderer });

/**
 * Render Markdown content into clean, sanitized HTML.
 */
export function renderMarkdown(content: string): string {
  if (!content) return '';
  try {
    const html = marked.parse(content) as string;
    return html;
  } catch (e) {
    console.warn('Markdown parsing error:', e);
    return `<p>${escapeHtml(content)}</p>`;
  }
}

/**
 * Strips markdown symbols for short 1-line previews/snippets.
 */
export function stripMarkdown(content: string): string {
  if (!content) return '';
  return content
    .replace(/```[\s\S]*?```/g, '[Code]')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
    .replace(/[#*_~>]/g, '')
    .replace(/\n+/g, ' ')
    .trim();
}

/**
 * Attaches clipboard copy event handlers with visual feedback to all code blocks in container.
 */
export function attachMarkdownCopyHandlers(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>('.chat-code-copy-btn').forEach((btn) => {
    if (btn.dataset.bound === 'true') return;
    btn.dataset.bound = 'true';

    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const rawCode = btn.getAttribute('data-code');
      if (!rawCode) return;
      const code = decodeURIComponent(rawCode);
      try {
        await navigator.clipboard.writeText(code);
        const originalText = btn.textContent;
        btn.textContent = '✓ Copied!';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = originalText;
          btn.classList.remove('copied');
        }, 2000);
      } catch (err) {
        console.warn('Clipboard write failed:', err);
      }
    });
  });
}
