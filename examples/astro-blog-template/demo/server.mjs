// A small stand-in for the NotCMS API. It reads Markdown files and answers the
// SDK the way NotCMS answers for synchronized Notion pages, so the site's own
// code does not know that it is showing samples.
//
// Each folder in the content directory is one database, and each file is one
// page: the front matter holds the properties and the rest is the page body.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

export async function startDemoApi({ schema, contentDir }) {
  const databases = new Map(
    Object.entries(schema).map(([name, database]) => [
      database.id,
      { name, properties: database.properties },
    ])
  );

  const server = createServer(async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      // /v1/ws/:workspace/db/:database/pages/:page
      const [, , , , , databaseId, , pageId] = url.pathname
        .split("/")
        .map(decodeURIComponent);
      const database = databases.get(databaseId);
      if (!database) return send(404, { error: "Database not found" });

      const pages = await readPages(contentDir, database);
      if (pageId) {
        const page = pages.find(({ id }) => id === pageId);
        return page
          ? send(200, { data: page })
          : send(404, { error: "Page not found" });
      }
      return send(200, { data: query(pages, url.searchParams) });
    } catch (error) {
      console.error(error);
      return send(400, { error: "The demo API failed. See the error above." });
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    host: `http://127.0.0.1:${server.address().port}/v1`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function readPages(contentDir, { name, properties }) {
  const directory = path.join(contentDir, name);
  const files = (await readdir(directory)).filter((file) =>
    file.endsWith(".md")
  );
  return Promise.all(
    files.sort().map(async (file) => {
      const text = await readFile(path.join(directory, file), "utf8");
      const { data, content } = parseFrontMatter(text, file);
      data.slug ??= file.replace(/\.md$/, "");
      return {
        id: toPageId(`${name}/${file}`),
        title: String(data.title ?? ""),
        properties: Object.fromEntries(
          Object.entries(properties).map(([key, type]) => [
            key,
            toProperty(type, data[key]),
          ])
        ),
        content,
      };
    })
  );
}

/** Reads `key: value` lines. Lists are written as `[a, b]`. */
function parseFrontMatter(text, file) {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(
    text.replace(/\r\n/g, "\n")
  );
  if (!match) throw new Error(`${file} has no front matter`);
  const data = {};
  for (const line of match[1].split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const separator = line.indexOf(":");
    if (separator < 0) throw new Error(`${file}: cannot read "${line}"`);
    data[line.slice(0, separator).trim()] = parseValue(
      line.slice(separator + 1).trim()
    );
  }
  return { data, content: match[2].trim() };
}

function parseValue(value) {
  if (value === "") return null;
  if (value === "true" || value === "false") return value === "true";
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if (/^\[.*\]$/.test(value)) {
    return value
      .slice(1, -1)
      .split(",")
      .map((item) => String(parseValue(item.trim()) ?? ""))
      .filter(Boolean);
  }
  return value.replace(/^(["'])(.*)\1$/, "$2");
}

function toProperty(type, value) {
  if (type === "checkbox") return value === true;
  if (value === undefined || value === null) return null;
  if (type === "files" || type === "multi_select") return [value].flat();
  if (type === "number") return Number(value);
  return String(value);
}

/** Notion page IDs are UUIDs. Derive a stable one from the file path. */
function toPageId(source) {
  const hex = createHash("sha256").update(source).digest("hex");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
}

/** Supports equality filters and sorting. The real API supports more. */
function query(pages, params) {
  const filter = Object.entries(JSON.parse(params.get("filter") ?? "{}"));
  let result = pages.filter((page) =>
    filter.every(([key, condition]) => {
      const expected = condition?.equals ?? condition;
      if (typeof expected === "object") {
        throw new Error(`The demo API does not support the filter on "${key}"`);
      }
      return page.properties[key] === expected;
    })
  );

  const [sort] = Object.entries(JSON.parse(params.get("sort") ?? "{}"));
  if (sort) {
    const [key, direction] = sort;
    const sign = direction === "desc" ? -1 : 1;
    result.sort((a, b) => {
      const [x, y] = [a.properties[key], b.properties[key]];
      // Empty values come last in both directions.
      if (x === null || y === null)
        return Number(x === null) - Number(y === null);
      return x < y ? -sign : x > y ? sign : 0;
    });
  }
  if (params.has("limit"))
    result = result.slice(0, Number(params.get("limit")));
  if (params.get("include") === "content") return result;
  return result.map(({ content: _content, ...page }) => page);
}
