/**
 * Runtime list of supported property types.
 * Single source of truth for both the `Properties` type and
 * runtime validation (e.g. CLI schema pull).
 */
export const PROPERTY_TYPES = [
  // boolean
  "checkbox",
  // number
  "number",
  // string
  "select",
  "title",
  "url",
  "created_by",
  "last_edited_by",
  "email",
  "phone_number",
  "rich_text",
  "status",
  "unique_id",
  "formula",
  // string (Date)
  "date",
  "created_time",
  "last_edited_time",
  // number, string (Date) or string[]
  "rollup",
  // string[]
  "multi_select",
  "files",
  "people",
  "relation",
] as const;

/** A Notion property type that a generated schema can contain. */
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export type Properties = Record<string, PropertyType>;

/** Known choice names of `select`, `status` and `multi_select` properties. */
export type PropertyOptions = Record<string, readonly string[]>;
/**
 * The shape of the schema module that `notcms pull` generates: one entry per
 * database, keyed by the name used in `nc.query`.
 *
 * @see https://docs.notcms.com/en/usage/schema-and-types
 */
export type Schema = Record<
  string,
  { id: string; properties: Properties; options?: PropertyOptions }
>;

/** The `properties` type of one database entry, such as `typeof schema.blog`. */
export type InferDatabaseProperties<T extends Schema[string]> = InferProperties<
  T["properties"],
  T extends { options: infer O extends PropertyOptions } ? O : {}
>;

/** A page with its Markdown `content`, as `get()` and `getFirst()` return. */
export type Page<T> = Prettify<{
  id: string;
  title: string;
  properties: T;
  content: string;
}>;
/** The pages that `list()` returns without `include`, so without `content`. */
export type Pages<T> = Prettify<{
  id: string;
  title: string;
  properties: T;
  // no content
}>[];

/** Utility type to map property string to their corresponding types */
export type InferProperties<
  T extends Properties,
  O extends PropertyOptions = {},
> = Prettify<MapProperties<T, O>>;
type MapProperties<T extends Properties, O extends PropertyOptions> = {
  [K in keyof T]: K extends keyof O
    ? T[K] extends "select" | "status"
      ? O[K][number] | null
      : T[K] extends "multi_select"
        ? O[K][number][] | null
        : PropertyTypeMap[T[K]]
    : PropertyTypeMap[T[K]];
};
type PropertyTypeMap = {
  // boolean
  checkbox: boolean | null;
  // number
  number: number | null;
  // string
  select: string | null;
  title: string | null;
  url: string | null;
  created_by: string | null;
  last_edited_by: string | null;
  email: string | null;
  phone_number: string | null;
  rich_text: string | null;
  status: string | null;
  unique_id: string | null;
  // Matches the formula result type; an empty result is null.
  formula: string | number | boolean | null;
  //  string (Date)
  date: string | null;
  created_time: string | null;
  last_edited_time: string | null;
  // number, date string, or the rolled-up values as strings
  rollup: string | number | string[] | null;
  //  string[]
  multi_select: string[] | null;
  files: string[] | null;
  people: string[] | null;
  relation: string[] | null;
};
/** Make the hover overlay more readable */
type Prettify<T> = {
  [K in keyof T]: T[K];
} & unknown;
