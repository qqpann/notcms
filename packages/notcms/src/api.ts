import { getEnv } from "./utils/env";

/**
 * Internal helpers for calling the NotCMS API. The SDK client and the CLI
 * both use them, so the API host, URL building and authentication header are
 * defined once. Not exported from the package entry point.
 */

const DEFAULT_API_HOST = "https://api.notcms.com/v1";

/**
 * The API base URL: `NOTCMS_API_HOST`, or the production API.
 * Read on each call, so a value set after the module loads is used.
 */
export function getApiHost(): string {
  return getEnv("NOTCMS_API_HOST") ?? DEFAULT_API_HOST;
}

/**
 * Build an API URL from path segments under the API host.
 *
 * Each segment is encoded as a single path segment. IDs often come from a
 * route parameter such as a slug, so without this an ID that contains "/",
 * "?" or "#" would request a different path or add query parameters.
 *
 * Throws a TypeError when the API host is not a valid URL.
 */
export function apiUrl(...segments: string[]): URL {
  const url = new URL(getApiHost());
  url.pathname = [
    url.pathname.replace(/\/+$/, ""),
    ...segments.map(encodeURIComponent),
  ].join("/");
  url.search = "";
  url.hash = "";
  return url;
}

export const apiRoutes = {
  pages: (wsId: string, dbId: string): URL =>
    apiUrl("ws", wsId, "db", dbId, "pages"),
  page: (wsId: string, dbId: string, pageId: string): URL =>
    apiUrl("ws", wsId, "db", dbId, "pages", pageId),
  schema: (wsId: string): URL => {
    const url = apiUrl("ws", wsId, "schema");
    url.searchParams.set("include", "options,relations");
    return url;
  },
  cliDeviceAuthorization: (): URL => apiUrl("cli", "device", "authorization"),
  cliDeviceToken: (): URL => apiUrl("cli", "device", "token"),
};

export interface ApiRequestInit {
  method: "GET" | "POST";
  /** Sent as `Authorization: Bearer <secretKey>` when set. */
  secretKey?: string;
  /** Defaults to `application/json`. */
  contentType?: string;
  body?: BodyInit;
  signal?: AbortSignal;
}

/** Send a request to the API. Rejects only when no HTTP response arrives. */
export function apiFetch(
  url: string | URL,
  { method, secretKey, contentType, body, signal }: ApiRequestInit
): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": contentType ?? "application/json",
  };
  if (secretKey !== undefined) {
    headers.Authorization = `Bearer ${secretKey}`;
  }
  return fetch(url.toString(), { method, headers, body, signal });
}

/** The JSON body of a successful content API response. */
export type ApiBody<T> = {
  data: T;
  /** Sent by page lists requested with `limit`. */
  nextCursor?: string | null;
  /**
   * Sent for requests with `expand`: for each expanded property, the related
   * pages, each page once and in no particular order.
   */
  related?: Record<string, { id: string }[]>;
};

/**
 * Read the body of a successful content API response. Throws with the status
 * and response body when the response is not OK.
 */
export async function readApiBody<T>(response: Response): Promise<ApiBody<T>> {
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Failed to fetch data. [${response.status} ${response.statusText}]: ${errorText}`
    );
  }
  return (await response.json()) as ApiBody<T>;
}
