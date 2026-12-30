import type { RichTextItemRequest } from "@notionhq/client/build/src/api-endpoints";
import { type AnyNode, type Element, isTag, isText } from "domhandler";
import { parseDocument } from "htmlparser2";
import { toCodeLanguage } from "./code-language.js";
import type { WordPressAttachment } from "./wxr.js";

/** Notion rejects longer strings and arrays in a single request. */
export const MAX_TEXT_LENGTH = 2000;
export const MAX_ARRAY_LENGTH = 100;

export type RichText = Extract<RichTextItemRequest, { text: unknown }>;

type TextBlockType =
  | "paragraph"
  | "heading_1"
  | "heading_2"
  | "heading_3"
  | "bulleted_list_item"
  | "numbered_list_item"
  | "quote"
  | "toggle";

/** Page content before media is uploaded and requests are split. */
export type ContentBlock =
  | {
      kind: "text";
      type: TextBlockType;
      richText: RichText[];
      children: ContentBlock[];
    }
  | { kind: "code"; text: string; language: string }
  | { kind: "divider" }
  | { kind: "embed"; url: string }
  | {
      kind: "media";
      type: "image" | "video" | "file";
      url: string;
      caption: RichText[];
    }
  | { kind: "table"; rows: RichText[][][]; hasColumnHeader: boolean };

export type ConversionWarning =
  | { code: "shortcode"; detail: string }
  | { code: "dynamic_block"; detail: string }
  | { code: "dropped_element"; detail: string }
  | { code: "uploads_link"; detail: string };

export type ConversionContext = {
  /** Base for relative URLs, usually the permalink of the post. */
  baseUrl: string;
  postId?: number;
  attachments?: Map<number, WordPressAttachment>;
  reusableBlocks?: Map<number, string>;
  /** HTML of the footnotes, which WordPress stores outside the content. */
  footnotes?: string[];
};

type Marks = {
  bold?: boolean;
  italic?: boolean;
  strikethrough?: boolean;
  underline?: boolean;
  code?: boolean;
  link?: string;
};
type Run = { text: string; marks: Marks };

const MARK_TAGS: Record<string, Marks> = {
  b: { bold: true },
  strong: { bold: true },
  i: { italic: true },
  em: { italic: true },
  cite: { italic: true },
  s: { strikethrough: true },
  del: { strikethrough: true },
  strike: { strikethrough: true },
  u: { underline: true },
  ins: { underline: true },
  code: { code: true },
  kbd: { code: true },
  tt: { code: true },
  samp: { code: true },
};

const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "center",
  "dd",
  "div",
  "dl",
  "figcaption",
  "footer",
  "header",
  "li",
  "main",
  "nav",
  "p",
  "section",
]);

const DROPPED_TAGS = new Set([
  "button",
  "canvas",
  "form",
  "input",
  "object",
  "script",
  "select",
  "style",
  "svg",
  "template",
  "textarea",
]);

function plainText(node: AnyNode): string {
  if (isText(node)) return node.data;
  if (isTag(node) && node.name === "br") return "\n";
  return "children" in node ? node.children.map(plainText).join("") : "";
}

function hasClass(element: Element, name: string): boolean {
  return (element.attribs.class ?? "").split(/\s+/).includes(name);
}

function elementsIn(node: AnyNode, name: string): Element[] {
  if (!("children" in node)) return [];
  return node.children.flatMap((child) => [
    ...(isTag(child) && child.name === name ? [child] : []),
    ...elementsIn(child, name),
  ]);
}

function sameMarks(a: Marks, b: Marks): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.strikethrough === b.strikethrough &&
    a.underline === b.underline &&
    a.code === b.code &&
    a.link === b.link
  );
}

/** Split text into pieces Notion accepts without cutting a surrogate pair. */
export function splitText(text: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + MAX_TEXT_LENGTH, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    pieces.push(text.slice(start, end));
    start = end;
  }
  return pieces;
}

export function toRichText(text: string): RichText[] {
  return splitText(text).map((content) => ({ text: { content } }));
}

