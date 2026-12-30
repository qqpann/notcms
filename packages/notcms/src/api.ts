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
    url.searchParams.set("include", "options");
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

/**
 * The error a query returns when the API answers with a non-2xx status.
 *
 * It extends `Error` and keeps the message format of earlier versions, so code
 * that only reads `error.message` keeps working. Failures without an HTTP
 * response, such as a network error, stay plain `Error`s.
 */
export class NotCMSError extends Error {
  /** The HTTP status code of the response, such as 404 or 429. */
  readonly status: number;
  /** The HTTP status text of the response. */
  readonly statusText: string;
  /**
   * The response body: the parsed value when the body is JSON, such as
   * `{ error: "rate_limited" }`, otherwise the body text.
   */
  readonly body: unknown;

  constructor(
    message: string,
    details: { status: number; statusText: string; body: unknown }
  ) {
    super(message);
    this.name = "NotCMSError";
    this.status = details.status;
    this.statusText = details.statusText;
    this.body = details.body;
  }
}

function parseErrorBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Read the `data` field of a successful content API response. Throws a
 * `NotCMSError` with the status and response body when the response is not OK.
 *
 * `isExpected` checks the shape of `data`. A 2xx response whose body has no
 * `data` field, or whose `data` has the wrong shape, throws a plain `Error`,
 * so callers that return an error tuple report it instead of returning
 * `undefined` (or a value of the wrong type) as a success.
 */
export async function readApiData<T>(
  response: Response,
  isExpected: (data: unknown) => boolean
): Promise<T> {
  if (!response.ok) {
    const errorText = await response.text();
    throw new NotCMSError(
      `Failed to fetch data. [${response.status} ${response.statusText}]: ${errorText}`,
      {
        status: response.status,
        statusText: response.statusText,
        body: parseErrorBody(errorText),
      }
    );
  }
  const body: unknown = await response.json();
  const data =
    typeof body === "object" && body !== null && "data" in body
      ? body.data
      : undefined;
  if (!isExpected(data)) {
    throw new Error(
      `Unexpected response from the NotCMS API. [${response.status} ${response.statusText}]: the response body has no valid "data" field.`
    );
  }
  return data as T;
}

/** `data` of a page list response: an array of pages. */
export function isPageList(data: unknown): boolean {
  return Array.isArray(data) && data.every(isPageObject);
}

/** `data` of a single page response: a page object. */
export function isPageObject(data: unknown): boolean {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
