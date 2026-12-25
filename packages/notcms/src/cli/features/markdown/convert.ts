import path from "node:path";
import { pathToFileURL } from "node:url";
import { isTag } from "domhandler";
import { parseDocument } from "htmlparser2";
import { lexer, parser, type TokensList } from "marked";
import {
  type ContentBlock,
  convertHtml,
  MAX_TEXT_LENGTH,
} from "../notion-import/html.js";
import { checkLocalImage } from "../notion-import/media.js";

export type LinkContext = {
  file: string;
  /** Directory that serves URLs such as `/images/a.png`. */
  assets: string;
  /** URL of this post on the site, if the site is known. */
  postUrl?: string;
  /** URL on the site for an imported Markdown file, if the site is known. */
  urlOfFile: (file: string) => string | undefined;
};

type Warn = (message: string) => void;

function isHttpUrl(url: string): boolean {
  return (
    /^https?:$/.test(URL.canParse(url) ? new URL(url).protocol : "") &&
    url.length <= MAX_TEXT_LENGTH
  );
}

function decodePath(url: string): string {
  const source = url.split(/[?#]/)[0];
  try {
    return decodeURIComponent(source);
  } catch {
    return source;
  }
}

/** Take the title from a leading `# Heading`, which Notion shows by itself. */
function takeHeading(tokens: TokensList, title: string | null): string | null {
  const index = tokens.findIndex((token) => token.type !== "space");
  const token = tokens[index];
  if (token?.type !== "heading" || token.depth !== 1) return title;
  const [block] = convertHtml(parser([token]), {
    resolveUrl: () => undefined,
    resolveLink: () => undefined,
  });
  const heading =
    block?.kind === "text"
      ? block.richText.map((item) => item.text.content).join("")
      : "";
  if (!heading || (title !== null && title !== heading)) return title;
  tokens.splice(index, 1);
  return heading;
}

/** Return the URL of an image, with a `file:` URL for a local one. */
export async function resolveImage(
  source: string,
  { assets, file }: Pick<LinkContext, "assets" | "file">,
  warn: Warn
): Promise<string | undefined> {
  const url = source.startsWith("//") ? `https:${source}` : source;
  if (isHttpUrl(url)) return url;
  if (/^[a-z][a-z\d+.-]+:/i.test(url)) {
    warn(`The image ${url.slice(0, 80)} was left out: not a file or web URL`);
    return undefined;
  }
  const relative = decodePath(url);
  const local = relative.startsWith("/")
    ? path.join(assets, relative)
    : path.resolve(path.dirname(file), relative);
  const problem = await checkLocalImage(local);
  if (problem) {
    warn(`The image ${source} was left out: ${problem} (${local})`);
    return undefined;
  }
  return pathToFileURL(local).href;
}

function imageSourcesIn(html: string): string[] {
  const sources: string[] = [];
  const visit = (
    node: ReturnType<typeof parseDocument>["children"][number]
  ) => {
    if (isTag(node) && node.name === "img" && node.attribs.src) {
      sources.push(node.attribs.src);
    }
    if ("children" in node) node.children.forEach(visit);
  };
  parseDocument(html).children.forEach(visit);
  return [...new Set(sources)];
}

export async function convertMarkdown(
  markdown: string,
  frontMatterTitle: string | null,
  context: LinkContext
): Promise<{
  title: string | null;
  blocks: ContentBlock[];
  warnings: string[];
}> {
  const warnings = new Set<string>();
  const warn = (message: string) => warnings.add(message);
  const tokens = lexer(markdown, { gfm: true });
  const title = takeHeading(tokens, frontMatterTitle);
  const html = parser(tokens, { gfm: true });

  const images = new Map<string, string | undefined>();
  for (const source of imageSourcesIn(html)) {
    images.set(source, await resolveImage(source, context, warn));
  }

  const resolveUrl = (url: string | undefined): string | undefined => {
    if (!url) return undefined;
    const absolute = url.startsWith("//") ? `https:${url}` : url;
    if (isHttpUrl(absolute)) return absolute;
    const resolved = URL.canParse(url, context.postUrl)
      ? new URL(url, context.postUrl).href
      : "";
    if (isHttpUrl(resolved)) return resolved;
    warn(
      context.postUrl
        ? `The media ${url} was left out: not a web URL`
        : `The media ${url} was left out. Pass --site-url if your site serves it`
    );
    return undefined;
  };

  const resolveLink = (href: string | undefined): string | undefined => {
    // Notion has no anchors for headings.
    if (!href || href.startsWith("#")) return undefined;
    if (/^mailto:\S+@\S+$/i.test(href)) return href;
    const absolute = href.startsWith("//") ? `https:${href}` : href;
    if (isHttpUrl(absolute)) return absolute;
    if (/^[a-z][a-z\d+.-]+:/i.test(href)) {
      warn(`The link ${href.slice(0, 80)} was left as plain text`);
      return undefined;
    }
    if (!context.postUrl) {
      warn(
        `The link ${href} was left as plain text. Pass --site-url to keep links within your site`
      );
      return undefined;
    }
    const target = path.resolve(path.dirname(context.file), decodePath(href));
    const post = href.startsWith("/") ? undefined : context.urlOfFile(target);
    const suffix = href.match(/[?#].*$/)?.[0] ?? "";
    const url = post ? `${post}${suffix}` : new URL(href, context.postUrl).href;
    return isHttpUrl(url) ? url : undefined;
  };

  const blocks = convertHtml(html, {
    resolveUrl,
    resolveLink,
    resolveImage: (image) => images.get(image.attribs.src ?? ""),
    onText(text) {
      if (/\[\^[^\]\s]+\]/.test(text)) {
        warn("Footnotes are not supported and were left as text");
      }
      if (/\{\{[<%]|\{%/.test(text)) {
        warn("Template tags such as {{< >}} or {% %} were left as text");
      }
    },
    onDropped: (name) =>
      warn(`<${name}> has no counterpart in Notion and was dropped`),
  });
  return { title, blocks, warnings: [...warnings] };
}
