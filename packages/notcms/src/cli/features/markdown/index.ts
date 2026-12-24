import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  allImageUrls,
  assertTargetOptions,
  createNotionClient,
  errorMessage,
  type ImportFormat,
  type ImportItem,
  importPages,
  openTarget,
} from "../notion-import/importer.js";
import { readLocalImage } from "../notion-import/media.js";
import {
  type PropertyType,
  textValue,
  titleValue,
} from "../notion-import/properties.js";
import { convertMarkdown, resolveImage } from "./convert.js";
import {
  type Column,
  getField,
  imageSources,
  inferColumns,
  isPublished,
  toProperties,
} from "./properties.js";
import {
  listFiles,
  type MarkdownFile,
  readMarkdownFile,
  slugFromPath,
  toSourcePath,
} from "./source.js";

/** `source_path` starts with this until the page is complete. */
const UNFINISHED_PREFIX = "importing: ";

export type ImportMarkdownOptions = {
  directory: string;
  dryRun?: boolean;
  parent?: string;
  database?: string;
  title?: string;
  /** Directory that serves URLs such as `/images/a.png`. */
  assets: string;
  siteUrl?: string;
  path: string;
  out: string;
  onProgress?: (message: string) => void;
};

export type FileMessage = { file: string; message: string };

export type ImportMarkdownReport = {
  dryRun: boolean;
  databaseId: string | null;
  databaseUrl: string | null;
  files: number;
  published: number;
  images: number;
  /** Notion properties and their types. */
  properties: Record<string, PropertyType>;
  imported: number;
  alreadyImported: number;
  failed: FileMessage[];
  warnings: FileMessage[];
  notImported: {
    /** Front matter fields with nested data. */
    fields: string[];
    mdxFiles: string[];
  };
};

type MarkdownItem = ImportItem<string> & {
  slug: string;
  published: boolean;
  warnings: string[];
};

function toText(value: unknown): string | null {
  const text =
    typeof value === "string" || typeof value === "number"
      ? String(value).trim()
      : "";
  return text || null;
}

function slugOf({ frontMatter, sourcePath }: MarkdownFile): string {
  return (
    toText(getField(frontMatter, "slug"))?.replace(/^\/+|\/+$/g, "") ||
    slugFromPath(sourcePath)
  );
}

function createFormat(columns: Column[]): ImportFormat<string> {
  return {
    propertyTypes: {
      title: "title",
      slug: "rich_text",
      published: "checkbox",
      ...Object.fromEntries(columns.map(({ name, type }) => [name, type])),
      source_path: "rich_text",
    },
    readPage({ source_path: source }) {
      if (source?.type !== "rich_text") return null;
      const key = source.rich_text.map((item) => item.plain_text).join("");
      if (key.startsWith(UNFINISHED_PREFIX)) return "unfinished";
      return key ? { key } : null;
    },
  };
}

/** Return a function that builds the URL of a post, if the site is known. */
function createPostUrl(
  siteUrl: string | undefined,
  pattern: string
): (slug: string) => string | undefined {
  if (!siteUrl) return () => undefined;
  if (!/^https?:\/\//.test(siteUrl) || !URL.canParse(siteUrl)) {
    throw new Error(`--site-url must be a URL such as https://example.com`);
  }
  return (slug) => {
    const encoded = slug.split("/").map(encodeURIComponent).join("/");
    return new URL(pattern.replaceAll("{slug}", encoded), siteUrl).href;
  };
}

async function prepareItem(
  source: MarkdownFile,
  columns: Column[],
  context: {
    assets: string;
    postUrl: (slug: string) => string | undefined;
    urlOfFile: (file: string) => string | undefined;
  }
): Promise<MarkdownItem> {
  const { body, file, frontMatter, sourcePath } = source;
  const { assets, postUrl, urlOfFile } = context;
  const slug = slugOf(source);
  const published = isPublished(frontMatter, sourcePath);
  const { blocks, title, warnings } = await convertMarkdown(
    body,
    toText(getField(frontMatter, "title")),
    { file, assets, postUrl: postUrl(slug), urlOfFile }
  );

  const images = new Map<string, string[]>();
  for (const [field, sources] of imageSources(frontMatter, columns)) {
    const urls = await Promise.all(
      sources.map((image) =>
        resolveImage(image, { file, assets }, (message) =>
          warnings.push(message)
        )
      )
    );
    images.set(
      field,
      urls.filter((url) => url !== undefined)
    );
  }

  const pageTitle = title ?? slug;
  return {
    key: sourcePath,
    slug,
    published,
    warnings,
    title: pageTitle,
    blocks,
    propertyImages: [...images.values()].flat(),
    initialProperties: (uploads) => ({
      ...toProperties(frontMatter, columns, images, uploads),
      title: titleValue(pageTitle),
      slug: textValue(slug),
      source_path: textValue(`${UNFINISHED_PREFIX}${sourcePath}`),
    }),
    finalProperties: {
      published: { checkbox: published },
      source_path: textValue(sourcePath),
    },
  };
}

