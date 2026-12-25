import {
  apiFetch,
  apiRoutes,
  isPageList,
  isPageObject,
  readApiData,
} from "./api";
import type { ListInclude, ListOptions, ListPagesOptions } from "./query";
import type { InferDatabaseProperties, Page, Pages, Schema } from "./types";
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

/**
 * Called with each error a query returns. The query still resolves to the
 * error tuple after the handler runs.
 */
export type ErrorHandler = (error: Error) => void;

const logError: ErrorHandler = (error) => {
  console.error("Failed to fetch data:", error);
};

class DatabaseHandler<TDatabase extends Schema[string]> {
  constructor(
    private secretKey: string,
    private workspaceId: string,
    private databaseId: string,
    private onError: ErrorHandler | null
  ) {}

  /**
   * The inferred page type for this database, including `content`.
   * Type-only: the property has no runtime value.
   *
   * @example
   * type Post = typeof nc.query.blog.$inferPage;
   */
  declare readonly $inferPage: Page<InferDatabaseProperties<TDatabase>>;
  /**
   * The inferred type of `list()` results without `include`: an array of pages
   * without `content`. Type-only: the property has no runtime value.
   *
   * @example
   * type Posts = typeof nc.query.blog.$inferPages;
   */
  declare readonly $inferPages: Pages<InferDatabaseProperties<TDatabase>>;

  // common function to fetch data
  private async fetch<T>(
    createUrl: () => string | URL,
    method: "GET",
    isExpected: (data: unknown) => boolean
  ): Promise<QueryResult<T>> {
    let response: Response | undefined;
    try {
      response = await apiFetch(createUrl(), {
        method,
        secretKey: this.secretKey,
      });
      const data = await readApiData<T>(response, isExpected);

      return [data, null, response] as const;
    } catch (caught) {
      const error = caught instanceof Error ? caught : Error("Unknown error");
      this.reportError(error);
      return [undefined, error, response] as const;
    }
  }

  // A handler that throws must not turn the error tuple into a rejection.
  private reportError(error: Error) {
    if (this.onError === null) return;
    try {
      this.onError(error);
    } catch (handlerError) {
      console.error("The NotCMS onError handler threw:", handlerError);
    }
  }

  /**
   * Retrieves a list of pages from the database.
   * Pages omit `content` unless `include: ["content"]` is passed, which returns
   * each page's Markdown content in the same request.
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
  list<const TInclude extends readonly ListInclude[] = []>(
    options?: ListPagesOptions<TDatabase, TInclude>
  ): Promise<
    QueryResult<
      "content" extends TInclude[number]
        ? Page<InferDatabaseProperties<TDatabase>>[]
        : Pages<InferDatabaseProperties<TDatabase>>
    >
  > {
    return this.fetch<
      "content" extends TInclude[number]
        ? Page<InferDatabaseProperties<TDatabase>>[]
        : Pages<InferDatabaseProperties<TDatabase>>
    >(
      () => {
        const url = this.pagesUrl(options);
        if (options?.include?.includes("content")) {
          url.searchParams.set("include", "content");
        }
        return url.toString();
      },
      "GET",
      isPageList
    );
  }

  /**
   * Retrieve the first matching page, including content, or null when none match.
   * Uses the same filters and ordering as list() in a single request
   * (`limit=1&include=content`), so content comes from the synchronized data
   * that list() reads. Errors retain the usual error tuple and response.
   */
  async getFirst(
    options?: ListOptions<TDatabase>
  ): Promise<QueryResult<Page<InferDatabaseProperties<TDatabase>> | null>> {
    const [pages, error, response] = await this.fetch<
      Page<InferDatabaseProperties<TDatabase>>[]
    >(
      () => {
        const url = this.pagesUrl(options);
        url.searchParams.set("include", "content");
        url.searchParams.set("limit", "1");
        return url.toString();
      },
      "GET",
      isPageList
    );
    if (error !== null) return [undefined, error, response] as const;
    return [pages.length > 0 ? pages[0] : null, null, response] as const;
  }

  private pagesUrl(options?: ListOptions<TDatabase>) {
    const url = apiRoutes.pages(this.workspaceId, this.databaseId);
    if (options?.where !== undefined) {
      url.searchParams.set("filter", JSON.stringify(options.where));
    }
    if (options?.sort !== undefined) {
      url.searchParams.set("sort", JSON.stringify(options.sort));
    }
    return url;
  }

  /**
   * Retrieves a page from the database.
   *
   * @template TDatabase - The database schema.
   * @param {string} pageId - The ID of the page to retrieve.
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
  get(
    pageId: string
  ): Promise<QueryResult<Page<InferDatabaseProperties<TDatabase>>>> {
    return this.fetch<Page<InferDatabaseProperties<TDatabase>>>(
      () => apiRoutes.page(this.workspaceId, this.databaseId, pageId),
      "GET",
      isPageObject
    );
  }
}

/**
 * Typed client for the NotCMS content API.
 *
 * `notcms pull` generates a schema module that creates the client for you, so
 * most projects import `nc` from that module instead of calling this
 * constructor. Use the client only on the server or at build time: the secret
 * key must not reach browser code.
 *
 * @example
 * import { Client } from "notcms";
 * import { schema } from "./notcms/schema";
 *
 * const nc = new Client({ schema });
 * const [posts, error] = await nc.query.blog.list();
 *
 * @see https://docs.notcms.com/en/usage/initializing-client
 */
export class Client<TSchema extends Schema> {
  private secretKey: string;
  private workspaceId: string;

  /**
   * One query handler per database in the schema, keyed by the schema's
   * database names, such as `nc.query.blog.list()`.
   */
  query: {
    [K in keyof TSchema]: DatabaseHandler<TSchema[K]>;
  };

  /**
   * @param options.schema - The schema generated by `notcms pull`. Required.
   * @param options.secretKey - Defaults to the `NOTCMS_SECRET_KEY` environment
   *   variable.
   * @param options.workspaceId - Defaults to the `NOTCMS_WORKSPACE_ID`
   *   environment variable.
   * @throws {Error} When the secret key, workspace ID or schema is missing.
   */
  constructor(options?: {
    secretKey?: string;
    workspaceId?: string;
    schema: TSchema;
    /**
     * Called with each error a query returns. Defaults to logging with
     * `console.error`. Pass `null` to turn the logging off, or a function to
     * send errors to your own logger. A query that fails returns
     * `NotCMSError` (with `status` and `body`) for an HTTP error response.
     */
    onError?: ErrorHandler | null;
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
      [K in keyof TSchema]: DatabaseHandler<TSchema[K]>;
    };
    const onError = options?.onError === undefined ? logError : options.onError;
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
          schema[key].id,
          onError
        ),
        writable: true,
      });
    }
  }
}
