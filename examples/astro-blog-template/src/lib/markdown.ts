import { Marked, type RendererObject, type Token, type Tokens } from "marked";

/**
 * Turns the Markdown that NotCMS returns for a Notion page into HTML.
 *
 * Anyone who can edit the Notion page controls this text, so raw HTML is shown
 * as text and only links and images with a safe scheme are kept. The exceptions
 * are the few plain tags that NotCMS writes itself, such as underline.
 */

export type Heading = { id: string; text: string; depth: number };

export type ImageAttributes = {
  src: string;
  srcset?: string;
  sizes?: string;
  width?: number;
  height?: number;
};

export type RenderOptions = {
  /** Rewrites links and image URLs, for example to add a base path. */
  resolveUrl?: (url: string) => string;
  /** Attributes for the images in the content, by their URL. */
  images?: ReadonlyMap<string, ImageAttributes>;
};

const SAFE_URL_SCHEMES = new Set(["http", "https", "mailto", "tel"]);
const NOTCMS_TAG = /^<(?:\/?(?:u|del|em|strong)|br ?\/?)>$/;
/** NotCMS names a link after its block type when Notion has no title for it. */
const UNTITLED_LINKS = new Set(["bookmark", "embed", "link_preview", "video"]);
const EMOJI =
  /^\p{Extended_Pictographic}(?:\uFE0F|\u200D|\p{Emoji_Modifier}|\p{Extended_Pictographic})*/u;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Returns an attribute-safe URL, or null when its scheme is not allowed. */
export function safeUrl(href: string): string | null {
  // Browsers ignore whitespace and control characters inside a scheme, so
  // `java\tscript:` must be treated as `javascript:`.
  const normalized = href.replace(/[\u0000- \u007f]/g, "");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(normalized)?.[1];
  if (scheme !== undefined && !SAFE_URL_SCHEMES.has(scheme.toLowerCase())) {
    return null;
  }
  try {
    return escapeHtml(encodeURI(href.trim()).replace(/%25/g, "%"));
  } catch {
    return null;
  }
}

