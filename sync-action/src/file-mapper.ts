import path from "node:path";
import type { PageData } from "./notcms-client.js";

/**
 * Sanitize a path segment (directory name or filename).
 * Preserves CJK characters, removes filesystem-forbidden chars.
 */
export function sanitizeSegment(value: string): string {
  const result = value
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "") // FS forbidden chars
    .replace(/\s+/g, "-") // spaces → hyphens
    .replace(/^[-.]+/, "") // leading dots/hyphens
    .replace(/-+$/, "") // trailing hyphens
    .trim();
  return result || "untitled";
}

/**
 * Resolve a file_path template like "content/{category}/{locale}/{filename}.md"
 * by substituting {var} placeholders with page data.
 *
 * Placeholders are resolved in this order:
 *   1. page.properties[key] — Notion property (takes priority)
 *   2. Built-in fallbacks: {title} → page title, {db} → DB name, {id} → page ID
 *
 * Each substituted value is sanitized for filesystem safety.
 *
 * Returns { path, missingKeys }. When missingKeys is non-empty, path is unreliable.
 */
export function resolveFilePath(
  template: string,
  page: PageData,
  dbName: string
): { path: string; missingKeys: string[] } {
  const missingKeys: string[] = [];

  const resolved = template.replace(/\{([^}]+)\}/g, (_match, key: string) => {
    let value: string | undefined;

    // Properties take priority over built-in variables
    const prop = page.properties?.[key];
    if (prop != null) {
      value = Array.isArray(prop) ? prop.join(",") : String(prop);
    } else if (key === "title") {
      value = page.title ?? undefined;
    } else if (key === "db") {
      value = dbName;
    } else if (key === "id") {
      value = page.id;
    }

    if (value === undefined || value === "") {
      missingKeys.push(key);
      return "";
    }

    return sanitizeSegment(value);
  });

  // Match the paths git prints, so "./content/a.md" is not taken for a stale
  // copy of "content/a.md".
  return { path: path.posix.normalize(resolved), missingKeys };
}

export interface PlannedPagePath {
  filePath: string;
  pageId: string;
  title: string | null;
  dbName: string;
}

/**
 * Fail when two different pages resolve to the same output file.
 *
 * Writing both would leave one file holding only the last page, while the
 * Action reported both as written. Call this before writing anything so a
 * collision changes no files.
 */
export function assertNoPathCollisions(pages: PlannedPagePath[]): void {
  const byPath = new Map<string, PlannedPagePath[]>();
  for (const page of pages) {
    const key = path.resolve(page.filePath);
    const group = byPath.get(key);
    if (group) {
      if (!group.some((existing) => existing.pageId === page.pageId)) {
        group.push(page);
      }
    } else {
      byPath.set(key, [page]);
    }
  }

  const collisions = [...byPath.values()].filter((group) => group.length > 1);
  if (collisions.length === 0) return;

  const details = collisions
    .map((group) => {
      const pagesList = group
        .map(
          (page) =>
            `  - "${page.title ?? "(untitled)"}" (${page.pageId}) in "${page.dbName}"`
        )
        .join("\n");
      return `${group[0].filePath}:\n${pagesList}`;
    })
    .join("\n");
  throw new Error(
    `${collisions.length} output path(s) are shared by more than one page, so one page would overwrite another:\n${details}\n` +
      "Make the file_path template unique per page, for example by adding {id} or a slug property: content/{db}/{slug}.md or content/{db}/{title}-{id}.md."
  );
}
