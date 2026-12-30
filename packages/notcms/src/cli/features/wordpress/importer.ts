import {
  type Client,
  isFullDatabase,
  isFullPage,
  isNotionClientError,
} from "@notionhq/client";
import type {
  CreateDatabaseParameters,
  CreatePageParameters,
} from "@notionhq/client/build/src/api-endpoints";
import {
  type ContentBlock,
  MAX_ARRAY_LENGTH,
  splitText,
  toRichText,
} from "./html.js";
import { type DownloadedImage, downloadImage } from "./media.js";
import {
  batchBlocks,
  imageUrls,
  type PendingBlock,
  toPendingBlocks,
} from "./notion-blocks.js";

type PageProperties = NonNullable<CreatePageParameters["properties"]>;

export type ImportPost = {
  wordpressId: number;
  wordpressUrl: string;
  title: string;
  slug: string;
  type: string;
  published: boolean;
  publishedAt: string | null;
  modifiedAt: string | null;
  author: string;
  excerpt: string;
  categories: string[];
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  thumbnailUrl: string | null;
  blocks: ContentBlock[];
};

const PROPERTY_TYPES = {
  title: "title",
  slug: "rich_text",
  published: "checkbox",
  published_at: "date",
  modified_at: "date",
  type: "select",
  categories: "multi_select",
  tags: "multi_select",
  author: "select",
  excerpt: "rich_text",
  thumbnail: "files",
  seo_title: "rich_text",
  seo_description: "rich_text",
  wordpress_url: "url",
  wordpress_id: "number",
} as const;

export type ImportTarget = {
  databaseId: string;
  dataSourceId: string;
  url: string;
  /** Finished pages from an earlier run, by WordPress ID. */
  existing: Map<number, string>;
  /** Notion file uploads by image URL, reused when posts share an image. */
  uploads: Map<string, string>;
};

/** Notion does not allow commas in option names and limits them to 100. */
export function toOptionName(name: string): string {
  return name
    .replace(/\s*,\s*/g, " ")
    .trim()
    .slice(0, 100)
    .trim();
}

function toOptions(names: string[]): { name: string }[] {
  const options = new Map<string, string>();
  for (const name of names.map(toOptionName)) {
    // Notion treats names that differ only in case as the same option.
    if (name) options.set(name.toLowerCase(), name);
  }
  return [...options.values()]
    .slice(0, MAX_ARRAY_LENGTH)
    .map((name) => ({ name }));
}

/** Accept a Notion page or database ID, or a URL copied from the browser. */
export function parseNotionId(input: string): string {
  const path = URL.canParse(input) ? new URL(input).pathname : input;
  const id = path.replace(/-/g, "").match(/[0-9a-f]{32}$/i)?.[0];
  if (!id) throw new Error(`Not a Notion page or database: ${input}`);
  return id.toLowerCase();
}

export async function createTarget(
  notion: Client,
  parentPageId: string,
  title: string
): Promise<ImportTarget> {
  const properties = Object.fromEntries(
    Object.entries(PROPERTY_TYPES).map(([name, type]) => [
      name,
      { type, [type]: {} },
    ])
  ) as NonNullable<
    CreateDatabaseParameters["initial_data_source"]
  >["properties"];
  const database = await notion.databases.create({
    parent: { type: "page_id", page_id: parentPageId },
    title: toRichText(title),
    initial_data_source: { properties },
  });
  if (!isFullDatabase(database)) {
    throw new Error(
      "Notion did not return the new database. Check that the token can read content."
    );
  }
  return {
    databaseId: database.id,
    dataSourceId: database.data_sources[0].id,
    url: database.url,
    existing: new Map(),
    uploads: new Map(),
  };
}

/** Reopen the database of an earlier run and clean up after it. */
export async function resumeTarget(
  notion: Client,
  databaseId: string
): Promise<ImportTarget> {
  const database = await notion.databases.retrieve({
    database_id: databaseId,
  });
  if (!isFullDatabase(database) || database.data_sources.length === 0) {
    throw new Error("The token cannot read this Notion database.");
  }
  const dataSourceId = database.data_sources[0].id;
  const { properties } = await notion.dataSources.retrieve({
    data_source_id: dataSourceId,
  });
  const mismatched = Object.entries(PROPERTY_TYPES).filter(
    ([name, type]) => properties[name]?.type !== type
  );
  if (mismatched.length > 0) {
    throw new Error(
      `The Notion database is missing properties that the import needs: ${mismatched
        .map(([name, type]) => `${name} (${type})`)
        .join(", ")}`
    );
  }

  const existing = new Map<number, string>();
  let cursor: string | undefined;
  const unfinished: string[] = [];
  do {
    const response = await notion.dataSources.query({
      data_source_id: dataSourceId,
      start_cursor: cursor,
      page_size: 100,
    });
    for (const page of response.results) {
      if (page.object !== "page" || !isFullPage(page)) continue;
      const id = page.properties.wordpress_id;
      const url = page.properties.wordpress_url;
      if (id?.type === "number" && id.number !== null) {
        existing.set(id.number, page.id);
      } else if (url?.type === "url" && url.url) {
        // wordpress_id is written last, so this page was cut off midway.
        unfinished.push(page.id);
      }
    }
    cursor = response.next_cursor ?? undefined;
  } while (cursor);
  for (const pageId of unfinished) {
    await notion.pages.update({ page_id: pageId, in_trash: true });
  }
  return {
    databaseId,
    dataSourceId,
    url: database.url,
    existing,
    uploads: new Map(),
  };
}