/** Parses a Notion toggle, which NotCMS writes as <details>. */
const toggle = {
  name: "toggle",
  level: "block" as const,
  start: (source: string) => source.match(/^ {0,3}<details>$/m)?.index,
  tokenizer(
    this: {
      lexer: {
        blockTokens(source: string): Token[];
        inlineTokens(source: string): Token[];
        state: { top: boolean };
      };
    },
    source: string
  ) {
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
  childTokens: ["summary", "tokens"],
};

export function renderMarkdown(
  content: string,
  { resolveUrl = (url) => url, images }: RenderOptions = {}
): { html: string; headings: Heading[] } {
  const headings: Heading[] = [];
  const usedIds = new Set<string>();
  let headingOffset = 0;

  function toUrl(href: string): string | null {
    const url = safeUrl(href);
    return url === null ? null : resolveUrl(url);
  }

  const renderer: RendererObject = {
    html({ text }) {
      return NOTCMS_TAG.test(text.trim()) ? text : escapeHtml(text);
    },
    heading({ tokens, depth }) {
      const level = Math.min(depth + headingOffset, 6);
      const text = plainText(tokens);
      const id = uniqueId(text, usedIds);
      headings.push({ id, text, depth: level });
      return `<h${level} id="${escapeHtml(id)}">${this.parser.parseInline(tokens)}</h${level}>\n`;
    },
    link({ href, title, tokens }) {
      const url = toUrl(href);
      const label = plainText(tokens);
      const text = UNTITLED_LINKS.has(label)
        ? escapeHtml(href.replace(/^https?:\/\/(?:www\.)?|\/$/g, ""))
        : this.parser.parseInline(tokens);
      if (url === null) return text;
      const titleAttribute = title ? ` title="${escapeHtml(title)}"` : "";
      return `<a href="${url}"${titleAttribute}>${text}</a>`;
    },
    image({ href, title, text }) {
      const url = toUrl(href);
      // NotCMS falls back to the file name when an image has no caption.
      const alt = isFileName(text) ? "" : text;
      if (url === null) return escapeHtml(alt);
      const { src, ...attributes } = images?.get(href) ?? { src: undefined };
      const extra = Object.entries({ ...attributes, title })
        .filter(([, value]) => value)
        .map(([name, value]) => ` ${name}="${escapeHtml(String(value))}"`)
        .join("");
      return `<img src="${src ? escapeHtml(src) : url}" alt="${escapeHtml(alt)}"${extra} loading="lazy" decoding="async">`;
    },
    paragraph({ tokens }) {
      const [only] = tokens;
      if (tokens.length === 1 && only.type === "image") {
        const caption = isFileName((only as Tokens.Image).text)
          ? ""
          : `<figcaption>${escapeHtml((only as Tokens.Image).text)}</figcaption>`;
        return `<figure>${this.parser.parseInline(tokens)}${caption}</figure>\n`;
      }
      return `<p>${this.parser.parseInline(tokens)}</p>\n`;
    },
    blockquote({ tokens }) {
      // A Notion callout is a quote that starts with its icon.
      const icon = EMOJI.exec(plainText(tokens))?.[0];
      if (!icon)
        return `<blockquote>${this.parser.parse(tokens)}</blockquote>\n`;
      const body = this.parser
        .parse(tokens)
        .replace(icon, "")
        .replace(/^(<p>)\s+/, "$1");
      return `<aside class="callout"><span class="callout-icon" aria-hidden="true">${icon}</span><div>${body}</div></aside>\n`;
    },
    code({ text, lang }) {
      const language = /^[\w+-]+/.exec(lang ?? "")?.[0];
      const attribute = language ? ` class="language-${language}"` : "";
      return `<pre tabindex="0"><code${attribute}>${escapeHtml(text)}</code></pre>\n`;
    },
    table(token) {
      const row = (cells: Tokens.TableCell[], tag: "th" | "td") =>
        `<tr>${cells.map((cell) => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join("")}</tr>`;
      return `<div class="table"><table><thead>${row(token.header, "th")}</thead><tbody>${token.rows.map((cells) => row(cells, "td")).join("")}</tbody></table></div>\n`;
    },
  };

  const markdown = new Marked({ gfm: true, breaks: true, renderer });
  markdown.use({
    extensions: [
      {
        ...toggle,
        renderer(token) {
          const { summary, tokens } = token as unknown as {
            summary: Token[];
            tokens: Token[];
          };
          return `<details><summary>${this.parser.parseInline(summary)}</summary>${this.parser.parse(tokens)}</details>\n`;
        },
      },
    ],
  });

  const tokens = markdown.lexer(content);
  // The page title is the only h1. Writers start their sections with any of
  // Notion's heading levels, so shift the highest one they use to h2.
  const depths: number[] = [];
  markdown.walkTokens(tokens, (token) => {
    if (token.type === "heading") depths.push(token.depth);
  });
  if (depths.length > 0) headingOffset = 2 - Math.min(...depths);

  return { html: markdown.parser(tokens), headings };
}

/** The text of a page without Markdown, for search and reading time. */
export function markdownToText(content: string): string {
  return plainText(parser.lexer(content)).replace(/\s+/g, " ").trim();
}

/** The URLs of the images in a page. */
export function findImages(content: string): string[] {
  const urls = new Set<string>();
  parser.walkTokens(parser.lexer(content), (token) => {
    if (token.type === "image") urls.add(token.href);
  });
  return [...urls];
}

const parser = new Marked({ gfm: true, breaks: true });
parser.use({ extensions: [toggle] });

function plainText(tokens: Token[]): string {
  return tokens
    .map((token): string => {
      switch (token.type) {
        case "space":
        case "br":
        case "hr":
          return " ";
        case "html":
        case "image":
          return "";
        case "list":
          return token.items
            .map((item: Tokens.ListItem) => `${plainText(item.tokens)} `)
            .join("");
        case "table":
          return [token.header, ...token.rows]
            .flat()
            .map((cell: Tokens.TableCell) => `${plainText(cell.tokens)} `)
            .join("");
        case "toggle":
          return `${plainText(token.summary)} ${plainText(token.tokens ?? [])} `;
        default: {
          const text =
            "tokens" in token && token.tokens
              ? plainText(token.tokens)
              : "text" in token
                ? String(token.text)
                : "";
          return BLOCKS.has(token.type) ? `${text} ` : text;
        }
      }
    })
    .join("")
    .trimEnd();
}

const BLOCKS = new Set(["paragraph", "heading", "blockquote", "code"]);

function isFileName(text: string): boolean {
  return text === "" || text === "image" || /^\S+\.\w{3,4}$/.test(text);
}

function uniqueId(text: string, used: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .replace(/[^\p{Letter}\p{Mark}\p{Number}]+/gu, "-")
      .replace(/^-|-$/g, "") || "section";
  let id = base;
  for (let count = 2; used.has(id); count++) id = `${base}-${count}`;
  used.add(id);
  return id;
}