function runsToRichText(runs: Run[]): RichText[] {
  // Collapse whitespace across element boundaries like a browser does.
  const merged: Run[] = [];
  let previous = "\n";
  for (const run of runs) {
    let text = "";
    for (const char of run.text) {
      if (char === " " && (previous === " " || previous === "\n")) continue;
      if (char === "\n" && previous === " ") {
        if (text !== "") text = text.slice(0, -1);
        else {
          const last = merged.at(-1);
          if (last) last.text = last.text.replace(/ $/, "");
        }
      }
      text += char;
      previous = char;
    }
    const last = merged.at(-1);
    if (last && sameMarks(last.marks, run.marks)) last.text += text;
    else if (text !== "") merged.push({ text, marks: run.marks });
  }
  while (merged.length > 0) {
    merged[0].text = merged[0].text.replace(/^[ \n]+/, "");
    if (merged[0].text !== "") break;
    merged.shift();
  }
  for (let last = merged.at(-1); last; last = merged.at(-1)) {
    last.text = last.text.replace(/[ \n]+$/, "");
    if (last.text !== "") break;
    merged.pop();
  }
  // Editors leave &nbsp; paragraphs behind as spacing.
  if (merged.every((run) => run.text.trim() === "")) return [];

  return merged.flatMap(({ text, marks: { link, ...annotations } }) =>
    splitText(text).map((content) => ({
      text: { content, ...(link ? { link: { url: link } } : {}) },
      ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
    }))
  );
}

function textBlocks(
  richText: RichText[],
  type: TextBlockType = "paragraph"
): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  for (let i = 0; i < richText.length; i += MAX_ARRAY_LENGTH) {
    blocks.push({
      kind: "text",
      type,
      richText: richText.slice(i, i + MAX_ARRAY_LENGTH),
      children: [],
    });
  }
  return blocks;
}

/** Use the first paragraph as the block's own text and nest the rest. */
function containerBlock(
  type: TextBlockType,
  content: ContentBlock[]
): ContentBlock {
  const [first, ...rest] = content;
  return first?.kind === "text" && first.type === "paragraph"
    ? { kind: "text", type, richText: first.richText, children: rest }
    : { kind: "text", type, richText: [], children: content };
}

