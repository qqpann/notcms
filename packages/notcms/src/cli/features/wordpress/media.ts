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

export type DownloadedImage = {
  data: Blob;
  filename: string;
  contentType: string;
};

/** Download an image from the WordPress site, or throw a readable reason. */
export async function downloadImage(url: string): Promise<DownloadedImage> {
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
  const extension = EXTENSIONS[contentType];
  if (!extension) {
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
  // Notion checks that the extension matches the content type.
  const stem = name.replace(/\.\w+$/, "").slice(0, 100) || "image";
  return {
    data: new Blob(chunks, { type: contentType }),
    filename: `${stem}.${extension}`,
    contentType,
  };
}
