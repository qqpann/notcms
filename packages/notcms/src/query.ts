import type {
  InferDatabaseProperties,
  Properties,
  PropertyType,
  Schema,
} from "./types";

type AtLeastOne<T> = { [K in keyof T]: Pick<T, K> & Partial<T> }[keyof T];
type EmptyCondition = { is_empty: true } | { is_not_empty: true };
type Equality<T> = T | AtLeastOne<{ equals: T; not_equals: T }>;
type DateCondition = AtLeastOne<{
  before: string | Date;
  after: string | Date;
  on_or_before: string | Date;
  on_or_after: string | Date;
}>;
type Condition<TType extends PropertyType, TValue> =
  | EmptyCondition
  | (TType extends "date" | "created_time" | "last_edited_time"
      ? DateCondition
      : TType extends "multi_select"
        ? { contains: TValue extends readonly (infer E)[] ? E : never }
        : TType extends "files" | "people" | "relation" | "rollup"
          ? never
          : Equality<TValue>);

type PageIdCondition = { in: readonly string[] } & Partial<
  Record<
    | "equals"
    | "not_equals"
    | "is_empty"
    | "is_not_empty"
    | "contains"
    | "before"
    | "after"
    | "on_or_before"
    | "on_or_after",
    never
  >
>;
type WithoutIdIn<T> = T extends object ? T & { in?: never } : T;

/** Conditions on different properties are combined with AND. */
export type Where<TDatabase extends Schema[string]> = {
  [K in keyof TDatabase["properties"] | "id"]?:
    | (K extends "id" ? PageIdCondition : never)
    | (K extends keyof TDatabase["properties"]
        ? WithoutIdIn<
            Condition<
              TDatabase["properties"][K],
              NonNullable<InferDatabaseProperties<TDatabase>[K]>
            >
          >
        : never);
};

type SortableKeys<T extends Properties> = {
  [K in keyof T]: T[K] extends "multi_select" | "files" | "people" | "relation"
    ? never
    : K;
}[keyof T];

/** Exactly one scalar property; empty values always sort last. */
export type Sort<TDatabase extends Schema[string]> = {
  [K in SortableKeys<TDatabase["properties"]>]: { [P in K]: "asc" | "desc" } & {
    [P in Exclude<keyof TDatabase["properties"], K>]?: never;
  };
}[SortableKeys<TDatabase["properties"]>];

/**
 * Options for `getFirst()`, and the filter and sort options of `list()`.
 *
 * @see https://docs.notcms.com/en/usage/list#filter-and-sort
 */
export type ListOptions<TDatabase extends Schema[string]> = {
  /** Conditions that every returned page matches. */
  where?: Where<TDatabase>;
  /** One property to sort by. Without it, pages are in registration order. */
  sort?: Sort<TDatabase>;
};

/** Extra fields that `list()` can include in each page. */
export type ListInclude = "content";

/** Options for `list()`: `ListOptions` plus fields to include in each page. */
export type ListPagesOptions<
  TDatabase extends Schema[string],
  TInclude extends readonly ListInclude[] = readonly ListInclude[],
> = ListOptions<TDatabase> & {
  /** Include each page's Markdown `content`, as `get()` and `getFirst()` do. */
  include?: TInclude;
};
