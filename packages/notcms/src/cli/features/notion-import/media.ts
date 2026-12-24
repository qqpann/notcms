import { readFile, stat } from "node:fs/promises";
import path from "node:path";

/** Notion's limit for a single-part upload and NotCMS's limit for one image. */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 60_000;

/** Image formats that NotCMS stores and serves. */
const EXTENSIONS: Record<string, string> = {
  "image/avif": "avif",
  "image/gif": "gif",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type ImageFile = {
  data: Blob;
  filename: string;
  contentType: string;
};

function toFilename(name: string, contentType: string): string {
  // Notion checks that the extension matches the content type.
  const stem = name.replace(/\.\w+$/, "").slice(0, 100) || "image";
  return `${stem}.${EXTENSIONS[contentType]}`;
}

/** Download an image from the old site, or throw a readable reason. */
export async function downloadImage(url: string): Promise<ImageFile> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`the server responded with ${response.status}`);
  }
  const contentType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!EXTENSIONS[contentType]) {
    await response.body?.cancel();
    throw new Error(
      `NotCMS cannot serve this format (${contentType || "unknown type"})`
    );
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_IMAGE_BYTES) throw new Error("it is larger than 20 MB");
    chunks.push(new Uint8Array(chunk));
  }

  let name = new URL(url).pathname.split("/").at(-1) ?? "";
  try {
    name = decodeURIComponent(name);
  } catch {
    // Keep the encoded name.
  }
  return {
    data: new Blob(chunks, { type: contentType }),
    filename: toFilename(name, contentType),
    contentType,
  };
}

function localContentType(file: string): string | undefined {
  const extension = path.extname(file).slice(1).toLowerCase();
  if (extension === "jpeg") return "image/jpeg";
  return Object.keys(EXTENSIONS).find((type) => EXTENSIONS[type] === extension);
}

/** Explain why a local image cannot be imported, or return undefined. */
export async function checkLocalImage(
  file: string
): Promise<string | undefined> {
  const stats = await stat(file).catch(() => undefined);
  if (!stats?.isFile()) return "the file does not exist";
  if (!localContentType(file)) {
    return `NotCMS cannot serve this format (${path.extname(file) || "no extension"})`;
  }
  if (stats.size > MAX_IMAGE_BYTES) return "it is larger than 20 MB";
  return undefined;
}

/** Read an image that passed `checkLocalImage`. */
export async function readLocalImage(file: string): Promise<ImageFile> {
  const contentType = localContentType(file);
  if (!contentType) throw new Error(`Not a supported image: ${file}`);
  return {
    data: new Blob([await readFile(file)], { type: contentType }),
    filename: toFilename(path.basename(file), contentType),
    contentType,
  };
}