/** `photo-300x200.jpg` and `photo-scaled.jpg` are variants of `photo.jpg`. */
function imageStem(url: string): string {
  const name = url.split(/[?#]/)[0].split("/").at(-1) ?? "";
  return name.replace(/\.\w+$/, "").replace(/-(?:\d+x\d+|scaled)$/, "");
}

function shortcodeAttribute(source: string, name: string): string | undefined {
  const match = source.match(
    new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'\\]]+))`)
  );
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

function escapeAttribute(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/** Convert the HTML that WordPress stores for a post to Notion content. */
export function convertHtml(
  html: string,
  context: ConversionContext
): { blocks: ContentBlock[]; warnings: ConversionWarning[] } {
  const warnings: ConversionWarning[] = [];
  const warn = (code: ConversionWarning["code"], detail: string) => {
    if (!warnings.some((w) => w.code === code && w.detail === detail)) {
      warnings.push({ code, detail });
    }
  };

  const resolveUrl = (url: string | undefined): string | undefined => {
    if (!url) return undefined;
    try {
      const resolved = new URL(url.trim(), context.baseUrl);
      return ["http:", "https:"].includes(resolved.protocol) &&
        resolved.href.length <= MAX_TEXT_LENGTH
        ? resolved.href
        : undefined;
    } catch {
      return undefined;
    }
  };

  const linkUrl = (href: string | undefined): string | undefined => {
    if (!href || href.startsWith("#")) return undefined;
    if (/^mailto:\S+@\S+$/i.test(href)) return href;
    const url = resolveUrl(href);
    if (url?.includes("/wp-content/uploads/")) warn("uploads_link", url);
    return url;
  };

  /** Inline synced patterns, which a post stores only as a reference. */
  const expandReusableBlocks = (source: string, seen: number[]): string =>
    source.replace(
      /<!--\s+wp:block\s+(\{.*?\})\s+\/-->/g,
      (comment: string, json: string) => {
        const id = Number(json.match(/"ref"\s*:\s*(\d+)/)?.[1]);
        const content = context.reusableBlocks?.get(id);
        return content === undefined || seen.includes(id)
          ? comment
          : expandReusableBlocks(content, [...seen, id]);
      }
    );

  const galleryImages = (attributes: string): string => {
    const ids = shortcodeAttribute(attributes, "ids") ?? "";
    const attachments = [...(context.attachments?.values() ?? [])];
    const images = ids
      ? ids
          .split(",")
          .flatMap((id) => context.attachments?.get(Number(id)) ?? [])
      : attachments.filter(
          (attachment) =>
            context.postId !== undefined &&
            attachment.parentId === context.postId &&
            /\.(?:avif|gif|jpe?g|png|webp)$/i.test(attachment.url)
        );
    return images
      .map(
        ({ url, alt }) =>
          `<img src="${escapeAttribute(url)}" alt="${escapeAttribute(alt)}">`
      )
      .join("");
  };

  const expandShortcodes = (source: string): string =>
    source
      .replace(
        /(?<!\[)\[(?:wp_)?caption([^\]]*)\]([\s\S]*?)\[\/(?:wp_)?caption\]/g,
        (_, attributes: string, body: string) => {
          const image = body.match(
            /(?:<a\b[^>]*>\s*)?<img\b[^>]*>(?:\s*<\/a>)?/i
          )?.[0];
          if (!image) return body;
          const caption =
            shortcodeAttribute(attributes, "caption") ??
            body.replace(image, "");
          return `<figure>${image}<figcaption>${caption}</figcaption></figure>`;
        }
      )
      .replace(
        /(?<!\[)\[gallery([^\]]*)\]/g,
        (shortcode: string, attributes: string) =>
          galleryImages(attributes) || shortcode
      )
      .replace(
        /(?<!\[)\[embed[^\]]*\]\s*(\S+?)\s*\[\/embed\]/g,
        '<iframe src="$1"></iframe>'
      )
      .replace(
        /(?<!\[)\[(audio|video)(\s[^\]]*)\](?:\s*\[\/\1\])?/g,
        expandPlayer
      );

  const expandPlayer = (
    shortcode: string,
    tag: string,
    attributes: string
  ): string => {
    const url =
      attributes.match(/https?:\/\/[^\s"'\]]+/)?.[0] ??
      ["src", "mp3", "m4a", "ogg", "wav", "flac", "mp4", "m4v", "webm", "ogv"]
        .map((name) => shortcodeAttribute(attributes, name))
        .find(Boolean);
    return url ? `<${tag} src="${escapeAttribute(url)}"></${tag}>` : shortcode;
  };

  let source = expandReusableBlocks(html, []);
  // Without block comments WordPress turns blank lines into paragraphs and
  // single newlines into line breaks when it renders the post.
  const isClassic = !/<!--\s+wp:/.test(source);
  source = expandShortcodes(source);
  if (context.footnotes && context.footnotes.length > 0) {
    const items = context.footnotes.map((note) => `<li>${note}</li>`).join("");
    source = source.replace(
      /<!--\s+wp:footnotes\s+(?:\{.*?\}\s+)?\/-->/g,
      () => `<ol>${items}</ol>`
    );
  }
  for (const [, name] of source.matchAll(
    /<!--\s+wp:([a-z][\w/-]*)\s+(?:\{.*?\}\s+)?\/-->/g
  )) {
    warn("dynamic_block", name);
  }

  const imageBlock = (element: Element): ContentBlock | undefined => {
    const { alt, class: className = "", src } = element.attribs;
    const lazy = element.attribs["data-src"];
    let url = resolveUrl(src && !src.startsWith("data:") ? src : lazy);
    if (!url) return undefined;
    // Prefer the original over the resized copy that the post displays. The
    // name check guards against IDs that went stale in an earlier migration.
    const id = Number(className.match(/\bwp-image-(\d+)\b/)?.[1]);
    const original = resolveUrl(context.attachments?.get(id)?.url);
    if (original && imageStem(original) === imageStem(url)) url = original;
    return {
      kind: "media",
      type: "image",
      url,
      // Notion has no alt text, and NotCMS serves the caption as alt.
      caption: toRichText((alt ?? "").trim()),
    };
  };

  const mediaBlock = (element: Element): ContentBlock | undefined => {
    const url = resolveUrl(
      element.attribs.src ?? elementsIn(element, "source")[0]?.attribs.src
    );
    if (!url) return undefined;
    // NotCMS cannot sync Notion audio blocks, so audio becomes a file.
    const type = element.name === "video" ? "video" : "file";
    return { kind: "media", type, url, caption: [] };
  };

  const codeBlock = (element: Element): ContentBlock | undefined => {
    const text = element.children
      .map(plainText)
      .join("")
      .replace(/\r\n?/g, "\n")
      .replace(/^\n|\s+$/g, "");
    if (text === "") return undefined;
    const classes = [element, ...elementsIn(element, "code")]
      .map((item) => `${item.attribs.class ?? ""} ${item.attribs.lang ?? ""}`)
      .join(" ");
    return { kind: "code", text, language: toCodeLanguage(classes) };
  };

  const tableBlock = (element: Element): ContentBlock | undefined => {
    const rowElements = elementsIn(element, "tr");
    const cellsOf = (row: Element) =>
      row.children.filter(
        (child): child is Element =>
          isTag(child) && (child.name === "td" || child.name === "th")
      );
    const rows = rowElements
      .map((row) =>
        cellsOf(row).map((cell) => {
          // A Markdown table cell cannot contain line breaks.
          const runs = inlineRuns(cell.children, {}).map((run) => ({
            ...run,
            text: run.text.replace(/\n/g, " "),
          }));
          return runsToRichText(runs).slice(0, MAX_ARRAY_LENGTH);
        })
      )
      .filter((row) => row.length > 0);
    const width = Math.max(0, ...rows.map((row) => row.length));
    if (width === 0) return undefined;
    if (width > MAX_ARRAY_LENGTH) {
      warn("dropped_element", "table");
      return undefined;
    }
    if (elementsIn(element, "img").length > 0) {
      warn("dropped_element", "img in table");
    }
    const firstRow = rowElements.find((row) => cellsOf(row).length > 0);
    return {
      kind: "table",
      rows: rows.map((row) => [
        ...row,
        ...Array.from({ length: width - row.length }, () => []),
      ]),
      hasColumnHeader:
        firstRow !== undefined &&
        cellsOf(firstRow).every((cell) => cell.name === "th"),
    };
  };

  const textRun = (data: string, marks: Marks): Run => {
    if (!marks.code) {
      for (const [, name, attributes, closing] of data.matchAll(
        /(?<!\[)\[([a-z][\w-]*)((?:\s[^\]]*)?)\]|\[\/([a-z][\w-]*)\]/gi
      )) {
        if (closing || attributes.includes("=") || /[_-]/.test(name)) {
          warn("shortcode", closing ?? name);
        }
      }
    }
    return {
      text: isClassic
        ? data.replace(/\r/g, "").replace(/[ \t]+/g, " ")
        : data.replace(/[ \t\r\n]+/g, " "),
      marks,
    };
  };

  /** Text only, for places that cannot hold blocks. */
  function inlineRuns(nodes: AnyNode[], marks: Marks): Run[] {
    return nodes.flatMap((node) => {
      if (isText(node)) return [textRun(node.data, marks)];
      if (!isTag(node) || DROPPED_TAGS.has(node.name)) return [];
      if (node.name === "br") return [{ text: "\n", marks }];
      const inner = inlineRuns(node.children, marksFor(node, marks));
      return BLOCK_TAGS.has(node.name)
        ? [{ text: "\n", marks }, ...inner, { text: "\n", marks }]
        : inner;
    });
  }

  function marksFor(element: Element, marks: Marks): Marks {
    if (element.name === "a") {
      const link = linkUrl(element.attribs.href);
      return link ? { ...marks, link } : marks;
    }
    const added = MARK_TAGS[element.name];
    return added ? { ...marks, ...added } : marks;
  }

  function listItems(list: Element): ContentBlock[] {
    const type =
      list.name === "ol" ? "numbered_list_item" : "bulleted_list_item";
    const items: ContentBlock[] = [];
    for (const child of list.children) {
      if (!isTag(child)) continue;
      const last = items.at(-1);
      if (child.name === "li") {
        items.push(containerBlock(type, flow(child.children)));
      } else if (last?.kind === "text") {
        // Some editors put a nested list next to its item, not inside it.
        last.children.push(...flow([child]));
      } else {
        items.push(...flow([child]));
      }
    }
    return items.filter(
      (item) =>
        item.kind !== "text" ||
        item.richText.length > 0 ||
        item.children.length > 0
    );
  }

  function figureBlocks(figure: Element): ContentBlock[] {
    const captions = figure.children.filter(
      (child): child is Element => isTag(child) && child.name === "figcaption"
    );
    const body = figure.children.filter(
      (child) => !captions.includes(child as Element)
    );
    const caption = runsToRichText(
      inlineRuns(
        captions.flatMap((element) => element.children),
        {}
      )
    ).slice(0, MAX_ARRAY_LENGTH);
    const embedUrl = hasClass(figure, "wp-block-embed")
      ? resolveUrl(body.map(plainText).join("").trim() || undefined)
      : undefined;
    const blocks: ContentBlock[] = embedUrl
      ? [{ kind: "embed", url: embedUrl }]
      : flow(body);
    if (caption.length === 0) return blocks;
    const [only] = blocks;
    if (blocks.length === 1 && only.kind === "media") {
      return [{ ...only, caption }];
    }
    return [...blocks, ...textBlocks(caption)];
  }

  function flow(nodes: AnyNode[]): ContentBlock[] {
    const blocks: ContentBlock[] = [];
    let runs: Run[] = [];

    const flush = () => {
      const richText = runsToRichText(runs);
      runs = [];
      const text = richText.map((item) => item.text.content).join("");
      // WordPress embeds a URL that stands alone on a line in classic posts.
      if (
        isClassic &&
        /^https?:\/\/\S+$/.test(text) &&
        !richText.some((item) => item.text.link)
      ) {
        const url = resolveUrl(text);
        if (url) {
          blocks.push({ kind: "embed", url });
          return;
        }
      }
      blocks.push(...textBlocks(richText));
    };
    const push = (...added: (ContentBlock | undefined)[]) => {
      flush();
      blocks.push(...added.filter((block) => block !== undefined));
    };

    const visit = (node: AnyNode, marks: Marks): void => {
      if (isText(node)) {
        const run = textRun(node.data, marks);
        // The source newline after <br> is not a second line break.
        if (runs.at(-1)?.text === "\n") run.text = run.text.replace(/^\n/, "");
        run.text.split(/\n(?: *\n)+/).forEach((text, index) => {
          if (index > 0) flush();
          runs.push({ text, marks });
        });
        return;
      }
      if (!isTag(node)) return;
      const visitChildren = () => {
        const inner = marksFor(node, marks);
        for (const child of node.children) visit(child, inner);
      };

      if (/^h[1-6]$/.test(node.name)) {
        // NotCMS serves Notion's fourth heading level as plain text.
        const level = Math.min(Number(node.name[1]), 3) as 1 | 2 | 3;
        push(
          ...flow(node.children).map((block) =>
            block.kind === "text" && block.type === "paragraph"
              ? { ...block, type: `heading_${level}` as const }
              : block
          )
        );
      } else if (node.name === "br") {
        runs.push({ text: "\n", marks });
      } else if (node.name === "img") {
        push(imageBlock(node));
      } else if (node.name === "ul" || node.name === "ol") {
        push(...listItems(node));
      } else if (node.name === "blockquote") {
        const tweet = hasClass(node, "twitter-tweet")
          ? resolveUrl(elementsIn(node, "a").at(-1)?.attribs.href)
          : undefined;
        const content = flow(node.children);
        if (tweet) push({ kind: "embed", url: tweet });
        else if (content.length > 0) push(containerBlock("quote", content));
      } else if (node.name === "pre" && hasClass(node, "wp-block-verse")) {
        push(
          ...textBlocks(runsToRichText([{ text: plainText(node), marks: {} }]))
        );
      } else if (node.name === "pre") {
        push(codeBlock(node));
      } else if (node.name === "table") {
        push(tableBlock(node));
      } else if (node.name === "hr") {
        push({ kind: "divider" });
      } else if (node.name === "figure") {
        push(...figureBlocks(node));
      } else if (node.name === "video" || node.name === "audio") {
        push(mediaBlock(node));
      } else if (node.name === "iframe" || node.name === "embed") {
        const url = resolveUrl(node.attribs.src ?? node.attribs["data-src"]);
        push(url ? { kind: "embed", url } : undefined);
      } else if (node.name === "details") {
        const summary = node.children.find(
          (child): child is Element => isTag(child) && child.name === "summary"
        );
        push({
          kind: "text",
          type: "toggle",
          richText: runsToRichText(
            inlineRuns(summary?.children ?? [], {})
          ).slice(0, MAX_ARRAY_LENGTH),
          children: flow(node.children.filter((child) => child !== summary)),
        });
      } else if (node.name === "dt") {
        flush();
        for (const child of node.children) {
          visit(child, { ...marks, bold: true });
        }
        flush();
      } else if (node.name === "noscript") {
        // Repeats lazily loaded media that the visible markup already has.
      } else if (DROPPED_TAGS.has(node.name)) {
        warn("dropped_element", node.name);
      } else if (BLOCK_TAGS.has(node.name)) {
        flush();
        visitChildren();
        flush();
      } else {
        visitChildren();
      }
    };

    for (const node of nodes) visit(node, {});
    flush();
    return blocks;
  }

  return { blocks: flow(parseDocument(source).children), warnings };
}
