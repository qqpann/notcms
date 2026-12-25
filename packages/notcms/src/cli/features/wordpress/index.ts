import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Client, LogLevel } from "@notionhq/client";
import { getEnv } from "../../../utils/env.js";
import { type ConversionWarning, convertHtml, type RichText } from "./html.js";
import {
  createTarget,
  errorMessage,
  type ImportPost,
  importPost,
  isFatal,
  parseNotionId,
  resumeTarget,
} from "./importer.js";
import { imageUrls } from "./notion-blocks.js";
import { createRedirect, type Redirect } from "./redirects.js";
import {
  parseWordPressExport,
  type WordPressExport,
  type WordPressPost,
} from "./wxr.js";

const NOTION_VERSION = "2026-03-11";
const SKIPPED_STATUSES = new Set(["auto-draft", "inherit", "trash"]);
/** WordPress stores its own configuration as posts of these types. */
const INTERNAL_TYPES = new Set([
  "custom_css",
  "customize_changeset",
  "nav_menu_item",
  "oembed_cache",
  "revision",
  "user_request",
  "wp_font_face",
  "wp_font_family",
  "wp_global_styles",
  "wp_navigation",
  "wp_template",
  "wp_template_part",
]);

export type ImportWordPressOptions = {
  files: string[];
  dryRun?: boolean;
  parent?: string;
  database?: string;
  title?: string;
  postTypes: string[];
  images: boolean;
  path: string;
  pagePath: string;
  out: string;
  onProgress?: (message: string) => void;
};

export type PostWarning = {
  wordpressId: number;
  title: string;
  message: string;
};

export type ImportWordPressReport = {
  dryRun: boolean;
  databaseId: string | null;
  databaseUrl: string | null;
  posts: number;
  published: number;
  images: number;
  imported: number;
  alreadyImported: number;
  failed: PostWarning[];
  warnings: PostWarning[];
  /** WordPress data that has no counterpart in the import. */
  notImported: {
    postTypes: Record<string, number>;
    taxonomies: string[];
    comments: number;
  };
  redirects: number;
};

function describe(warning: ConversionWarning): string {
  switch (warning.code) {
    case "shortcode":
      return `The shortcode [${warning.detail}] is left as text. Replace it by hand.`;
    case "dynamic_block":
      return `The block "${warning.detail}" is rendered by WordPress, so its output is missing.`;
    case "dropped_element":
      return `<${warning.detail}> has no counterpart in Notion and was dropped.`;
    case "uploads_link":
      return `A link still points to a file on WordPress: ${warning.detail}`;
  }
}

/** The first value without template variables such as Yoast's %%title%%. */
function seoValue(post: WordPressPost, keys: string[]): string {
  for (const key of keys) {
    const value = post.meta.get(key)?.trim();
    if (value && !/%\w+%/.test(value)) return value;
  }
  return "";
}

function footnotes(post: WordPressPost): string[] {
  try {
    const notes: unknown = JSON.parse(post.meta.get("footnotes") ?? "[]");
    return Array.isArray(notes)
      ? notes.map((note) => note?.content).filter((c) => typeof c === "string")
      : [];
  } catch {
    return [];
  }
}

function plainText(richText: RichText[]): string {
  return richText.map((item) => item.text.content).join("");
}

function preparePost(
  post: WordPressPost,
  { attachments, reusableBlocks, siteUrl }: WordPressExport
): { post: ImportPost; warnings: string[] } {
  const wordpressUrl = URL.canParse(post.link)
    ? post.link
    : new URL(`/?p=${post.id}`, siteUrl).href;
  const { blocks, warnings } = convertHtml(post.content, {
    baseUrl: wordpressUrl,
    postId: post.id,
    attachments,
    reusableBlocks,
    footnotes: footnotes(post),
  });
  const messages = warnings.map(describe);
  if (post.passwordProtected) {
    messages.push(
      "This post has a password in WordPress. It was imported as unpublished."
    );
  }
  if (post.status === "future") {
    messages.push(
      "This post is scheduled. It was imported as unpublished with its future date."
    );
  }
  const thumbnailId = Number(post.meta.get("_thumbnail_id"));
  const thumbnail = attachments.get(thumbnailId);
  if (thumbnailId > 0 && !thumbnail) {
    messages.push(
      "The featured image is not in the export. Export All content to include it."
    );
  }
  return {
    post: {
      wordpressId: post.id,
      wordpressUrl,
      title: post.title,
      slug: post.slug,
      type: post.type,
      published: post.status === "publish" && !post.passwordProtected,
      publishedAt: post.publishedAt,
      modifiedAt: post.modifiedAt,
      author: post.author,
      excerpt: convertHtml(post.excerpt, { baseUrl: wordpressUrl })
        .blocks.map((block) =>
          block.kind === "text" ? plainText(block.richText) : ""
        )
        .filter(Boolean)
        .join("\n"),
      categories: post.categories,
      tags: post.tags,
      seoTitle: seoValue(post, ["_yoast_wpseo_title", "rank_math_title"]),
      seoDescription: seoValue(post, [
        "_yoast_wpseo_metadesc",
        "rank_math_description",
      ]),
      thumbnailUrl: thumbnail?.url ?? null,
      blocks,
    },
    warnings: messages,
  };
}