async function appendBlocks(
  notion: Client,
  parentId: string,
  blocks: PendingBlock[]
): Promise<void> {
  for (const batch of batchBlocks(blocks)) {
    const { results } = await notion.blocks.children.append({
      block_id: parentId,
      children: batch.map((block) => block.request),
    });
    for (const [index, block] of batch.entries()) {
      if (block.children.length > 0) {
        await appendBlocks(notion, results[index].id, block.children);
      }
    }
  }
}

function initialProperties(
  post: ImportPost,
  uploads: Map<string, string>
): PageProperties {
  const text = (value: string) => ({
    rich_text: toRichText(value).slice(0, MAX_ARRAY_LENGTH),
  });
  const date = (value: string | null) => ({
    date: value ? { start: value } : null,
  });
  const select = (value: string) => ({ select: toOptions([value])[0] ?? null });
  const thumbnailId = post.thumbnailUrl && uploads.get(post.thumbnailUrl);
  return {
    title: { title: toRichText(post.title).slice(0, MAX_ARRAY_LENGTH) },
    slug: text(post.slug),
    published_at: date(post.publishedAt),
    modified_at: date(post.modifiedAt),
    type: select(post.type),
    author: select(post.author),
    categories: { multi_select: toOptions(post.categories) },
    tags: { multi_select: toOptions(post.tags) },
    excerpt: text(post.excerpt),
    seo_title: text(post.seoTitle),
    seo_description: text(post.seoDescription),
    wordpress_url: { url: post.wordpressUrl },
    thumbnail: {
      files: post.thumbnailUrl
        ? [
            thumbnailId
              ? { file_upload: { id: thumbnailId } }
              : {
                  name: splitText(post.title || "thumbnail")[0].slice(0, 100),
                  external: { url: post.thumbnailUrl },
                },
          ]
        : [],
    },
  };
}

export type ImportOptions = {
  uploadImages: boolean;
  onWarning: (message: string) => void;
  download?: (url: string) => Promise<DownloadedImage>;
};

/** Create one page. A page that fails midway is moved to the trash. */
export async function importPost(
  notion: Client,
  target: ImportTarget,
  post: ImportPost,
  { uploadImages, onWarning, download = downloadImage }: ImportOptions
): Promise<string> {
  const { uploads } = target;
  const added: string[] = [];
  if (uploadImages) {
    const urls = new Set([
      ...(post.thumbnailUrl ? [post.thumbnailUrl] : []),
      ...imageUrls(post.blocks),
    ]);
    for (const url of urls) {
      if (uploads.has(url)) continue;
      try {
        const { contentType, data, filename } = await download(url);
        const upload = await notion.fileUploads.create({
          mode: "single_part",
          filename,
          content_type: contentType,
        });
        await notion.fileUploads.send({
          file_upload_id: upload.id,
          file: { filename, data },
        });
        uploads.set(url, upload.id);
        added.push(url);
      } catch (error) {
        if (isFatal(error)) throw error;
        onWarning(`${url} still points to WordPress: ${errorMessage(error)}`);
      }
    }
  }

  let pageId: string | undefined;
  try {
    const page = await notion.pages.create({
      parent: { type: "data_source_id", data_source_id: target.dataSourceId },
      properties: initialProperties(post, uploads),
    });
    pageId = page.id;
    await appendBlocks(notion, pageId, toPendingBlocks(post.blocks, uploads));
    // Publish only complete pages. wordpress_id marks the page as finished.
    await notion.pages.update({
      page_id: pageId,
      properties: {
        published: { checkbox: post.published },
        wordpress_id: { number: post.wordpressId },
      },
    });
    return pageId;
  } catch (error) {
    // Uploads expire unless a page uses them, so do not reuse these.
    for (const url of added) uploads.delete(url);
    if (pageId) {
      // If this fails too, the next run with --database removes the page.
      await notion.pages
        .update({ page_id: pageId, in_trash: true })
        .catch(() => {});
    }
    throw error;
  }
}

export function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause instanceof Error ? ` (${error.cause.message})` : "";
  return `${error.message}${cause}`;
}

/** Errors that every following post would hit as well. */
export function isFatal(error: unknown): boolean {
  return (
    isNotionClientError(error) &&
    ["unauthorized", "restricted_resource", "object_not_found"].includes(
      error.code
    )
  );
}
