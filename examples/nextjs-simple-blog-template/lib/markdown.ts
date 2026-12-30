import {
  Marked,
  type RendererObject,
  type Token,
  type TokenizerAndRendererExtension,
} from "marked";

/**
 * Notion content is not trusted HTML: anyone who can edit the source page
 * controls it. This renderer treats raw HTML as text, escapes code, and only
 * keeps link and image URLs with a safe scheme, so the output can be passed to
 * `dangerouslySetInnerHTML` without running scripts or event handlers. The only
 * exceptions are toggles and the few plain tags that NotCMS writes itself.
 */

const SAFE_URL_SCHEMES = new Set(["http", "https", "mailto"]);

/** Tags NotCMS writes for text styles and line breaks, without attributes. */
const NOTCMS_TAG = /^<(?:\/?(?:u|del|em|strong)|br ?\/?)>$/;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Returns an attribute-safe URL, or null when the URL uses a scheme other than
 * http, https, or mailto (for example `javascript:` or `data:`). Relative URLs
 * and fragments are kept.
 */
export function safeUrl(href: string): string | null {
  // Browsers ignore ASCII whitespace and control characters inside a scheme,
  // so `java\tscript:` must be treated as `javascript:`.
  const normalized = href.replace(/[\u0000- \u007f]/g, "");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(normalized)?.[1];
  if (scheme !== undefined && !SAFE_URL_SCHEMES.has(scheme.toLowerCase())) {
    return null;
  }
  try {
    // encodeURI percent-encodes quotes, angle brackets, and spaces, but keeps
    // `&`, `#`, and `;`. Escape for the attribute as well, so a character
    // reference such as `javascript&#58;` stays literal text instead of being
    // decoded by the HTML parser into a scheme that skipped the check above.
    return escapeHtml(encodeURI(href.trim()).replace(/%25/g, "%"));
  } catch {
    return null;
  }
}

const renderer: RendererObject = {
  html({ text }) {
    return NOTCMS_TAG.test(text.trim()) ? text : escapeHtml(text);
  },
  paragraph({ tokens }) {
    const text = this.parser.parseInline(tokens);
    return `<p class="font-light text-zinc-300 leading-[25px]">${text}</p>`;
  },
  link({ href, title, tokens }) {
    const text = this.parser.parseInline(tokens);
    const url = safeUrl(href);
    if (url === null) return text;
    // marked has already escaped `title`.
    const titleAttribute = title ? ` title="${title}"` : "";
    return `<a href="${url}"${titleAttribute} class="text-white underline">${text}</a>`;
  },
  strong({ tokens }) {
    const text = this.parser.parseInline(tokens);
    return `<strong class="font-semibold text-white">${text}</strong>`;
  },
  heading({ tokens, depth }) {
    const text = this.parser.parseInline(tokens);
    const anchor = text.toLowerCase().replace(/[^\w]+/g, "-");
    return `<h${depth} class="font-medium text-[#f8f7f7] leading-8 mb-[1.5rem]">
              <a name="${anchor}" class="anchor" href="#${anchor}">
                <span class="header-link"></span>
              </a>
              ${text}
            </h${depth}>`;
  },
  image({ href, title, text }) {
    const url = safeUrl(href);
    // marked has already escaped `text` (alt) and `title`.
    if (url === null) return text;
    const titleAttribute = title ? ` title="${title}"` : "";
    return `<img src="${url}" alt="${text}"${titleAttribute} class="relative max-w-[min(601px,100%)] h-auto bg-black rounded-[10px] border-[0.5px] border-solid border-[#ffffff1f] shadow-[0px_2px_2px_-1px_#000000,0px_4px_4px_-2px_#000000]">`;
  },
  code({ text, escaped }) {
    const code = escaped ? text : escapeHtml(text);
    return `<pre class="bg-[#1e1e1e] rounded-[10px] p-[1rem] overflow-x-auto"><code class="text-[#f8f7f7]">${code}</code></pre>`;
  },
  codespan({ text }) {
    // marked escapes inline code text while tokenizing.
    return `<code class="text-[#f8f7f7] bg-[#1e1e1e] rounded-[10px] p-[0.25rem]">${text}</code>`;
  },
};

/** Renders a Notion toggle, which NotCMS writes as `<details>`. */
const toggle: TokenizerAndRendererExtension = {
  name: "toggle",
  level: "block",
  start: (source) => source.match(/^ {0,3}<details>$/m)?.index,
  tokenizer(source) {
    // Inside a list item, a toggle keeps up to three spaces of indentation.
    const open = /^( {0,3})<details>\n *<summary>([\s\S]*?)<\/summary>\n/.exec(
      source
    );
    if (!open) return undefined;
    const [{ length: bodyStart }, indent, summary] = open;
    // Toggles can be nested, so find the closing tag at the same level.
    const tags = /^ *<(\/?)details>$/gm;
    tags.lastIndex = bodyStart;
    let level = 1;
    for (let tag = tags.exec(source); tag; tag = tags.exec(source)) {
      level += tag[1] ? -1 : 1;
      if (level > 0) continue;
      const body = source
        .slice(bodyStart, tag.index)
        .replace(new RegExp(`^${indent}`, "gm"), "");
      // marked only creates paragraphs at the top level, not in a list item.
      const { top } = this.lexer.state;
      this.lexer.state.top = true;
      const tokens = this.lexer.blockTokens(body);
      this.lexer.state.top = top;
      return {
        type: "toggle",
        raw: source.slice(0, tags.lastIndex),
        summary: this.lexer.inlineTokens(summary),
        tokens,
      };
    }
    return undefined;
  },
  renderer({ summary, tokens = [] }) {
    const title = this.parser.parseInline(summary as Token[]);
    const body = this.parser.parse(tokens);
    return `<details><summary class="cursor-pointer text-white">${title}</summary>${body}</details>`;
  },
  childTokens: ["summary", "tokens"],
};

const markdown = new Marked({
  renderer,
  pedantic: false,
  gfm: true,
  breaks: true,
  async: false,
});
markdown.use({ extensions: [toggle] });

export function renderMarkdown(content: string): string {
  return markdown.parse(content, { async: false });
}