/** Sites usually look posts up by slug, so it must be unique. */
function duplicateSlugWarnings(items: MarkdownItem[]): FileMessage[] {
  const seen = new Map<string, string>();
  return items.flatMap(({ key, published, slug }) => {
    if (!published) return [];
    const first = seen.get(slug);
    if (first === undefined) {
      seen.set(slug, key);
      return [];
    }
    return [
      { file: key, message: `The slug "${slug}" is also used by ${first}` },
    ];
  });
}

export async function importMarkdown(
  options: ImportMarkdownOptions
): Promise<ImportMarkdownReport> {
  const { onProgress = () => {} } = options;
  if (!options.dryRun) assertTargetOptions(options);
  const postUrl = createPostUrl(options.siteUrl, options.path);
  const directory = path.resolve(options.directory);
  const allFiles = await listFiles(directory);
  const markdownFiles = allFiles.filter((file) =>
    /\.(?:md|markdown)$/i.test(file)
  );
  const mdxFiles = allFiles.filter((file) => /\.mdx$/i.test(file));
  if (markdownFiles.length === 0) {
    throw new Error(
      `No Markdown files (.md) in ${options.directory}.${
        mdxFiles.length > 0 ? " MDX files are not supported." : ""
      }`
    );
  }

  const failed: FileMessage[] = [];
  const sources: MarkdownFile[] = [];
  for (const file of markdownFiles) {
    try {
      sources.push(await readMarkdownFile(directory, file));
    } catch (error) {
      failed.push({
        file: toSourcePath(directory, file),
        message: errorMessage(error),
      });
    }
  }

  const { columns, skipped } = inferColumns(
    sources.map(({ frontMatter }) => frontMatter)
  );
  const slugs = new Map(sources.map((source) => [source.file, slugOf(source)]));
  const urlOfFile = (file: string) => {
    const slug = slugs.get(file);
    return slug === undefined ? undefined : postUrl(slug);
  };
  const items: MarkdownItem[] = [];
  for (const source of sources) {
    items.push(
      await prepareItem(source, columns, {
        assets: path.resolve(options.assets),
        postUrl,
        urlOfFile,
      })
    );
  }

  const format = createFormat(columns);
  const report: ImportMarkdownReport = {
    dryRun: options.dryRun ?? false,
    databaseId: null,
    databaseUrl: null,
    files: markdownFiles.length,
    published: items.filter(({ published }) => published).length,
    images: new Set(items.flatMap((item) => [...allImageUrls(item)])).size,
    properties: format.propertyTypes,
    imported: 0,
    alreadyImported: 0,
    failed,
    warnings: [
      ...items.flatMap(({ key, warnings }) =>
        warnings.map((message) => ({ file: key, message }))
      ),
      ...duplicateSlugWarnings(items),
    ],
    notImported: {
      fields: skipped,
      mdxFiles: mdxFiles.map((file) => toSourcePath(directory, file)),
    },
  };

  try {
    if (!options.dryRun) {
      const notion = createNotionClient();
      const target = await openTarget(notion, format, options);
      report.databaseId = target.databaseId;
      report.databaseUrl = target.url;
      onProgress(`Notion database: ${target.url}`);

      await importPages(notion, target, items, {
        // Images on the web stay where they are.
        loadImage: (url) =>
          url.startsWith("file:") ? readLocalImage(fileURLToPath(url)) : null,
        // Notion cannot link to a local file, so the page has to be retried.
        onImageError(_, url, error) {
          throw new Error(`${fileURLToPath(url)}: ${errorMessage(error)}`);
        },
        onOutcome({ key }, outcome) {
          if (outcome.status === "failed") {
            report.failed.push({ file: key, message: outcome.message });
          } else if (outcome.status === "imported") report.imported++;
          else report.alreadyImported++;
        },
        onProgress,
      });
    }
  } finally {
    await mkdir(options.out, { recursive: true });
    await writeFile(
      path.join(options.out, "report.json"),
      `${JSON.stringify(report, null, 2)}\n`
    );
  }
  return report;
}
