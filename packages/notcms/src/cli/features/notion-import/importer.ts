import {
  Client,
  isFullDatabase,
  isFullPage,
  isNotionClientError,
  LogLevel,
} from "@notionhq/client";
import type { CreateDatabaseParameters } from "@notionhq/client/build/src/api-endpoints";
import { getEnv } from "../../../utils/env.js";
import { type ContentBlock, toRichText } from "./html.js";
import type { ImageFile } from "./media.js";
import {
  batchBlocks,
  imageUrls,
  type PendingBlock,
  toPendingBlocks,
} from "./notion-blocks.js";
import type { PageProperties, PageValues, PropertyType } from "./properties.js";

const NOTION_VERSION = "2026-03-11";

/** The database that an import creates, and how it recognizes its pages. */
export type ImportFormat<Key> = {
  propertyTypes: Record<string, PropertyType>;
  /**
   * Return the key of a finished page, "unfinished" for a page that an earlier
   * run left incomplete, or null for a page that did not come from an import.
   */
  readPage: (properties: PageValues) => { key: Key } | "unfinished" | null;
};

export type ImportItem<Key> = {
  key: Key;
  title: string;
  blocks: ContentBlock[];
  /** Images used in the properties, in addition to those in the blocks. */
  propertyImages: string[];
  /** Values to create the page with. It must read as unfinished. */
  initialProperties: (uploads: Map<string, string>) => PageProperties;
  /** Values that publish the page and mark it as finished. */
  finalProperties: PageProperties;
};

export type ImportTarget<Key> = {
  databaseId: string;
  dataSourceId: string;
  url: string;
  /** Finished pages from an earlier run. */
  existing: Map<Key, string>;
  /** Notion file uploads by image URL, reused when pages share an image. */
  uploads: Map<string, string>;
};

export type ImportOutcome =
  | { status: "imported" | "already_imported"; pageId: string }
  | { status: "failed"; message: string };

export type ImportOptions<Item> = {
  /** Read an image to copy to Notion, or return null to link to its URL. */
  loadImage: (url: string) => Promise<ImageFile> | null;
  /** Rethrow the error to fail the page instead of linking to the URL. */
  onImageError: (item: Item, url: string, error: unknown) => void;
  onOutcome: (item: Item, outcome: ImportOutcome) => void;
  onProgress: (message: string) => void;
};

/** Accept a Notion page or database ID, or a URL copied from the browser. */
export function parseNotionId(input: string): string {
  const path = URL.canParse(input) ? new URL(input).pathname : input;
  const id = path.replace(/-/g, "").match(/[0-9a-f]{32}$/i)?.[0];
  if (!id) throw new Error(`Not a Notion page or database: ${input}`);
  return id.toLowerCase();
}

export function createNotionClient(): Client {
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

export type TargetOptions = {
  parent?: string;
  database?: string;
  title?: string;
};

export function assertTargetOptions({ parent, database }: TargetOptions) {
  if (!parent === !database) {
    throw new Error(
      "Pass --parent with the Notion page to create the database in, or --database to continue an earlier import. Use --dry-run to only check the content."
    );
  }
}

/** Create the database, or reopen the one of an earlier import. */
export function openTarget<Key>(
  notion: Client,
  format: ImportFormat<Key>,
  { parent, database, title }: TargetOptions
): Promise<ImportTarget<Key>> {
  return database
    ? resumeTarget(notion, format, parseNotionId(database))
    : createTarget(
        notion,
        format,
        parseNotionId(parent ?? ""),
        title ?? "Blog"
      );
}

async function createTarget<Key>(
  notion: Client,
  { propertyTypes }: ImportFormat<Key>,
  parentPageId: string,
  title: string
): Promise<ImportTarget<Key>> {
  const properties = Object.fromEntries(
    Object.entries(propertyTypes).map(([name, type]) => [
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
async function resumeTarget<Key>(
  notion: Client,
  { propertyTypes, readPage }: ImportFormat<Key>,
  databaseId: string
): Promise<ImportTarget<Key>> {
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
  const mismatched = Object.entries(propertyTypes).filter(
    ([name, type]) => properties[name]?.type !== type
  );
  if (mismatched.length > 0) {
    throw new Error(
      `The Notion database is missing properties that the import needs: ${mismatched
        .map(([name, type]) => `${name} (${type})`)
        .join(", ")}`
    );
  }

  const existing = new Map<Key, string>();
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
      const result = readPage(page.properties);
      if (result === "unfinished") unfinished.push(page.id);
      else if (result) existing.set(result.key, page.id);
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

async function uploadImage(
  notion: Client,
  { contentType, data, filename }: ImageFile
): Promise<string> {
  const upload = await notion.fileUploads.create({
    mode: "single_part",
    filename,
    content_type: contentType,
  });
  await notion.fileUploads.send({
    file_upload_id: upload.id,
    file: { filename, data },
  });
  return upload.id;
}

/** Create one page. A page that fails midway is moved to the trash. */
async function importPage<Item extends ImportItem<unknown>>(
  notion: Client,
  target: ImportTarget<Item["key"]>,
  item: Item,
  { loadImage, onImageError }: ImportOptions<Item>
): Promise<string> {
  const { uploads } = target;
  const added: string[] = [];
  let pageId: string | undefined;
  try {
    for (const url of allImageUrls(item)) {
      if (uploads.has(url)) continue;
      try {
        const image = loadImage(url);
        if (!image) continue;
        uploads.set(url, await uploadImage(notion, await image));
        added.push(url);
      } catch (error) {
        if (isFatal(error)) throw error;
        onImageError(item, url, error);
      }
    }
    const page = await notion.pages.create({
      parent: { type: "data_source_id", data_source_id: target.dataSourceId },
      properties: item.initialProperties(uploads),
    });
    pageId = page.id;
    await appendBlocks(notion, pageId, toPendingBlocks(item.blocks, uploads));
    // Publish only complete pages.
    await notion.pages.update({
      page_id: pageId,
      properties: item.finalProperties,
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

/** Import the items in order, and skip those that an earlier run finished. */
export async function importPages<Item extends ImportItem<unknown>>(
  notion: Client,
  target: ImportTarget<Item["key"]>,
  items: Item[],
  options: ImportOptions<Item>
): Promise<void> {
  const { onOutcome, onProgress } = options;
  for (const [index, item] of items.entries()) {
    const label = `[${index + 1}/${items.length}] ${item.title || "(untitled)"}`;
    const existing = target.existing.get(item.key);
    if (existing) {
      onOutcome(item, { status: "already_imported", pageId: existing });
      onProgress(`${label}: already imported`);
      continue;
    }
    try {
      const pageId = await importPage(notion, target, item, options);
      onOutcome(item, { status: "imported", pageId });
      onProgress(label);
    } catch (error) {
      const message = errorMessage(error);
      onOutcome(item, { status: "failed", message });
      onProgress(`${label}: failed: ${message}`);
      if (isFatal(error)) throw error;
    }
  }
}

/** Every image of an item, without repeats. */
export function allImageUrls(
  item: Pick<ImportItem<unknown>, "blocks" | "propertyImages">
): Set<string> {
  return new Set([...item.propertyImages, ...imageUrls(item.blocks)]);
}

export function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause instanceof Error ? ` (${error.cause.message})` : "";
  return `${error.message}${cause}`;
}

/** Errors that every following page would hit as well. */
function isFatal(error: unknown): boolean {
  return (
    isNotionClientError(error) &&
    ["unauthorized", "restricted_resource", "object_not_found"].includes(
      error.code
    )
  );
}
