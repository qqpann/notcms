import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pullSchema } from "../src/cli/features/pull";
import { parseGeneratedSchema } from "../src/cli/features/schema-diff";
import type { Schema } from "../src/types";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const credentials = {
  secretKey: "ncsec_test",
  workspaceId: "ws_test",
};

describe("pullSchema", () => {
  let dir: string;
  let cwdSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(packageRoot, ".notcms-pull-"));
    cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(dir);
  });

  afterEach(async () => {
    cwdSpy.mockRestore();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("writes the configured schema and returns its first database", async () => {
    const schema = {
      "Blog posts": {
        id: "db_blog",
        properties: { Slug: "rich_text" },
      },
    } satisfies Schema;
    const fetchMock = stubSchema(schema);
    await writeConfig("schema.ts");

    await expect(pullSchema({ credentials })).resolves.toEqual({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "schema.ts",
      firstDatabaseName: "Blog posts",
      schemaChanges: null,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/ws/ws_test/schema?include=options"),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer ncsec_test",
        }),
      })
    );
    await expect(
      fs.readFile(path.join(dir, "schema.ts"), "utf-8")
    ).resolves.toBe(`import { Client } from "notcms";
import type { Schema } from "notcms";

export const schema = {
  "Blog posts": {
    "id": "db_blog",
    "properties": {
      "Slug": "rich_text"
    }
  }
} as const satisfies Schema;
export const nc = new Client({ schema });`);
  });

  it("preserves literal choices and reports a later option change", async () => {
    const first = {
      Blog: {
        id: "blog",
        properties: { Status: "status" },
        options: { Status: ["Draft", "Published"] },
      },
    } as const satisfies Schema;
    stubSchema(first);
    await writeConfig("schema.ts");
    await pullSchema({ credentials });
    const content = await fs.readFile(path.join(dir, "schema.ts"), "utf8");
    expect(content).toContain("as const satisfies Schema");
    expect(parseGeneratedSchema(content)).toEqual(first);
    stubSchema({
      Blog: { ...first.Blog, options: { Status: ["Published", "Archived"] } },
    });
    const result = await pullSchema({ credentials });
    expect(result).toMatchObject({
      schemaChanges: [
        {
          kind: "option-added",
          database: "Blog",
          property: "Status",
          option: "Archived",
        },
        {
          kind: "option-removed",
          database: "Blog",
          property: "Status",
          option: "Draft",
        },
      ],
    });
  });

  it("returns up-to-date when check mode matches the generated schema", async () => {
    const schema = {
      Blog: { id: "db_blog", properties: { Title: "title" } },
    } satisfies Schema;
    stubSchema(schema);
    await writeConfig("src/notcms/schema.ts");
    await pullSchema({ credentials });

    await expect(pullSchema({ check: true, credentials })).resolves.toEqual({
      status: "up-to-date",
      unsupportedProperties: [],
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName: "Blog",
    });
  });

  it("ignores formatting, key order and option order without rewriting the file", async () => {
    stubSchema({
      Blog: {
        id: "db_blog",
        properties: { Title: "title", Status: "select" },
        options: { Status: ["Draft", "Published"] },
      },
    });
    await writeConfig("schema.ts");
    const formatted = `import { Client, type Schema } from 'notcms'
// Formatted by the consuming project.
export const schema = {
  Blog: {
    options: { Status: ['Published', 'Draft',], },
    properties: { Status: 'select', Title: 'title', },
    id: 'db_blog',
  },
} as const satisfies Schema
export const nc = new Client({ schema })
`;
    await fs.writeFile(path.join(dir, "schema.ts"), formatted);
    expect(await pullSchema({ check: true, credentials })).toMatchObject({
      status: "up-to-date",
    });
    expect(await fs.readFile(path.join(dir, "schema.ts"), "utf8")).toBe(
      formatted
    );
  });

  const changedSchemas: Schema[] = [
    {
      Blog: {
        id: "db_changed",
        properties: { Title: "title", Status: "select" },
        options: { Status: ["Draft"] },
      },
    },
    {
      Blog: {
        id: "db_blog",
        properties: { Title: "rich_text", Status: "select" },
        options: { Status: ["Draft"] },
      },
    },
    {
      Blog: {
        id: "db_blog",
        properties: { Title: "title", Status: "select" },
        options: { Status: ["Published"] },
      },
    },
    {
      Blog: { id: "db_blog", properties: { Title: "title", Status: "select" } },
    },
    {},
  ];
  it.each(changedSchemas)(
    "detects semantic drift in check mode: %j",
    async (updated) => {
      await writeConfig("schema.ts");
      stubSchema({
        Blog: {
          id: "db_blog",
          properties: { Title: "title", Status: "select" },
          options: { Status: ["Draft"] },
        },
      });
      await pullSchema({ credentials });
      const before = await fs.readFile(path.join(dir, "schema.ts"), "utf8");
      stubSchema(updated);
      expect(await pullSchema({ check: true, credentials })).toMatchObject({
        status: "stale",
        summary: {
          status: "compared",
          changes: expect.arrayContaining([expect.any(String)]),
        },
      });
      expect(await fs.readFile(path.join(dir, "schema.ts"), "utf8")).toBe(
        before
      );
    }
  );

  it("rejects unknown database fields without rewriting the checked file", async () => {
    stubSchema({ Blog: { id: "db_blog", properties: {} } });
    await writeConfig("schema.ts");
    const content = `export const schema = {
      Blog: { id: "db_blog", properties: {}, note: "stale" },
    } as const satisfies Schema;`;
    await fs.writeFile(path.join(dir, "schema.ts"), content);
    expect(await pullSchema({ check: true, credentials })).toMatchObject({
      status: "stale",
      summary: { status: "unavailable" },
    });
    expect(await fs.readFile(path.join(dir, "schema.ts"), "utf8")).toBe(
      content
    );
  });

  it("compares the previous file and prints ID and database changes after saving", async () => {
    stubSchema({ blog: { id: "old_id", properties: { title: "title" } } });
    await writeConfig("schema.ts");
    await pullSchema({ credentials });
    stubSchema({
      blog: { id: "nids_new_id", properties: { title: "title" } },
      releases: { id: "release_id", properties: {} },
    });
    const { pull } = await import("../src/cli/commands");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("NOTCMS_SECRET_KEY", credentials.secretKey);
    vi.stubEnv("NOTCMS_WORKSPACE_ID", credentials.workspaceId);
    try {
      await pull();
      const output = log.mock.calls.map(([value]) => String(value)).join("\n");
      expect(output).toContain('Changed database ID: "blog"');
      expect(output).toContain('"old_id" -> "nids_new_id"');
      expect(output).toContain('Added database: "releases"');
      expect(output).toContain("Schema pulled successfully");
      expect(await fs.readFile(path.join(dir, "schema.ts"), "utf-8")).toContain(
        "nids_new_id"
      );
    } finally {
      log.mockRestore();
    }
  });

  it("reports no semantic changes on a repeated pull", async () => {
    stubSchema({ blog: { id: "db_blog", properties: { title: "title" } } });
    await writeConfig("schema.ts");
    await pullSchema({ credentials });
    expect(await pullSchema({ credentials })).toMatchObject({
      status: "written",
      summary: { status: "compared", changes: [] },
    });
  });

  it("includes changes in check mode without modifying the previous file", async () => {
    stubSchema({ blog: { id: "old_id", properties: {} } });
    await writeConfig("schema.ts");
    await pullSchema({ credentials });
    const previous = await fs.readFile(path.join(dir, "schema.ts"), "utf-8");
    stubSchema({ blog: { id: "new_id", properties: {} } });
    expect(await pullSchema({ check: true, credentials })).toMatchObject({
      status: "stale",
      summary: {
        status: "compared",
        changes: ['Changed database ID: "blog"\n  "old_id" -> "new_id"'],
      },
    });
    expect(await fs.readFile(path.join(dir, "schema.ts"), "utf-8")).toBe(
      previous
    );
  });

  it("uses the server-selected onboarding database for query guidance", async () => {
    const schema = {
      "Older Blog": { id: "db_old", properties: { Title: "title" } },
      Blog: { id: "db_selected", properties: { Title: "title" } },
    } satisfies Schema;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ onboardingDatabaseName: "Blog", schema }),
            { status: 200 }
          )
        )
    );
    await writeConfig("schema.ts");

    await expect(pullSchema({ credentials })).resolves.toMatchObject({
      firstDatabaseName: "Blog",
      status: "written",
      summary: { status: "missing" },
    });
  });

  it("does not invent guidance when the server cannot persist a target", async () => {
    const schema = {
      Blog: { id: "db_unresolved", properties: { Title: "title" } },
    } satisfies Schema;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ onboardingDatabaseName: null, schema }),
            { status: 200 }
          )
        )
    );
    await writeConfig("schema.ts");

    await expect(pullSchema({ credentials })).resolves.toMatchObject({
      firstDatabaseName: null,
      status: "written",
      summary: { status: "missing" },
    });
  });

  it("reports a missing schema without writing in check mode", async () => {
    stubSchema({
      Blog: { id: "db_blog", properties: { Title: "title" } },
    });
    await writeConfig("src/notcms/schema.ts");

    await expect(pullSchema({ check: true, credentials })).resolves.toEqual({
      status: "stale",
      unsupportedProperties: [],
      schemaPath: "src/notcms/schema.ts",
      reason: "missing",
      summary: { status: "missing" },
    });
    await expect(
      fs.readFile(path.join(dir, "src/notcms/schema.ts"), "utf-8")
    ).rejects.toThrow();
  });

  it("reports an out-of-date schema without replacing it in check mode", async () => {
    stubSchema({
      Blog: { id: "db_blog", properties: { Title: "title" } },
    });
    await writeConfig("schema.ts");
    await fs.writeFile(path.join(dir, "schema.ts"), "existing content");

    await expect(pullSchema({ check: true, credentials })).resolves.toEqual({
      status: "stale",
      unsupportedProperties: [],
      schemaPath: "schema.ts",
      reason: "out-of-date",
      summary: { status: "unavailable" },
    });
    await expect(
      fs.readFile(path.join(dir, "schema.ts"), "utf-8")
    ).resolves.toBe("existing content");
  });

  it("writes an empty schema without inventing a query target", async () => {
    stubSchema({});
    await writeConfig("src/notcms/schema.ts");

    await expect(pullSchema({ credentials })).resolves.toEqual({
      status: "written",
      unsupportedProperties: [],
      summary: { status: "missing" },
      schemaPath: "src/notcms/schema.ts",
      firstDatabaseName: null,
      schemaChanges: null,
    });
  });

  it("imports and queries a generated schema with prototype-like database names", async () => {
    const schema = {
      ["__proto__"]: {
        id: "db_proto",
        properties: { ["__proto__"]: "rich_text" },
      },
      constructor: { id: "db_constructor", properties: {} },
      prototype: { id: "db_prototype", properties: {} },
    } satisfies Schema;
    const pages = [{ id: "page_1", title: "Safe", properties: {} }];
    const fetchMock = vi.fn((url: string | URL | Request) => {
      const href = String(url);
      if (href.endsWith("/schema?include=options")) {
        return Promise.resolve(
          new Response(JSON.stringify({ schema }), { status: 200 })
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ data: pages }), { status: 200 })
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("NOTCMS_SECRET_KEY", "ncsec_generated");
    vi.stubEnv("NOTCMS_WORKSPACE_ID", "ws_generated");
    await writeConfig("generated-schema.ts");

    await pullSchema({ credentials });
    const generatedPath = path.join(dir, "generated-schema.ts");
    const generated = await import(pathToFileURL(generatedPath).href);

    expect(Object.keys(generated.schema)).toEqual([
      "__proto__",
      "constructor",
      "prototype",
    ]);
    expect(
      Object.prototype.hasOwnProperty.call(
        generated.schema["__proto__"].properties,
        "__proto__"
      )
    ).toBe(true);
    for (const databaseName of Object.keys(schema)) {
      expect(
        Object.prototype.hasOwnProperty.call(generated.nc.query, databaseName)
      ).toBe(true);
      expect(typeof generated.nc.query[databaseName].list).toBe("function");
    }

    const [data, error] = await generated.nc.query["__proto__"].list();

    expect(error).toBeNull();
    expect(data).toEqual(pages);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://api.notcms.com/v1/ws/ws_generated/db/db_proto/pages",
      expect.objectContaining({ method: "GET" })
    );
  });

  it("compares the previously generated schema before overwriting it", async () => {
    await writeConfig("schema.ts");
    stubSchema({ Blog: { id: "db_blog", properties: { Title: "title" } } });
    await pullSchema({ credentials });
    stubSchema({ Blog: { id: "db_blog", properties: { Title: "rich_text" } } });

    await expect(pullSchema({ credentials })).resolves.toMatchObject({
      schemaChanges: [
        {
          kind: "property-type-changed",
          database: "Blog",
          property: "Title",
          before: "title",
          after: "rich_text",
        },
      ],
    });
    await expect(pullSchema({ credentials })).resolves.toMatchObject({
      schemaChanges: [],
    });
  });

  it("compares generated prototype-like keys without executing computed expressions", async () => {
    await writeConfig("schema.ts");
    stubSchema({
      ["__proto__"]: { id: "db_proto", properties: { ["__proto__"]: "title" } },
    });
    await pullSchema({ credentials });
    await expect(pullSchema({ credentials })).resolves.toMatchObject({
      schemaChanges: [],
    });
  });

  describe("with selected databases", () => {
    const blog = { id: "db_blog", properties: { Title: "title" } } as const;
    const docs = { id: "db_docs", properties: { Title: "title" } } as const;
    const tasks = { id: "db_tasks", properties: { Title: "title" } } as const;

    it("pulls and checks only the selected databases", async () => {
      await writeConfig("schema.ts", ["db_docs", "db_blog"]);
      stubSchema({ Tasks: tasks, Blog: blog, Docs: docs });

      await expect(pullSchema({ credentials })).resolves.toMatchObject({
        status: "written",
        firstDatabaseName: "Blog",
      });
      expect(await readGeneratedSchema()).toEqual({ Blog: blog, Docs: docs });

      // Changes to databases that are not selected do not make it stale.
      stubSchema({ Blog: blog, Docs: docs, Inbox: { ...tasks, id: "db_in" } });
      await expect(
        pullSchema({ check: true, credentials })
      ).resolves.toMatchObject({ status: "up-to-date" });

      stubSchema({ Blog: { ...blog, properties: {} }, Docs: docs });
      await expect(
        pullSchema({ check: true, credentials })
      ).resolves.toMatchObject({ status: "stale" });
    });

    it("keeps a database selected after it is renamed", async () => {
      await writeConfig("schema.ts", ["db_blog"]);
      stubSchema({ Blog: blog, Tasks: tasks });
      await pullSchema({ credentials });

      stubSchema({ Articles: blog, Tasks: tasks });
      await expect(pullSchema({ credentials })).resolves.toMatchObject({
        schemaChanges: [
          { kind: "database-added", database: "Articles" },
          { kind: "database-removed", database: "Blog" },
        ],
      });
      expect(await readGeneratedSchema()).toEqual({ Articles: blog });
    });

    it("leaves other databases out of the first query and the warnings", async () => {
      await writeConfig("schema.ts", ["db_blog"]);
      const response = {
        onboardingDatabaseName: "Tasks",
        schema: {
          Tasks: { ...tasks, properties: { Run: "button" } },
          Blog: { ...blog, properties: { Title: "title", Go: "button" } },
        },
      };
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify(response)))
      );

      await expect(pullSchema({ credentials })).resolves.toMatchObject({
        firstDatabaseName: "Blog",
        unsupportedProperties: [{ database: "Blog", property: "Go" }],
      });
    });

    it.each([{ check: false }, { check: true }])(
      "fails without writing when a selected database is gone (check: $check)",
      async ({ check }) => {
        await writeConfig("schema.ts", ["db_blog", "db_docs"]);
        stubSchema({ Blog: blog, Docs: docs });
        await pullSchema({ credentials });

        stubSchema({ Blog: blog, Tasks: tasks });
        const error: Error = await pullSchema({ check, credentials }).then(
          () => expect.unreachable(),
          (reason) => reason
        );
        const [missing, available] = error.message.split("Available databases");
        expect(missing).toContain("Docs (db_docs)");
        expect(missing).not.toContain("db_blog");
        expect(available).toContain("Tasks (db_tasks)");
        expect(await readGeneratedSchema()).toEqual({ Blog: blog, Docs: docs });
      }
    );

    async function readGeneratedSchema() {
      return parseGeneratedSchema(
        await fs.readFile(path.join(dir, "schema.ts"), "utf8")
      );
    }
  });

  function stubSchema(schema: Schema) {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ schema }), {
          status: 200,
        })
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  async function writeConfig(schemaPath: string, databases?: string[]) {
    await fs.writeFile(
      path.join(dir, "notcms.config.json"),
      JSON.stringify({ schema: schemaPath, databases })
    );
  }
});
