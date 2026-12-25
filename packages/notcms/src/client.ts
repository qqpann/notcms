import { type ApiBody, apiFetch, apiRoutes, readApiBody } from "./api";
import type {
  ExpandOption,
  ListInclude,
  ListOptions,
  ListPagesOptions,
  PageBatch,
  PaginateOptions,
} from "./query";
import type {
  ExpandableRelation,
  InferDatabaseProperties,
  InferExpandedProperties,
  Page,
  Pages,
  Schema,
} from "./types";
import { getEnv } from "./utils/env";

/**
 * The tuple every query resolves to: the data on success, or the error.
 *
 * Query methods declare it as their return type so that the published
 * declaration file refers to the named property types. When the return type is
 * inferred, the declaration emitter expands those types and leaves an
 * unresolved type parameter, which turns select, status and multi_select values
 * into `any` for package users.
 */
type QueryResult<T> =
  | readonly [T, null, Response]
  | readonly [undefined, Error, Response | undefined];

/** The pages of a list request, with `content` when it is included. */
type ListedPages<
  TSchema extends Schema,
  TDatabase extends Schema[string],
  TInclude extends readonly ListInclude[],
  TExpand extends readonly string[],
> = "content" extends TInclude[number]
  ? Page<InferExpandedProperties<TSchema, TDatabase, TExpand[number]>>[]
  : Pages<InferExpandedProperties<TSchema, TDatabase, TExpand[number]>>;

const DEFAULT_BATCH_SIZE = 100;

function setExpand(url: URL, expand: readonly string[] = []) {
  if (expand.length > 0) {
    url.searchParams.set("expand", JSON.stringify(expand));
  }
}

/**
 * Replace the page IDs in the expanded relation properties with the related
 * pages from the same response. The IDs decide the order. Pages that the API
 * leaves out, because they are deleted or not synchronized, are skipped.
 */
function expandRelations<TPages>(
  pages: readonly unknown[],
  expand: readonly string[] = [],
  related: ApiBody<unknown>["related"] = {}
): TPages {
  const pagesByProperty = expand.map((property) => {
    const relatedPages = related[property];
    // Leaving the IDs in place would silently break the declared type.
    if (relatedPages === undefined) {
      throw new Error(
        `The NotCMS API response has no related pages for ${JSON.stringify(property)}.`
      );
    }
    return [
      property,
      new Map(relatedPages.map((page) => [page.id, page])),
    ] as const;
  });
  if (pagesByProperty.length === 0) return pages as TPages;

  return (pages as { properties: Record<string, unknown> | null }[]).map(
    ({ properties, ...page }) => ({
      ...page,
      properties: properties && {
        ...properties,
        ...Object.fromEntries(
          pagesByProperty.map(([property, pageById]) => {
            const ids = properties[property];
            return [
              property,
              Array.isArray(ids)
                ? ids.flatMap((id: string) => pageById.get(id) ?? [])
                : null,
            ];
          })
        ),
      },
    })
  ) as TPages;
}

class DatabaseHandler<
  TDatabase extends Schema[string],
  TSchema extends Schema = Schema,
