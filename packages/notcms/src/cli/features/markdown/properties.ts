import {
  dateValue,
  imagesValue,
  multiSelectValue,
  type PageProperties,
  type PropertyType,
  selectValue,
  textValue,
} from "../notion-import/properties.js";
import type { FrontMatter } from "./source.js";

/** Front matter that the import maps to properties of its own. */
const RESERVED = new Set(["title", "slug", "draft", "source_path"]);
const LIST_NAMES = new Set(["tags", "categories", "keywords", "topics"]);
const SELECT_NAMES = new Set([
  "author",
  "category",
  "lang",
  "language",
  "layout",
  "locale",
  "series",
  "status",
  "type",
]);
/** Compared without `-` and `_`, so `cover_image` and `coverImage` match. */
const IMAGE_NAMES = new Set([
  "banner",
  "cover",
  "coverimage",
  "eyecatch",
  "featuredimage",
  "hero",
  "heroimage",
  "image",
  "images",
  "ogimage",
  "thumbnail",
]);

export type Column = {
  /** Name of the Notion property. */
  name: string;
  /** Lowercase name of the front matter field. */
  field: string;
  type: PropertyType;
};

/** Find a field regardless of case. */
export function getField(frontMatter: FrontMatter, field: string): unknown {
  const key = Object.keys(frontMatter).find(
    (name) => name.toLowerCase() === field
  );
  return key === undefined ? undefined : frontMatter[key];
}

/** Convert common date formats to ISO 8601, or return null. */
export function toIsoDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  const named = /^[A-Z][a-z]{2,8}\.? \d{1,2},? \d{4}$/.test(text);
  if (named) {
    const time = Date.parse(`${text} UTC`);
    return Number.isNaN(time)
      ? null
      : new Date(time).toISOString().slice(0, 10);
  }
  const match = text.match(
    /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/
  );
  if (!match) return null;
  const [, year, , month, day, hour, minute, second = "00", zone = ""] = match;
  const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  // Reject days such as 2024-02-31, which Date.parse moves to the next month.
  const midnight = new Date(`${date}T00:00:00Z`);
  if (
    Number.isNaN(midnight.getTime()) ||
    midnight.toISOString().slice(0, 10) !== date
  ) {
    return null;
  }
  if (hour === undefined) return date;
  const offset = zone.replace(/^([+-]\d{2})(\d{2})$/, "$1:$2") || "Z";
  const dateTime = `${date}T${hour.padStart(2, "0")}:${minute}:${second}${offset}`;
  return Number.isNaN(Date.parse(dateTime)) ? null : dateTime;
}

/** Reduce a value to scalars. Return null when it has other nested data. */
function toScalars(
  value: unknown,
  objectKeys: string[]
): (string | number | boolean)[] | null {
  if (value === null || value === undefined || value === "") return [];
  if (Array.isArray(value)) {
    const items = value.map((item) => toScalars(item, objectKeys));
    return items.includes(null) ? null : items.flatMap((item) => item ?? []);
  }
  if (typeof value === "object") {
    // For example `authors: [{ name }]` and `image: { src, alt }`.
    const key = objectKeys.find(
      (name) => typeof (value as FrontMatter)[name] === "string"
    );
    return key ? [String((value as FrontMatter)[key])] : null;
  }
  return typeof value === "bigint"
    ? [String(value)]
    : [value as string | number | boolean];
}

function isImageField(field: string): boolean {
  return IMAGE_NAMES.has(field.replace(/[-_]/g, ""));
}

function scalarsOf(field: string, value: unknown) {
  return toScalars(
    value,
    isImageField(field) ? ["src", "url", "path"] : ["name"]
  );
}

