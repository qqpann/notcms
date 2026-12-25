import { Client } from "../src/client";
import type { Schema } from "../src/types";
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

  it("limits a list to the first pages in one request", async () => {
    const response = jsonResponse({ data: [page("p1")], nextCursor: "c1" });
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);

    expect(await createClient().query.abc.list({ limit: 1 })).toEqual([
      [page("p1")],
      null,
      response,
    ]);
    expect(requestedParams(fetchMock)).toEqual([{ limit: "1" }]);
  });

  it("paginates with the returned cursor and the same query", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ data: [page("p1")], nextCursor: "c1" })
      )
      .mockResolvedValueOnce(
        jsonResponse({ data: [page("p2")], nextCursor: null })
      );
    vi.stubGlobal("fetch", fetchMock);
    const { abc } = createClient().query;
    const query = {
      where: { slug: "a" },
      sort: { publishedAt: "desc" },
      include: ["content"],
      limit: 1,
    } as const;

    const [first] = await abc.paginate(query);
    expect(first).toEqual({ pages: [page("p1")], nextCursor: "c1" });
    const [second] = await abc.paginate({
      ...query,
      cursor: first?.nextCursor,
    });
    expect(second).toEqual({ pages: [page("p2")], nextCursor: null });

    const params = {
      filter: '{"slug":"a"}',
      sort: '{"publishedAt":"desc"}',
      include: "content",
      limit: "1",
    };
    expect(requestedParams(fetchMock)).toEqual([
      params,
      { ...params, cursor: "c1" },
    ]);
  });

  it("starts from the first page and reads 100 pages by default when paginating", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ data: [], nextCursor: null })
    );
    vi.stubGlobal("fetch", fetchMock);
    await createClient().query.abc.paginate();
    await createClient().query.abc.paginate({ cursor: null });
    expect(requestedParams(fetchMock)).toEqual([
      { limit: "100" },
      { limit: "100" },
    ]);
  });

  it("returns an error instead of ending early when the API sends no cursor", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = jsonResponse({ data: [page("p1")] });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    const [data, error, actualResponse] =
      await createClient().query.abc.paginate();
    expect(data).toBeUndefined();
    expect(error?.message).toMatch(/has no nextCursor/);
    expect(actualResponse).toBe(response);
  });

  describe("list in batches", () => {
    /** An API with pages p1 to p5 whose cursor is the index to continue from. */
    function stubPagedApi() {
      const ids = ["p1", "p2", "p3", "p4", "p5"];
      const fetchMock = vi.fn(async (input: string) => {
        const params = new URL(input).searchParams;
        const start = Number(params.get("cursor") ?? 0);
        const end = start + Number(params.get("limit"));
        return jsonResponse({
          data: ids.slice(start, end).map(page),
          nextCursor: end < ids.length ? String(end) : null,
        });
      });
      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    }

    it("returns every page in order from several requests", async () => {
      const fetchMock = stubPagedApi();
      const [pages, error, response] = await createClient().query.abc.list({
        include: ["content"],
        batchSize: 2,
      });

      expect(pages?.map(({ id }) => id)).toEqual([
        "p1",
        "p2",
        "p3",
        "p4",
        "p5",
      ]);
      expect(error).toBeNull();
      expect(response).toBe(await fetchMock.mock.results[2].value);
      expect(requestedParams(fetchMock)).toEqual([
        { include: "content", limit: "2" },
        { include: "content", limit: "2", cursor: "2" },
        { include: "content", limit: "2", cursor: "4" },
      ]);
    });

    it("stops at the limit without requesting more pages than needed", async () => {
      const fetchMock = stubPagedApi();
      const [pages] = await createClient().query.abc.list({
        limit: 3,
        batchSize: 2,
      });

      expect(pages?.map(({ id }) => id)).toEqual(["p1", "p2", "p3"]);
      expect(requestedParams(fetchMock)).toEqual([
        { limit: "2" },
        { limit: "1", cursor: "2" },
      ]);
    });

    it("returns the failed response instead of a partial list", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const failed = new Response("Unavailable", { status: 503 });
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(
            jsonResponse({ data: [page("p1")], nextCursor: "c1" })
          )
          .mockResolvedValueOnce(failed)
      );
      const [pages, error, response] = await createClient().query.abc.list({
        batchSize: 1,
      });

      expect(pages).toBeUndefined();
      expect(error?.message).toContain("503");
      expect(response).toBe(failed);
    });
  });

  describe("expanding relations", () => {
    const relationSchema = {
      blog: {
        id: "blog",
        properties: { writers: "relation", tags: "multi_select" },
        relations: { writers: "people" },
      },
      people: {
        id: "people",
        properties: { name: "title", friends: "relation" },
        relations: { friends: "people" },
      },
    } as const satisfies Schema;
    const alice = {
      id: "alice",
      title: "Alice",
      properties: { name: "Alice", friends: ["bob"] },
    };
    const bob = {
      id: "bob",
      title: "Bob",
      properties: { name: "Bob", friends: [] },
    };
    function post(id: string, writers: string[] | null) {
      return { id, title: id, properties: { writers, tags: ["a"] } };
    }

    function stubApi(body: unknown) {
      const fetchMock = vi.fn(async (_input: string) => jsonResponse(body));
      vi.stubGlobal("fetch", fetchMock);
      const { blog } = new Client({
        secretKey: "sk_test",
        workspaceId: "ws_test",
        schema: relationSchema,
      }).query;
      return { blog, fetchMock };
    }

    it("returns related pages in relation order from one request", async () => {
      const { blog, fetchMock } = stubApi({
        data: [post("p1", ["bob", "deleted", "alice"]), post("p2", ["alice"])],
        related: { writers: [alice, bob] },
      });

      const [posts, error] = await blog.list({ expand: ["writers"] });

      expect(error).toBeNull();
      expect(posts).toEqual([
        {
          id: "p1",
          title: "p1",
          properties: { writers: [bob, alice], tags: ["a"] },
        },
        {
          id: "p2",
          title: "p2",
          properties: { writers: [alice], tags: ["a"] },
        },
      ]);
      expect(requestedParams(fetchMock)).toEqual([{ expand: '["writers"]' }]);
    });

    it("keeps an empty relation apart from an unset one", async () => {
      const { blog } = stubApi({
        data: [post("p1", []), post("p2", null)],
        related: { writers: [] },
      });
      const [posts] = await blog.list({ expand: ["writers"] });
      expect(posts?.map(({ properties }) => properties.writers)).toEqual([
        [],
        null,
      ]);
    });

    it("expands pages from get, getFirst, paginate and batches", async () => {
      const list = {
        data: [post("p1", ["alice"])],
        related: { writers: [alice] },
        nextCursor: null,
      };
      const expected = {
        id: "p1",
        title: "p1",
        properties: { writers: [alice], tags: ["a"] },
      };
      const expand = '["writers"]';

      const single = stubApi({ ...list, data: list.data[0] });
      expect((await single.blog.get("p1", { expand: ["writers"] }))[0]).toEqual(
        expected
      );
      expect(single.fetchMock.mock.calls[0][0]).toBe(
        `${HOST}/ws/ws_test/db/blog/pages/p1?expand=%5B%22writers%22%5D`
      );

      const { blog, fetchMock } = stubApi(list);
      expect((await blog.getFirst({ expand: ["writers"] }))[0]).toEqual(
        expected
      );
      expect((await blog.paginate({ expand: ["writers"] }))[0]).toEqual({
        pages: [expected],
        nextCursor: null,
      });
      expect(
        (await blog.list({ expand: ["writers"], batchSize: 10 }))[0]
      ).toEqual([expected]);
      expect(requestedParams(fetchMock)).toEqual([
        { include: "content", limit: "1", expand },
        { limit: "100", expand },
        { limit: "10", expand },
      ]);
    });

    it("keeps page IDs when nothing is expanded", async () => {
      const { blog, fetchMock } = stubApi({ data: [post("p1", ["alice"])] });
      const [withoutOption] = await blog.list();
      const [withEmptyList] = await blog.list({ expand: [] });
      expect(withoutOption).toEqual([post("p1", ["alice"])]);
      expect(withEmptyList).toEqual(withoutOption);
      expect(requestedParams(fetchMock)).toEqual([{}, {}]);
    });

    it("returns an error instead of IDs when the API sends no related pages", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { blog } = stubApi({ data: [post("p1", ["alice"])] });
      const [posts, error] = await blog.list({ expand: ["writers"] });
      expect(posts).toBeUndefined();
      expect(error?.message).toMatch(/has no related pages for "writers"/);
    });
  });

  function page(id: string) {
    return { id, title: id, properties: {} };
  }

  function requestedParams(fetchMock: ReturnType<typeof vi.fn>) {
    return fetchMock.mock.calls.map(([url]) =>
      Object.fromEntries(new URL(url).searchParams)
    );
  }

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
