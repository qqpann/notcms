import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

type Json = Record<string, any>;
export type FakePage = { id: string; in_trash: boolean; properties: Json };

/**
 * An in-memory Notion API for the endpoints the imports use. It
 * rejects requests over the documented limits, as the real API does.
 */
export async function startFakeNotion() {
  const state = {
    databases: [] as { id: string; dataSourceId: string; body: Json }[],
    pages: [] as FakePage[],
    /** Blocks by parent ID, without their nested children. */
    children: new Map<string, Json[]>(),
    uploads: new Map<string, { filename: string; body: string }>(),
    requests: [] as string[],
    tokens: new Set<string | undefined>(),
    /** Return an error for a request, or undefined to handle it. */
    intercept: undefined as
      | ((method: string, path: string, body: Json) => Json | undefined)
      | undefined,
  };

  const invalid = (message: string) => ({
    status: 400,
    code: "validation_error",
    message,
  });

  function validate(value: unknown, depth = 0): Json | undefined {
    if (Array.isArray(value)) {
      if (value.length > 100) return invalid("array over 100");
      for (const item of value) {
        const error = validate(item, depth);
        if (error) return error;
      }
    } else if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if (key === "content" && String(item).length > 2000)
          return invalid("content over 2000");
        if (
          key === "url" &&
          typeof item === "string" &&
          !/^(https?|mailto):/.test(item)
        )
          return invalid("invalid url");
        if (key === "name" && String(item).includes(","))
          return invalid("comma in option");
        const error = validate(item, depth + 1);
        if (error) return error;
      }
    }
    return undefined;
  }

  function addBlocks(parentId: string, blocks: Json[]): Json[] {
    const siblings = state.children.get(parentId) ?? [];
    state.children.set(parentId, siblings);
    return blocks.map((block) => {
      const type = Object.keys(block)[0];
      const { children, ...content } = block[type];
      const stored: Json = {
        object: "block",
        id: randomUUID(),
        type,
        [type]: content,
      };
      siblings.push(stored);
      if (children) addBlocks(stored.id, children);
      return stored;
    });
  }

  function database(id: string) {
    const found = state.databases.find((entry) => entry.id === id);
    return (
      found && {
        object: "database",
        id,
        title: [],
        url: `https://www.notion.so/${id.replace(/-/g, "")}`,
        data_sources: [{ id: found.dataSourceId, name: "" }],
      }
    );
  }

  function toPropertyValues(properties: Json): Json {
    return Object.fromEntries(
      Object.entries(properties).map(([name, value]) => [
        name,
        {
          type: Object.keys(value)[0],
          ...value,
          ...(value.rich_text && {
            rich_text: value.rich_text.map((item: Json) => ({
              ...item,
              plain_text: item.text.content,
            })),
          }),
        },
      ])
    );
  }

  function handle(method: string, path: string, body: Json): Json {
    const [resource, id = "", sub] = path.split("/").slice(2);
    const route = `${method} ${resource}${id ? "/:id" : ""}${sub ? `/${sub}` : ""}`;
    switch (route) {
      case "POST databases": {
        const entry = {
          id: randomUUID(),
          dataSourceId: randomUUID(),
          body,
        };
        state.databases.push(entry);
        return database(entry.id) as Json;
      }
      case "GET databases/:id": {
        const found = state.databases.find(
          (entry) => entry.id.replace(/-/g, "") === id.replace(/-/g, "")
        );
        return (
          (found && database(found.id)) ?? {
            status: 404,
            code: "object_not_found",
            message: "Could not find database",
          }
        );
      }
      case "GET data_sources/:id":
        return {
          object: "data_source",
          id,
          properties: state.databases.find((d) => d.dataSourceId === id)?.body
            .initial_data_source.properties,
        };
      case "POST data_sources/:id/query": {
        const start = Number(body.start_cursor ?? 0);
        const pages = state.pages.filter((page) => !page.in_trash);
        const end = start + body.page_size;
        return {
          object: "list",
          results: pages.slice(start, end).map((page) => ({
            object: "page",
            url: "",
            ...page,
          })),
          has_more: end < pages.length,
          next_cursor: end < pages.length ? String(end) : null,
        };
      }
      case "POST pages": {
        const page = {
          id: randomUUID(),
          in_trash: false,
          properties: {
            wordpress_id: { type: "number", number: null },
            ...toPropertyValues(body.properties),
          },
        };
        state.pages.push(page);
        return { object: "page", ...page };
      }
      case "PATCH pages/:id": {
        const page = state.pages.find((entry) => entry.id === id) as FakePage;
        if (body.in_trash) page.in_trash = true;
        Object.assign(page.properties, toPropertyValues(body.properties ?? {}));
        return { object: "page", ...page };
      }
      case "PATCH blocks/:id/children":
        return { object: "list", results: addBlocks(id, body.children) };
      case "POST file_uploads": {
        const uploadId = randomUUID();
        state.uploads.set(uploadId, { filename: body.filename, body: "" });
        return { object: "file_upload", id: uploadId, status: "pending" };
      }
      default:
        throw new Error(`Unexpected request: ${route}`);
    }
  }

  const read = async (request: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    return Buffer.concat(chunks).toString();
  };

  const server = createServer(async (request, response) => {
    const method = request.method ?? "";
    const path = (request.url ?? "").split("?")[0];
    const raw = await read(request);
    state.requests.push(`${method} ${path}`);
    state.tokens.add(request.headers.authorization);
    let result: Json;
    if (path.endsWith("/send")) {
      const id = path.split("/")[3];
      const upload = state.uploads.get(id);
      if (upload) upload.body = raw;
      result = { object: "file_upload", id, status: "uploaded" };
    } else {
      const body: Json = raw ? JSON.parse(raw) : {};
      result =
        state.intercept?.(method, path, body) ??
        validate(body) ??
        handle(method, path, body);
    }
    response.statusCode =
      typeof result.status === "number" ? result.status : 200;
    response.setHeader("Content-Type", "application/json");
    if (response.statusCode !== 200) result.object = "error";
    if (response.statusCode === 429) response.setHeader("Retry-After", "0");
    response.end(JSON.stringify(result));
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve())
  );
  const { port } = server.address() as AddressInfo;
  return {
    state,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
