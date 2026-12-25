import { NotCMSError } from "../src/api";
import { Client } from "../src/client";
import { schema } from "./sample-schema";

const HOST = "https://api.notcms.com/v1";

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

describe("Client constructor", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("throws when secretKey is not provided", () => {
    vi.stubEnv("NOTCMS_SECRET_KEY", undefined);
    vi.stubEnv("NOTCMS_WORKSPACE_ID", "ws_1");

    expect(() => new Client({ schema })).toThrow(
      /secretKey is required\. Set the NOTCMS_SECRET_KEY environment variable/
    );
  });

  it("throws when workspaceId is not provided", () => {
    vi.stubEnv("NOTCMS_SECRET_KEY", "sk_1");
    vi.stubEnv("NOTCMS_WORKSPACE_ID", undefined);

    expect(() => new Client({ schema })).toThrow(
      /workspaceId is required\. Set the NOTCMS_WORKSPACE_ID environment variable/
    );
  });

  it("throws when schema is not provided", () => {
    vi.stubEnv("NOTCMS_SECRET_KEY", "sk_1");
    vi.stubEnv("NOTCMS_WORKSPACE_ID", "ws_1");

    expect(() => new Client<typeof schema>()).toThrow(/schema is required/);
  });

  it("reads credentials from environment variables and builds query handlers", () => {
    vi.stubEnv("NOTCMS_SECRET_KEY", "sk_env");
    vi.stubEnv("NOTCMS_WORKSPACE_ID", "ws_env");

    const nc = new Client({ schema });

    expect(Object.keys(nc.query)).toEqual(Object.keys(schema));
  });
});