/** Published posts share one database, so a lookup by slug must be unique. */
function duplicateSlugWarnings(posts: WordPressPost[]): PostWarning[] {
  const seen = new Set<string>();
  return posts.flatMap((post) => {
    if (!post.slug || post.status !== "publish") return [];
    if (!seen.has(post.slug)) {
      seen.add(post.slug);
      return [];
    }
    return [
      {
        wordpressId: post.id,
        title: post.title,
        message: `The slug "${post.slug}" is also used by another post. Filter by type as well, or change one of them.`,
      },
    ];
  });
}

function createNotionClient(): Client {
  const auth = getEnv("NOTION_TOKEN");
  if (!auth) {
    throw new Error(
      "NOTION_TOKEN is required. Create a personal access token at https://www.notion.so/developers/tokens and add it to .env.local, or run with --dry-run first."
    );
  }
  return new Client({
    auth,
    baseUrl: getEnv("NOTION_API_HOST") || undefined,
    notionVersion: NOTION_VERSION,
    // The importer reports failures itself.
    logLevel: LogLevel.ERROR,
    logger: () => {},
    // Large sites hit the rate limit often, and Notion says how long to wait.
    retry: { maxRetries: 8 },
  });
}

export async function importWordPress(
  options: ImportWordPressOptions
): Promise<ImportWordPressReport> {
  const { onProgress = () => {} } = options;
  if (!options.dryRun && !options.parent === !options.database) {
    throw new Error(
      "Pass --parent with the Notion page to create the database in, or --database to continue an earlier import. Use --dry-run to only check the export."
    );
  }
  const data = parseWordPressExport(
    await Promise.all(options.files.map((file) => readFile(file, "utf-8")))
  );

  const candidates = data.posts.filter(
    (post) => !SKIPPED_STATUSES.has(post.status)
  );
  const selected = candidates
    .filter((post) => options.postTypes.includes(post.type))
    .sort((a, b) =>
      (a.publishedAt ?? "9999").localeCompare(b.publishedAt ?? "9999")
    );
  if (selected.length === 0) {
    throw new Error(
      `The export has no posts of these types: ${options.postTypes.join(", ")}`
    );
  }
  const otherTypes: Record<string, number> = {};
  for (const { type } of candidates) {
    if (options.postTypes.includes(type) || INTERNAL_TYPES.has(type)) continue;
    otherTypes[type] = (otherTypes[type] ?? 0) + 1;
  }

  const prepared = selected.map((source) => ({
    source,
    ...preparePost(source, data),
  }));
  const report: ImportWordPressReport = {
    dryRun: options.dryRun ?? false,
    databaseId: null,
    databaseUrl: null,
    posts: prepared.length,
    published: prepared.filter(({ post }) => post.published).length,
    images: new Set(
      prepared.flatMap(({ post }) => [
        ...(post.thumbnailUrl ? [post.thumbnailUrl] : []),
        ...imageUrls(post.blocks),
      ])
    ).size,
    imported: 0,
    alreadyImported: 0,
    failed: [],
    warnings: [
      ...prepared.flatMap(({ post, warnings }) =>
        warnings.map((message) => ({
          wordpressId: post.wordpressId,
          title: post.title,
          message,
        }))
      ),
      ...duplicateSlugWarnings(selected),
    ],
    notImported: {
      postTypes: otherTypes,
      taxonomies: [
        ...new Set(selected.flatMap((post) => post.otherTaxonomies)),
      ],
      comments: selected.reduce((sum, post) => sum + post.commentCount, 0),
    },
    redirects: 0,
  };

  const pageIds = new Map<number, string>();
  try {
    if (!options.dryRun) {
      const notion = createNotionClient();
      const target = options.database
        ? await resumeTarget(notion, parseNotionId(options.database))
        : await createTarget(
            notion,
            parseNotionId(options.parent ?? ""),
            options.title ?? "Blog"
          );
      report.databaseId = target.databaseId;
      report.databaseUrl = target.url;
      onProgress(`Notion database: ${target.url}`);

      for (const [index, { post }] of prepared.entries()) {
        const label = `[${index + 1}/${prepared.length}] ${post.title || "(untitled)"}`;
        const existing = target.existing.get(post.wordpressId);
        if (existing) {
          pageIds.set(post.wordpressId, existing);
          report.alreadyImported++;
          onProgress(`${label}: already imported`);
          continue;
        }
        const entry = { wordpressId: post.wordpressId, title: post.title };
        try {
          const pageId = await importPost(notion, target, post, {
            uploadImages: options.images,
            onWarning: (message) => report.warnings.push({ ...entry, message }),
          });
          pageIds.set(post.wordpressId, pageId);
          report.imported++;
          onProgress(label);
        } catch (error) {
          const message = errorMessage(error);
          report.failed.push({ ...entry, message });
          onProgress(`${label}: failed: ${message}`);
          if (isFatal(error)) throw error;
        }
      }
    }
  } finally {
    // Keep the results of the finished posts when the import stops early.
    const redirects = prepared
      .filter(({ post }) => post.published)
      .map(({ source }) =>
        createRedirect(
          source,
          { post: options.path, page: options.pagePath },
          pageIds.get(source.id)
        )
      )
      .filter((redirect): redirect is Redirect => redirect !== null);
    report.redirects = redirects.length;
    await mkdir(options.out, { recursive: true });
    await Promise.all(
      Object.entries({
        "report.json": report,
        "redirects.json": redirects,
      }).map(([name, content]) =>
        writeFile(
          path.join(options.out, name),
          `${JSON.stringify(content, null, 2)}\n`
        )
      )
    );
  }
  return report;
}
