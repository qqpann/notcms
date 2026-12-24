import type { BlockObjectRequest } from "@notionhq/client/build/src/api-endpoints";
import { type ContentBlock, MAX_ARRAY_LENGTH, toRichText } from "./html.js";

/** Notion allows 1,000 blocks and 500 KB per request. Leave some room. */
const MAX_BLOCKS_PER_REQUEST = 800;
const MAX_BYTES_PER_REQUEST = 400_000;

type MediaSource =
  | { type: "file_upload"; file_upload: { id: string } }
  | { type: "external"; external: { url: string } };

/** A block to append, and the children to append to it afterwards. */
export type PendingBlock = {
  request: BlockObjectRequest;
  children: PendingBlock[];
};

function toPendingBlock(
  block: ContentBlock,
  uploads: Map<string, string>
): PendingBlock {
  switch (block.kind) {
    case "divider":
      return { request: { divider: {} }, children: [] };
    case "embed":
      return { request: { embed: { url: block.url } }, children: [] };
    case "code":
      return {
        request: {
          code: {
            rich_text: toRichText(block.text).slice(0, MAX_ARRAY_LENGTH),
            language: block.language,
          },
        } as BlockObjectRequest,
        children: [],
      };
    case "media": {
      const uploadId = uploads.get(block.url);
      const source: MediaSource = uploadId
        ? { type: "file_upload", file_upload: { id: uploadId } }
        : { type: "external", external: { url: block.url } };
      return {
        request: {
          [block.type]: { ...source, caption: block.caption },
        } as unknown as BlockObjectRequest,
        children: [],
      };
    }
    case "table": {
      const rows = block.rows.map((cells) => ({ table_row: { cells } }));
      return {
        // Notion requires the rows of a new table in the same request.
        request: {
          table: {
            table_width: block.rows[0].length,
            has_column_header: block.hasColumnHeader,
            children: rows.slice(0, MAX_ARRAY_LENGTH),
          },
        },
        children: rows
          .slice(MAX_ARRAY_LENGTH)
          .map((request) => ({ request, children: [] })),
      };
    }
    case "text":
      return {
        request: {
          [block.type]: {
            rich_text: block.richText,
            ...(block.checked === undefined ? {} : { checked: block.checked }),
          },
        } as unknown as BlockObjectRequest,
        children: block.children.map((child) => toPendingBlock(child, uploads)),
      };
  }
}

export function toPendingBlocks(
  blocks: ContentBlock[],
  uploads: Map<string, string>
): PendingBlock[] {
  return blocks.map((block) => toPendingBlock(block, uploads));
}

/** Group blocks into requests that stay within the Notion limits. */
export function batchBlocks(blocks: PendingBlock[]): PendingBlock[][] {
  const batches: PendingBlock[][] = [];
  let batch: PendingBlock[] = [];
  let count = 0;
  let bytes = 0;
  for (const block of blocks) {
    const blockCount =
      "table" in block.request && block.request.table
        ? block.request.table.children.length + 1
        : 1;
    const blockBytes = Buffer.byteLength(JSON.stringify(block.request));
    if (
      batch.length > 0 &&
      (batch.length === MAX_ARRAY_LENGTH ||
        count + blockCount > MAX_BLOCKS_PER_REQUEST ||
        bytes + blockBytes > MAX_BYTES_PER_REQUEST)
    ) {
      batches.push(batch);
      batch = [];
      count = 0;
      bytes = 0;
    }
    batch.push(block);
    count += blockCount;
    bytes += blockBytes;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

/** URLs of the images to copy into Notion. */
export function imageUrls(blocks: ContentBlock[]): string[] {
  return blocks.flatMap((block) => {
    if (block.kind === "media")
      return block.type === "image" ? [block.url] : [];
    return block.kind === "text" ? imageUrls(block.children) : [];
  });
}