> {
  constructor(
    private secretKey: string,
    private workspaceId: string,
    private databaseId: string
  ) {}

  /**
   * The inferred page type for this database.
   * Usage example:
   *   type Page = typeof nc.query.blog.$inferPage;
   */
  declare readonly $inferPage: Page<InferDatabaseProperties<TDatabase>>;
  declare readonly $inferPages: Pages<InferDatabaseProperties<TDatabase>>;

  // common function to fetch data
  // Reads the result from the response body. An error thrown by `read` becomes
  // the error tuple, like a failed request.
  private async fetchBody<T, TResult>(
    createUrl: () => string | URL,
    method: "GET",
    read: (body: ApiBody<T>) => TResult
  ): Promise<QueryResult<TResult>> {
    let response: Response | undefined;
    try {
      response = await apiFetch(createUrl(), {
        method,
        secretKey: this.secretKey,
      });
      const result = read(await readApiBody<T>(response));

      return [result, null, response] as const;
    } catch (error) {
      console.error("Failed to fetch data:", error);
      return [
        undefined,
        error instanceof Error ? error : Error("Unknown error"),
        response,
      ] as const;
    }
  }

  /**
   * Retrieves a list of pages from the database.
   * Pages omit `content` unless `include: ["content"]` is passed, which returns
   * each page's Markdown content in the same request. Relations are page IDs
   * unless they are listed in `expand`, which returns the related pages.
   *
   * Returns every matching page unless `limit` is passed. Pass `batchSize` to
   * fetch them in several requests; the third tuple value is then the last
   * response.
   *
   * @template TDatabase - The database schema.
   * @returns {Promise<[Pages<InferDatabaseProperties<TDatabase>>, null, Response] | [undefined, Error, Response | undefined]>}
   * - A Promise that resolves to either:
   *    - `[Pages<InferDatabaseProperties<TDatabase>>, null, Response]` on success, where:
   *      - `Pages<InferDatabaseProperties<TDatabase>>`: The retrieved pages data.
   *      - `null`: Indicates no error.
   *      - `Response`: The HTTP response object.
   *    - `[undefined, Error, Response | undefined]` on failure, where:
   *      - `undefined`: No data is returned.
   *      - `Error`: The error encountered.
   *      - `Response | undefined`: The optional HTTP response object.
   */
  list<
    const TInclude extends readonly ListInclude[] = [],
    const TExpand extends readonly ExpandableRelation<TDatabase>[] = [],
  >(
    options?: ListPagesOptions<TDatabase, TInclude, TExpand>
  ): Promise<QueryResult<ListedPages<TSchema, TDatabase, TInclude, TExpand>>> {
    if (options?.batchSize !== undefined) {
      return this.listInBatches(options, options.batchSize);
    }
    return this.fetchBody(
      () => {
        const url = this.pagesUrl(options);
        if (options?.limit !== undefined) {
          url.searchParams.set("limit", String(options.limit));
        }
        return url;
      },
      "GET",
      ({ data, related }: ApiBody<unknown[]>) =>
        expandRelations<ListedPages<TSchema, TDatabase, TInclude, TExpand>>(
          data,
          options?.expand,
          related
        )
    );
  }

  private async listInBatches<
    const TInclude extends readonly ListInclude[],
    const TExpand extends readonly ExpandableRelation<TDatabase>[],
  >(
    options: ListPagesOptions<TDatabase, TInclude, TExpand>,
    batchSize: number
  ): Promise<QueryResult<ListedPages<TSchema, TDatabase, TInclude, TExpand>>> {
    const {
      where,
      sort,
      include,
      expand,
      limit = Number.POSITIVE_INFINITY,
    } = options;
    let pages: ListedPages<TSchema, TDatabase, TInclude, TExpand>[number][] =
      [];
    let cursor: string | null = null;
    while (true) {
      const [batch, error, response]: QueryResult<
        PageBatch<ListedPages<TSchema, TDatabase, TInclude, TExpand>>
      > = await this.paginate({
        where,
        sort,
        include,
        expand,
        limit: Math.min(batchSize, limit - pages.length),
        cursor,
      });
      if (error !== null) return [undefined, error, response] as const;
      pages = pages.concat(batch.pages);
      cursor = batch.nextCursor;
      if (cursor === null || pages.length >= limit) {
        return [
          pages as ListedPages<TSchema, TDatabase, TInclude, TExpand>,
          null,
          response,
        ] as const;
      }
    }
  }

  /**
   * Retrieves one batch of the pages that `list()` returns, and where to
   * continue. Use it when the pages are read across separate calls, such as a
   * "load more" button; to read every page at once, use `list()`.
   *
   * Resolves to `{ pages, nextCursor }`. Pass `nextCursor` as `cursor`, with
   * the same options, to get the next batch, until it is `null`. Pages added
   * or removed between calls do not make the remaining pages repeat or go
   * missing.
   */
  paginate<
    const TInclude extends readonly ListInclude[] = [],
    const TExpand extends readonly ExpandableRelation<TDatabase>[] = [],
  >(
    options?: PaginateOptions<TDatabase, TInclude, TExpand>
  ): Promise<
    QueryResult<PageBatch<ListedPages<TSchema, TDatabase, TInclude, TExpand>>>
  > {
    return this.fetchBody(
      () => {
        const url = this.pagesUrl(options);
        url.searchParams.set(
          "limit",
          String(options?.limit ?? DEFAULT_BATCH_SIZE)
        );
        if (options?.cursor != null) {
          url.searchParams.set("cursor", options.cursor);
        }
        return url;
      },
      "GET",
      ({ data, nextCursor, related }: ApiBody<unknown[]>) => {
        // Treating a missing cursor as the end would silently drop pages.
        if (nextCursor === undefined) {
          throw new Error(
            "The NotCMS API response has no nextCursor, so there is no way to tell whether more pages exist."
          );
        }
        return {
          pages: expandRelations<
            ListedPages<TSchema, TDatabase, TInclude, TExpand>
          >(data, options?.expand, related),
          nextCursor,
        };
      }
    );
  }

  /**
   * Retrieve the first matching page, including content, or null when none match.
   * Uses the same filters and ordering as list() in a single request
   * (`limit=1&include=content`), so content comes from the synchronized data
   * that list() reads. Errors retain the usual error tuple and response.
   */
  getFirst<const TExpand extends readonly ExpandableRelation<TDatabase>[] = []>(
    options?: ListOptions<TDatabase> & ExpandOption<TDatabase, TExpand>
  ): Promise<
    QueryResult<Page<
      InferExpandedProperties<TSchema, TDatabase, TExpand[number]>
    > | null>
  > {
    return this.fetchBody(
      () => {
        const url = this.pagesUrl({ ...options, include: ["content"] });
        url.searchParams.set("limit", "1");
        return url;
      },
      "GET",
      ({ data, related }: ApiBody<unknown[]>) => {
        const [page = null] = expandRelations<
          Page<InferExpandedProperties<TSchema, TDatabase, TExpand[number]>>[]
        >(data, options?.expand, related);
        return page;
      }
    );
  }

  private pagesUrl(
    options?: ListOptions<TDatabase> & {
      include?: readonly ListInclude[];
      expand?: readonly string[];
    }
  ) {
    const url = apiRoutes.pages(this.workspaceId, this.databaseId);
    if (options?.where !== undefined) {
      url.searchParams.set("filter", JSON.stringify(options.where));
    }
    if (options?.sort !== undefined) {
      url.searchParams.set("sort", JSON.stringify(options.sort));
    }
    if (options?.include?.includes("content")) {
      url.searchParams.set("include", "content");
    }
    setExpand(url, options?.expand);
    return url;
  }

  /**
   * Retrieves a page from the database.
   *
   * @template TDatabase - The database schema.
   * @param {string} pageId - The ID of the page to retrieve.
   * @param options - `expand` lists the relations to return as the related
   *   pages instead of page IDs.
   * @returns {Promise<[Page<InferDatabaseProperties<TDatabase>>, null, Response] | [undefined, Error, Response | undefined]>}
   * - A Promise that resolves to either:
   *    - `[Page<InferDatabaseProperties<TDatabase>>, null, Response]` on success, where:
   *      - `Page<InferDatabaseProperties<TDatabase>>`: The retrieved page data.
   *      - `null`: Indicates no error.
   *      - `Response`: The HTTP response object.
   *    - `[undefined, Error, Response | undefined]` on failure, where:
   *      - `undefined`: No data is returned.
   *      - `Error`: The error encountered.
   *      - `Response | undefined`: The optional HTTP response object.
   */
  get<const TExpand extends readonly ExpandableRelation<TDatabase>[] = []>(
    pageId: string,
    options?: ExpandOption<TDatabase, TExpand>
  ): Promise<
    QueryResult<
      Page<InferExpandedProperties<TSchema, TDatabase, TExpand[number]>>
    >
  > {
    return this.fetchBody(
      () => {
        const url = apiRoutes.page(this.workspaceId, this.databaseId, pageId);
        setExpand(url, options?.expand);
        return url;
      },
      "GET",
      ({ data, related }: ApiBody<unknown>) =>
        expandRelations<
          [Page<InferExpandedProperties<TSchema, TDatabase, TExpand[number]>>]
        >([data], options?.expand, related)[0]
    );
  }
}

