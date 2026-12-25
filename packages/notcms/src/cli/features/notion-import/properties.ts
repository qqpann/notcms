import type {
  CreatePageParameters,
  PageObjectResponse,
} from "@notionhq/client/build/src/api-endpoints";
import { MAX_ARRAY_LENGTH, splitText, toRichText } from "./html.js";

export type PageProperties = NonNullable<CreatePageParameters["properties"]>;
export type PageValues = PageObjectResponse["properties"];

export type PropertyType =
  | "title"
  | "rich_text"
  | "checkbox"
  | "date"
  | "select"
  | "multi_select"
  | "files"
  | "url"
  | "number";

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

export const titleValue = (value: string) => ({
  title: toRichText(value).slice(0, MAX_ARRAY_LENGTH),
});
export const textValue = (value: string) => ({
  rich_text: toRichText(value).slice(0, MAX_ARRAY_LENGTH),
});
export const dateValue = (value: string | null) => ({
  date: value ? { start: value } : null,
});
export const selectValue = (value: string) => ({
  select: toOptions([value])[0] ?? null,
});
export const multiSelectValue = (values: string[]) => ({
  multi_select: toOptions(values),
});

/** Use the uploaded copies of the images, or link to those without one. */
export const imagesValue = (
  urls: string[],
  name: string,
  uploads: Map<string, string>
) => ({
  files: urls.map((url) => {
    const id = uploads.get(url);
    return id
      ? { file_upload: { id } }
      : {
          name: splitText(name || "image")[0].slice(0, 100),
          external: { url },
        };
  }),
});
