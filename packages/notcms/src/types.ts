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

export type PropertyType = (typeof PROPERTY_TYPES)[number];

export type Properties = Record<string, PropertyType>;

export type PropertyOptions = Record<string, readonly string[]>;
/** For each relation property, the ID of the database its pages belong to. */
export type PropertyRelations = Record<string, string>;
export type Schema = Record<
  string,
  {
    id: string;
    properties: Properties;
    options?: PropertyOptions;
    /**
     * Only relations to databases in the same workspace schema are listed.
     * These are the ones that `expand` accepts.
     */
    relations?: PropertyRelations;
  }
>;

export type InferDatabaseProperties<T extends Schema[string]> = InferProperties<
  T["properties"],
  T extends { options: infer O extends PropertyOptions } ? O : {}
>;

/** The relation properties of a database whose related pages can be fetched. */
export type ExpandableRelation<TDatabase extends Schema[string]> =
  TDatabase extends { relations: infer R extends PropertyRelations }
    ? Extract<keyof R, string>
    : never;

type DatabaseWithId<TSchema extends Schema, TId> = {
  [K in keyof TSchema]: TSchema[K]["id"] extends TId ? TSchema[K] : never;
}[keyof TSchema];

/**
 * The database in `TSchema` with the ID `TId`, or a database with unknown
 * properties when `TSchema` leaves it out.
 */
type RelatedDatabase<TSchema extends Schema, TId> = [
  DatabaseWithId<TSchema, TId>,
] extends [never]
  ? Schema[string]
  : DatabaseWithId<TSchema, TId>;

/** The pages that the relation property `TProperty` points to. */
type RelatedPages<
  TSchema extends Schema,
  TDatabase extends Schema[string],
  TProperty,
> = TDatabase extends { relations: infer R extends PropertyRelations }
  ? TProperty extends keyof R
    ? Pages<InferDatabaseProperties<RelatedDatabase<TSchema, R[TProperty]>>>
    : never
  : never;

/**
 * The properties of a page whose relations in `TExpand` are replaced with the
 * related pages.
 */
export type InferExpandedProperties<
  TSchema extends Schema,
  TDatabase extends Schema[string],
  TExpand extends string,
> = [TExpand] extends [never]
  ? InferDatabaseProperties<TDatabase>
  : Prettify<{
      [K in keyof InferDatabaseProperties<TDatabase>]: K extends TExpand
        ? RelatedPages<TSchema, TDatabase, K> | null
        : InferDatabaseProperties<TDatabase>[K];
    }>;

export type Page<T> = Prettify<{
  id: string;
  title: string;
  properties: T;
  content: string;
}>;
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