export class Client<TSchema extends Schema> {
  private secretKey: string;
  private workspaceId: string;

  query: {
    [K in keyof TSchema]: DatabaseHandler<TSchema[K], TSchema>;
  };

  constructor(options?: {
    secretKey?: string;
    workspaceId?: string;
    schema: TSchema;
  }) {
    const secretKey = options?.secretKey || getEnv("NOTCMS_SECRET_KEY");
    const workspaceId = options?.workspaceId || getEnv("NOTCMS_WORKSPACE_ID");
    // The generated schema module creates the client when it is imported, so
    // these errors often surface in a deployment that lacks the variables.
    // Name the variable to set there.
    if (!secretKey) {
      throw new Error(
        "secretKey is required. Set the NOTCMS_SECRET_KEY environment variable, or pass secretKey to new Client()."
      );
    }
    if (!workspaceId) {
      throw new Error(
        "workspaceId is required. Set the NOTCMS_WORKSPACE_ID environment variable, or pass workspaceId to new Client()."
      );
    }
    this.secretKey = secretKey;
    this.workspaceId = workspaceId;
    this.query = Object.create(null) as {
      [K in keyof TSchema]: DatabaseHandler<TSchema[K], TSchema>;
    };
    const schema = options?.schema;
    if (!schema) {
      throw new Error("schema is required.");
    }
    for (const key of Object.keys(schema)) {
      Object.defineProperty(this.query, key, {
        configurable: true,
        enumerable: true,
        value: new DatabaseHandler(
          this.secretKey,
          this.workspaceId,
          schema[key].id
        ),
        writable: true,
      });
    }
  }
}
