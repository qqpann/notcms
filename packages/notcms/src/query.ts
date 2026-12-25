import type {
  ExpandableRelation,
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

export type ListOptions<TDatabase extends Schema[string]> = {
  where?: Where<TDatabase>;
  sort?: Sort<TDatabase>;
};

/** Extra fields that `list()` can include in each page. */
export type ListInclude = "content";

type IncludeOption<TInclude extends readonly ListInclude[]> = {
  /** Include each page's Markdown `content`, as `get()` and `getFirst()` do. */
  include?: TInclude;
};

/** Selects the relations to return as pages instead of page IDs. */
export type ExpandOption<
  TDatabase extends Schema[string],
  TExpand extends readonly ExpandableRelation<TDatabase>[] = [],
> = {
  /**
   * Relation properties to return as the related pages instead of their IDs,
   * in the same request. The related pages have their `id`, `title` and
   * `properties`; their own relations stay IDs.
   */
  expand?: TExpand;
};

/**
 * Options for `list()`: `ListOptions` plus fields to include in each page,
 * relations to expand and how many pages to fetch.
 */
export type ListPagesOptions<
  TDatabase extends Schema[string],
  TInclude extends readonly ListInclude[] = readonly ListInclude[],
  TExpand extends readonly ExpandableRelation<TDatabase>[] = [],
> = ListOptions<TDatabase> &
  IncludeOption<TInclude> &
  ExpandOption<TDatabase, TExpand> & {
    /**
     * Return at most this many pages, counted after `where` and `sort`.
     * Without it, `list()` returns every matching page.
     */
    limit?: number;
    /**
     * Fetch the pages in several requests of at most this many pages each,
     * instead of one request. The result is the same. Use it when the pages
     * are too large for one response, for example with their content.
     */
    batchSize?: number;
  };

/** Options for `paginate()`. */
export type PaginateOptions<
  TDatabase extends Schema[string],
  TInclude extends readonly ListInclude[] = readonly ListInclude[],
  TExpand extends readonly ExpandableRelation<TDatabase>[] = [],
> = ListOptions<TDatabase> &
  IncludeOption<TInclude> &
  ExpandOption<TDatabase, TExpand> & {
    /** Return at most this many pages per call. Defaults to 100. */
    limit?: number;
    /**
     * `nextCursor` from the previous call. Omit it, or pass `null`, to start
     * from the first page.
     */
    cursor?: string | null;
  };

/** The result of `paginate()`. */
export type PageBatch<TPages> = {
  pages: TPages;
  /** Pass it as `cursor` to get the next pages. `null` after the last page. */
  nextCursor: string | null;
};
