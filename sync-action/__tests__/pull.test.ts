import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@actions/core", () => ({
  info: vi.fn(),
  warning: vi.fn(),
}));

const pagesByDb: Record<string, unknown[]> = {};
vi.mock("../src/notcms-client.js", () => ({
  fetchSchema: vi.fn(async () =>
    Object.fromEntries(
      Object.keys(pagesByDb).map((name) => [name, { id: `${name}-id` }])
    )
  ),
  fetchPages: vi.fn(
    async (_host: string, _ws: string, dbId: string) =>
      pagesByDb[dbId.replace(/-id$/, "")] ?? []
  ),
}));

const { pull } = await import("../src/pull.js");

function page(id: string, title: string) {
  return {
    id,
    title,
    content: `# ${title}`,
    properties: {},
  };
}

describe("pull", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const key of Object.keys(pagesByDb)) delete pagesByDb[key];
    for (const dir of dirs.splice(0))
      fs.rmSync(dir, { recursive: true, force: true });
  });

  function tempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notcms-sync-pull-"));
    dirs.push(dir);
    return dir;
  }

  it("fails without writing any file when two pages map to the same path", async () => {
    const dir = tempDir();
    pagesByDb.blog = [
      page("page-1", "Team FAQ"),
      page("page-2", "Team-FAQ"),
      page("page-3", "Other"),
    ];

    await expect(
      pull({
        apiHost: "https://api.example.invalid",
        workspaceId: "ws",
        secretKey: "secret",
        filePath: path.join(dir, "content/{db}/{title}.md"),
      })
    ).rejects.toThrow(/page-1[\s\S]*page-2/);

    expect(fs.existsSync(path.join(dir, "content"))).toBe(false);
  });

  it("writes one file per page when the paths are distinct", async () => {
    const dir = tempDir();
    pagesByDb.blog = [page("page-1", "Team FAQ"), page("page-2", "Team-FAQ")];

    const result = await pull({
      apiHost: "https://api.example.invalid",
      workspaceId: "ws",
      secretKey: "secret",
      filePath: path.join(dir, "content/{db}/{title}-{id}.md"),
    });

    expect(result.filesChanged).toBe(2);
    expect(fs.readdirSync(path.join(dir, "content/blog")).sort()).toEqual([
      "Team-FAQ-page-1.md",
      "Team-FAQ-page-2.md",
    ]);
  });
});
