import type { Element } from "domhandler";
import {
  type ContentBlock,
  convertHtml as convertGenericHtml,
  MAX_TEXT_LENGTH,
} from "../notion-import/html.js";
import type { WordPressAttachment } from "./wxr.js";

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

  const resolveImage = (image: Element): string | undefined => {
    const { class: className = "", src } = image.attribs;
    const lazy = image.attribs["data-src"];
    const url = resolveUrl(src && !src.startsWith("data:") ? src : lazy);
    if (!url) return undefined;
    // Prefer the original over the resized copy that the post displays. The
    // name check guards against IDs that went stale in an earlier migration.
    const id = Number(className.match(/\bwp-image-(\d+)\b/)?.[1]);
    const original = resolveUrl(context.attachments?.get(id)?.url);
    return original && imageStem(original) === imageStem(url) ? original : url;
  };

  const findShortcodes = (text: string): void => {
    for (const [, name, attributes, closing] of text.matchAll(
      /(?<!\[)\[([a-z][\w-]*)((?:\s[^\]]*)?)\]|\[\/([a-z][\w-]*)\]/gi
    )) {
      if (closing || attributes.includes("=") || /[_-]/.test(name)) {
        warn("shortcode", closing ?? name);
      }
    }
  };

  return {
    blocks: convertGenericHtml(source, {
      resolveUrl,
      resolveLink: linkUrl,
      resolveImage,
      isClassic,
      onText: findShortcodes,
      onDropped: (name) => warn("dropped_element", name),
    }),
    warnings,
  };
}