function inferType(field: string, values: unknown[]): PropertyType | null {
  const scalars = values.map((value) => scalarsOf(field, value));
  if (scalars.includes(null)) return null;
  const all = scalars.flatMap((items) => items ?? []);
  if (
    isImageField(field) &&
    all.every(
      (item) =>
        /^https?:\/\//.test(String(item)) ||
        /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i.test(String(item))
    )
  ) {
    return "files";
  }
  if (LIST_NAMES.has(field) || values.some(Array.isArray)) {
    return "multi_select";
  }
  if (all.every((item) => typeof item === "boolean")) return "checkbox";
  if (all.every((item) => typeof item === "number")) return "number";
  if (all.every((item) => toIsoDate(item) !== null)) return "date";
  if (
    SELECT_NAMES.has(field) &&
    all.every((item) => String(item).length <= 100)
  ) {
    return "select";
  }
  return "rich_text";
}

/** Choose one Notion property type for each field, from all files. */
export function inferColumns(files: FrontMatter[]): {
  columns: Column[];
  /** Fields whose nested data does not fit a Notion property. */
  skipped: string[];
} {
  const fields = new Map<string, { name: string; values: unknown[] }>();
  for (const frontMatter of files) {
    for (const [name, value] of Object.entries(frontMatter)) {
      const field = name.toLowerCase();
      if (RESERVED.has(field) || value === null || value === "") continue;
      const entry = fields.get(field) ?? { name, values: [] };
      entry.values.push(value);
      fields.set(field, entry);
    }
  }

  const columns: Column[] = [];
  const skipped: string[] = [];
  for (const [field, { name, values }] of fields) {
    const type = inferType(field, values);
    if (field === "published") {
      // The checkbox `published` always exists. Some sites use the name for
      // the date instead.
      if (type === "date" && !fields.has("published_at")) {
        columns.push({ name: "published_at", field, type });
      } else if (type !== "checkbox") {
        skipped.push(name);
      }
    } else if (type) {
      columns.push({ name, field, type });
    } else {
      skipped.push(name);
    }
  }
  return { columns, skipped };
}

/** Whether a post was public. Posts count as public unless marked otherwise. */
export function isPublished(
  frontMatter: FrontMatter,
  sourcePath: string
): boolean {
  return !(
    getField(frontMatter, "published") === false ||
    getField(frontMatter, "draft") === true ||
    /^draft$/i.test(String(getField(frontMatter, "status") ?? "")) ||
    // Jekyll keeps drafts in this directory.
    sourcePath.split("/").includes("_drafts")
  );
}

/** Image sources in the front matter, by field. */
export function imageSources(
  frontMatter: FrontMatter,
  columns: Column[]
): Map<string, string[]> {
  return new Map(
    columns
      .filter(({ type }) => type === "files")
      .map(({ field }) => [
        field,
        (scalarsOf(field, getField(frontMatter, field)) ?? []).map(String),
      ])
  );
}

export function toProperties(
  frontMatter: FrontMatter,
  columns: Column[],
  images: Map<string, string[]>,
  uploads: Map<string, string>
): PageProperties {
  return Object.fromEntries(
    columns.map(({ field, name, type }) => {
      const scalars = scalarsOf(field, getField(frontMatter, field)) ?? [];
      const [first] = scalars;
      switch (type) {
        case "files":
          return [name, imagesValue(images.get(field) ?? [], name, uploads)];
        case "checkbox":
          return [name, { checkbox: first === true }];
        case "number":
          return [name, { number: typeof first === "number" ? first : null }];
        case "date":
          return [name, dateValue(toIsoDate(first))];
        case "select":
          return [name, selectValue(String(first ?? ""))];
        case "multi_select":
          return [name, multiSelectValue(toNames(field, scalars))];
        default:
          return [name, textValue(scalars.join(", "))];
      }
    })
  );
}

/** Some sites write `tags: a, b` in place of a list. */
function toNames(
  field: string,
  scalars: (string | number | boolean)[]
): string[] {
  const names = scalars.map(String);
  return names.length === 1 && LIST_NAMES.has(field)
    ? names[0].split(",")
    : names;
}