describe("DatabaseHandler", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function createClient() {
    return new Client({
      secretKey: "sk_test",
      workspaceId: "ws_test",
      schema,
    });
  }

  it("lists pages with a bearer authorization header", async () => {
    const pages = [{ id: "p1", title: "Hello", properties: {} }];
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: pages }));
    vi.stubGlobal("fetch", fetchMock);

    const [data, error, response] = await createClient().query.abc.list();

    expect(fetchMock).toHaveBeenCalledWith(`${HOST}/ws/ws_test/db/abc/pages`, {
      method: "GET",
      headers: {
        Authorization: "Bearer sk_test",
        "Content-Type": "application/json",
      },
    });
    expect(error).toBeNull();
    expect(data).toEqual(pages);
    expect(response?.status).toBe(200);
  });

  it("includes content in list results only when requested", async () => {
    const pages = [
      { id: "p1", title: "One", properties: {}, content: "# One" },
      { id: "p2", title: "Two", properties: {}, content: "# Two" },
    ];
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: pages }));
    vi.stubGlobal("fetch", fetchMock);

    const [data, error] = await createClient().query.abc.list({
      where: { id: { in: ["p1", "p2"] } },
      include: ["content"],
    });
    await createClient().query.abc.list({ include: [] });

    const withContent = new URL(fetchMock.mock.calls[0][0]);
    expect(withContent.searchParams.get("include")).toBe("content");
    expect(withContent.searchParams.has("limit")).toBe(false);
    expect(
      JSON.parse(withContent.searchParams.get("filter") ?? "null")
    ).toEqual({ id: { in: ["p1", "p2"] } });
    expect(
      new URL(fetchMock.mock.calls[1][0]).searchParams.has("include")
    ).toBe(false);
    expect(error).toBeNull();
    expect(data?.map((page) => page.content)).toEqual(["# One", "# Two"]);
  });

  it("encodes filters, dates and one sort key as JSON query parameters", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const [data, error] = await createClient().query.abc.list({
      where: {
        slug: 'a&b "quoted"',
        publishedAt: { on_or_before: new Date("2026-10-11T00:00:00Z") },
      },
      sort: { publishedAt: "desc" },
    });
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe("/v1/ws/ws_test/db/abc/pages");
    expect(JSON.parse(url.searchParams.get("filter") ?? "null")).toEqual({
      slug: 'a&b "quoted"',
      publishedAt: { on_or_before: "2026-10-11T00:00:00.000Z" },
    });
    expect(JSON.parse(url.searchParams.get("sort") ?? "null")).toEqual({
      publishedAt: "desc",
    });
    expect(data).toEqual([]);
    expect(error).toBeNull();
  });

  it("encodes workspace, database and page IDs as single path segments", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ data: { id: "p1" } }));
    vi.stubGlobal("fetch", fetchMock);

    await new Client({
      secretKey: "sk_test",
      workspaceId: "ws/test",
      schema,
    }).query.abc.get("../schema?include=options#x");

    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe(
      "/v1/ws/ws%2Ftest/db/abc/pages/..%2Fschema%3Finclude%3Doptions%23x"
    );
    expect(url.search).toBe("");
    expect(url.hash).toBe("");
  });

  it("returns an error tuple when the API host is invalid", async () => {
    vi.stubEnv("NOTCMS_API_HOST", "not a URL");
    vi.resetModules();
    const { Client: InvalidHostClient } = await import("../src/client");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const [data, error, response] = await new InvalidHostClient({
      secretKey: "sk_test",
      workspaceId: "ws_test",
      schema,
    }).query.abc.list();

    expect(data).toBeUndefined();
    expect(error).toBeInstanceOf(TypeError);
    expect(response).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns an error tuple when serializing a query fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const date = new Date("2026-10-11T00:00:00Z");
    const serializationError = new Error("Cannot serialize date");
    vi.spyOn(date, "toJSON").mockImplementation(() => {
      throw serializationError;
    });

    const [data, error, response] = await createClient().query.abc.list({
      where: { publishedAt: { before: date } },
    });

    expect(data).toBeUndefined();
    expect(error).toBe(serializationError);
    expect(response).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a NotCMSError with the status and parsed JSON body", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: "not_found" },
            { status: 404, statusText: "Not Found" }
          )
        )
    );

    const [data, error] = await createClient().query.abc.get("missing");

    expect(data).toBeUndefined();
    expect(error).toBeInstanceOf(NotCMSError);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: "NotCMSError",
      status: 404,
      statusText: "Not Found",
      body: { error: "not_found" },
      message: 'Failed to fetch data. [404 Not Found]: {"error":"not_found"}',
    });
  });

  it("keeps a non-JSON error body as text", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("Bad Gateway", { status: 502 }))
    );

    const [, error] = await createClient().query.abc.list();

    expect(error).toBeInstanceOf(NotCMSError);
    expect(error).toMatchObject({ status: 502, body: "Bad Gateway" });
  });

  it("returns a plain Error when no HTTP response arrives", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const networkError = new TypeError("fetch failed");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(networkError));

    const [, error, response] = await createClient().query.abc.list();

    expect(error).toBe(networkError);
    expect(error).not.toBeInstanceOf(NotCMSError);
    expect(response).toBeUndefined();
  });

  describe("onError", () => {
    function failingFetch() {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            jsonResponse({ error: "not_found" }, { status: 404 })
          )
      );
    }

    function createClientWith(onError?: ((error: Error) => void) | null) {
      return new Client({
        secretKey: "sk_test",
        workspaceId: "ws_test",
        schema,
        onError,
      });
    }

    it("logs with console.error by default", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      failingFetch();

      const [, error] = await createClientWith().query.abc.get("missing");

      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith("Failed to fetch data:", error);
    });

    it("does not log when onError is null", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      failingFetch();

      const [data, error] =
        await createClientWith(null).query.abc.get("missing");

      expect(consoleError).not.toHaveBeenCalled();
      expect(data).toBeUndefined();
      expect(error).toBeInstanceOf(NotCMSError);
    });

    it("calls a custom handler instead of console.error", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const onError = vi.fn();
      failingFetch();

      const [, error] = await createClientWith(onError).query.abc.getFirst();

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(error);
      expect(consoleError).not.toHaveBeenCalled();
    });

    it("still returns the error tuple when the handler throws", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const handlerError = new Error("logger is down");
      failingFetch();

      const [data, error] = await createClientWith(() => {
        throw handlerError;
      }).query.abc.list();

      expect(data).toBeUndefined();
      expect(error).toBeInstanceOf(NotCMSError);
      expect(consoleError).toHaveBeenCalledWith(
        "The NotCMS onError handler threw:",
        handlerError
      );
    });
  });

  it("preserves Retry-After and returns 429 without retrying", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: "rate_limited" },
          { status: 429, headers: { "Retry-After": "60" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);
    const [data, error, response] = await createClient().query.abc.list();
    expect(data).toBeUndefined();
    expect(error).toBeInstanceOf(Error);
    expect(response?.status).toBe(429);
    expect(response?.headers.get("Retry-After")).toBe("60");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("passes ID filters to the API including an empty list", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);
    await createClient().query.abc.list({
      where: { id: { in: ["p1", "p2"] } },
    });
    await createClient().query.abc.list({ where: { id: { in: [] } } });
    expect(
      JSON.parse(
        new URL(fetchMock.mock.calls[0][0]).searchParams.get("filter") ?? "null"
      )
    ).toEqual({ id: { in: ["p1", "p2"] } });
    expect(
      JSON.parse(
        new URL(fetchMock.mock.calls[1][0]).searchParams.get("filter") ?? "null"
      )
    ).toEqual({ id: { in: [] } });
  });

  it("gets the first server-ordered match with content in one request", async () => {
    const page = {
      id: "p2",
      title: "Second",
      properties: { slug: "日本語 & more" },
      content: "# Body",
    };
    const response = jsonResponse({ data: [page] });
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);
    const [data, error, actualResponse] =
      await createClient().query.abc.getFirst({
        where: { slug: "日本語 & more" },
        sort: { publishedAt: "desc" },
      });
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(`${url.origin}${url.pathname}`).toBe(
      `${HOST}/ws/ws_test/db/abc/pages`
    );
    expect(JSON.parse(url.searchParams.get("filter") ?? "null")).toEqual({
      slug: "日本語 & more",
    });
    expect(JSON.parse(url.searchParams.get("sort") ?? "null")).toEqual({
      publishedAt: "desc",
    });
    expect(url.searchParams.get("include")).toBe("content");
    expect(url.searchParams.get("limit")).toBe("1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(data).toEqual(page);
    expect(error).toBeNull();
    expect(actualResponse).toBe(response);
  });

  it("uses only the first page when the API returns more than the limit", async () => {
    const first = { id: "p1", title: "First", properties: {}, content: "1" };
    const second = { id: "p2", title: "Second", properties: {}, content: "2" };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ data: [first, second] }))
    );
    const [data] = await createClient().query.abc.getFirst();
    expect(data).toEqual(first);
  });

  it("returns null with the list response when no match exists", async () => {
    const response = jsonResponse({ data: [] });
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);
    expect(await createClient().query.abc.getFirst()).toEqual([
      null,
      null,
      response,
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("preserves request failures instead of returning null or retrying", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = new Response("Unavailable", {
      status: 429,
      headers: { "Retry-After": "60" },
    });
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);
    const [data, error, actualResponse] =
      await createClient().query.abc.getFirst();
    expect(data).toBeUndefined();
    expect(error).toBeInstanceOf(Error);
    expect(actualResponse).toBe(response);
    expect(actualResponse?.headers.get("Retry-After")).toBe("60");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gets a single page by id", async () => {
    const page = { id: "p1", title: "Hello", properties: {} };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: page }));
    vi.stubGlobal("fetch", fetchMock);

    const [data, error] = await createClient().query.abc.get("p1");

    expect(fetchMock).toHaveBeenCalledWith(
      `${HOST}/ws/ws_test/db/abc/pages/p1`,
      expect.objectContaining({ method: "GET" })
    );
    expect(error).toBeNull();
    expect(data).toEqual(page);
  });

  it("returns an error tuple with the response on HTTP failures", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("Invalid API key", {
          status: 401,
          statusText: "Unauthorized",
        })
      )
    );

    const [data, error, response] = await createClient().query.abc.list();

    expect(data).toBeUndefined();
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toContain("401");
    expect(error?.message).toContain("Invalid API key");
    expect(response?.status).toBe(401);
  });

  it.each([
    ["an empty object", {}],
    ["data that is not an array", { data: { id: "p1" } }],
    ["data with null entries", { data: [null] }],
    ["null", null],
  ])(
    "returns an error tuple when a successful list response has %s",
    async (_label, body) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const response = jsonResponse(body);
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

      const [data, error, actualResponse] =
        await createClient().query.abc.list();

      expect(data).toBeUndefined();
      expect(error).toBeInstanceOf(Error);
      expect(error?.message).toContain("Unexpected response");
      expect(actualResponse).toBe(response);
    }
  );

  it("returns an error tuple from getFirst() when a successful response has no data", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = jsonResponse({});
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    const [data, error, actualResponse] =
      await createClient().query.abc.getFirst();

    expect(data).toBeUndefined();
    expect(error).toBeInstanceOf(Error);
    expect(actualResponse).toBe(response);
  });

  it.each([
    ["an empty object", {}],
    ["null data", { data: null }],
    ["array data", { data: [] }],
  ])(
    "returns an error tuple when a successful get response has %s",
    async (_label, body) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const response = jsonResponse(body);
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

      const [data, error, actualResponse] =
        await createClient().query.abc.get("p1");

      expect(data).toBeUndefined();
      expect(error).toBeInstanceOf(Error);
      expect(actualResponse).toBe(response);
    }
  );

  it("returns an error tuple without a response on network failures", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("fetch failed"))
    );

    const [data, error, response] = await createClient().query.abc.list();

    expect(data).toBeUndefined();
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toBe("fetch failed");
    expect(response).toBeUndefined();
  });
});
