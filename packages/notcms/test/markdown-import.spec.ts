import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  type ImportMarkdownOptions,
  importMarkdown,
} from "../src/cli/features/markdown/index.js";
import { toIsoDate } from "../src/cli/features/markdown/properties.js";
import {
  parseFrontMatter,
  slugFromPath,
} from "../src/cli/features/markdown/source.js";
import { type FakePage, startFakeNotion } from "./fake-notion.js";

const PARENT = "https://www.notion.so/Site-0123456789abcdef0123456789abcdef";

describe("parseFrontMatter", () => {
  it("separates YAML from the body", () => {
    expect(
      parseFrontMatter("\uFEFF---\r\ntitle: A\r\n---\r\nBody\r\n")
    ).toEqual({ frontMatter: { title: "A" }, body: "Body\r\n" });
    expect(parseFrontMatter("---\n---\nBody")).toEqual({
      frontMatter: {},
      body: "Body",
    });
  });

  it("keeps text between horizontal rules", () => {
    const source = "---\nJust text\n---\nMore";
    expect(parseFrontMatter(source)).toEqual({ frontMatter: {}, body: source });
  });

  it("rejects front matter it cannot read", () => {
    expect(() => parseFrontMatter("---\na: [\n---\n")).toThrow();
    expect(() => parseFrontMatter('+++\ntitle = "A"\n+++\n')).toThrow("TOML");
  });
});

it.each([
  ["hello.md", "hello"],
  ["2024-01-02-hello.md", "hello"],
  ["2024-01-02.md", "2024-01-02"],
  ["posts/hello/index.md", "hello"],
  ["index.md", "index"],
])("derives the slug of %s", (sourcePath, slug) => {
  expect(slugFromPath(sourcePath)).toBe(slug);
});

it.each([
  ["2024-01-02", "2024-01-02"],
  ["2024/1/2", "2024-01-02"],
  ["Jul 08 2022", "2022-07-08"],
  ["2024-01-02 03:04", "2024-01-02T03:04:00Z"],
  ["2024-01-02 03:04:05 +0900", "2024-01-02T03:04:05+09:00"],
  ["2024-01-02T03:04:05.678Z", "2024-01-02T03:04:05Z"],
  ["2024-02-31", null],
  ["2024-13-01", null],
  ["Version 1 2024", null],
  ["2024", null],
])("reads the date %s", (value, expected) => {
  expect(toIsoDate(value)).toBe(expected);
});

describe("importMarkdown", () => {
  let directory: string;
  let notion: Awaited<ReturnType<typeof startFakeNotion>>;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "notcms-markdown-"));
    notion = await startFakeNotion();
    vi.stubEnv("NOTION_TOKEN", "secret-token");
    vi.stubEnv("NOTION_API_HOST", notion.url);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await notion.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function run(
    files: Record<string, string>,
    options: Partial<ImportMarkdownOptions> = {}
  ) {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(directory, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content);
    }
    const out = path.join(directory, "out");
    const report = await importMarkdown({
      directory: path.join(directory, "posts"),
      assets: path.join(directory, "public"),
      path: "/blog/{slug}",
      out,
      ...(options.database || options.dryRun ? {} : { parent: PARENT }),
      ...options,
    });
    expect(
      JSON.parse(await readFile(path.join(out, "report.json"), "utf-8"))
    ).toEqual(report);
    return report;
  }

  const livePages = () => notion.state.pages.filter((page) => !page.in_trash);
  const plain = (page: FakePage, name: string) =>
    (page.properties[name].rich_text ?? page.properties[name].title)
      .map((item: { text: { content: string } }) => item.text.content)
      .join("");
  const pageOf = (sourcePath: string) => {
    const page = livePages().find(
      (entry) => plain(entry, "source_path") === sourcePath
    );
    if (!page) throw new Error(`No page for ${sourcePath}`);
    return page;
  };
  const blocksOf = (page: FakePage) => notion.state.children.get(page.id) ?? [];

  it("turns front matter into typed properties", async () => {
    const report = await run({
      "posts/a.md": `---
Title: "A: one"
date: 2024-01-02 03:04:05 +0900
tags: [x, "y, z"]
category: News
description: Text
order: 2
pinned: true
hero: { src: https://img.example/a.png, alt: A }
authors: [{ name: Me }]
seo: { robots: { index: false } }
---
Body`,
      "posts/b.md": "---\ntags: x, y\norder: high\n---\nBody",
    });

    expect(report.properties).toEqual({
      title: "title",
      slug: "rich_text",
      published: "checkbox",
      date: "date",
      tags: "multi_select",
      category: "select",
      description: "rich_text",
      order: "rich_text",
      pinned: "checkbox",
      hero: "files",
      authors: "multi_select",
      source_path: "rich_text",
    });
    expect(report.notImported.fields).toEqual(["seo"]);
    const a = pageOf("a.md");
    expect(plain(a, "title")).toBe("A: one");
    expect(plain(a, "slug")).toBe("a");
    expect(plain(a, "order")).toBe("2");
    expect(a.properties).toMatchObject({
      published: { checkbox: true },
      date: { date: { start: "2024-01-02T03:04:05+09:00" } },
      tags: { multi_select: [{ name: "x" }, { name: "y z" }] },
      category: { select: { name: "News" } },
      pinned: { checkbox: true },
      hero: { files: [{ external: { url: "https://img.example/a.png" } }] },
      authors: { multi_select: [{ name: "Me" }] },
    });
    expect(pageOf("b.md").properties).toMatchObject({
      date: { date: null },
      tags: { multi_select: [{ name: "x" }, { name: "y" }] },
      category: { select: null },
      hero: { files: [] },
    });
  });

  it("never publishes drafts", async () => {
    await run({
      "posts/draft.md": "---\ndraft: true\n---\n",
      "posts/unpublished.md": "---\npublished: false\n---\n",
      "posts/status.md": "---\nstatus: Draft\n---\n",
      "posts/_drafts/idea.md": "Idea",
      "posts/live.md": "---\ndraft: false\npublished: true\n---\n",
    });
    expect(
      Object.fromEntries(
        livePages().map((page) => [
          plain(page, "source_path"),
          page.properties.published.checkbox,
        ])
      )
    ).toEqual({
      "draft.md": false,
      "unpublished.md": false,
      "status.md": false,
      "_drafts/idea.md": false,
      "live.md": true,
    });
  });

  it("keeps a publication date stored as `published`", async () => {
    const report = await run({
      "posts/a.md": "---\npublished: 2024-01-02\n---\n",
    });
    expect(report.properties).toMatchObject({
      published: "checkbox",
      published_at: "date",
    });
    expect(pageOf("a.md").properties).toMatchObject({
      published: { checkbox: true },
      published_at: { date: { start: "2024-01-02" } },
    });
  });

  it("uses the first heading as the title without repeating it", async () => {
    await run({
      "posts/heading.md": "# Hello *there*\n\nBody",
      "posts/same.md": "---\ntitle: Same\n---\n\n# Same\n\nBody",
      "posts/other.md": "---\ntitle: Other\n---\n# Heading\n\nBody",
      "posts/none.md": "Body",
    });
    const summary = (name: string) => {
      const page = pageOf(name);
      return [plain(page, "title"), ...blocksOf(page).map(({ type }) => type)];
    };
    expect(summary("heading.md")).toEqual(["Hello there", "paragraph"]);
    expect(summary("same.md")).toEqual(["Same", "paragraph"]);
    expect(summary("other.md")).toEqual(["Other", "heading_1", "paragraph"]);
    expect(summary("none.md")).toEqual(["none", "paragraph"]);
  });

  it("converts Markdown to Notion blocks", async () => {
    await run({
      "posts/a.md": `Soft
wrap with \`code\` and [link](https://example.com).

- [x] Done
- [ ] Open

1. One
   - Nested

> Quote

\`\`\`ts
const a = "<b>";
\`\`\`

| A | B |
| - | - |
| 1 | **2** |

---`,
    });
    const page = pageOf("a.md");
    const blocks = blocksOf(page);
    expect(blocks.map(({ type }) => type)).toEqual([
      "paragraph",
      "to_do",
      "to_do",
      "numbered_list_item",
      "quote",
      "code",
      "table",
      "divider",
    ]);
    expect(blocks[0].paragraph.rich_text).toEqual([
      { text: { content: "Soft wrap with " } },
      { text: { content: "code" }, annotations: { code: true } },
      { text: { content: " and " } },
      { text: { content: "link", link: { url: "https://example.com" } } },
      { text: { content: "." } },
    ]);
    expect(blocks[1].to_do).toEqual({
      rich_text: [{ text: { content: "Done" } }],
      checked: true,
    });
    expect(blocks[2].to_do.checked).toBe(false);
    expect(
      (notion.state.children.get(blocks[3].id) ?? []).map(({ type }) => type)
    ).toEqual(["bulleted_list_item"]);
    expect(blocks[5].code).toMatchObject({
      language: "typescript",
      rich_text: [{ text: { content: 'const a = "<b>";' } }],
    });
  });

  it("uploads local images once and leaves web images in place", async () => {
    const report = await run({
      "posts/a/index.md": `---
cover: /images/cover.png
---
![Alt](./my%20photo.jpg)
![Same](/images/cover.png)
![Web](https://img.example/web.png)
![Gone](gone.png)
![Vector](v.svg)`,
      "posts/a/my photo.jpg": "jpg-bytes",
      "posts/a/v.svg": "<svg/>",
      "public/images/cover.png": "png-bytes",
    });

    const uploads = [...notion.state.uploads];
    expect(uploads.map(([, { filename }]) => filename)).toEqual([
      "cover.png",
      "my photo.jpg",
    ]);
    expect(uploads[1][1].body).toContain("jpg-bytes");
    const page = pageOf("a/index.md");
    expect(plain(page, "slug")).toBe("a");
    expect(page.properties.cover.files).toEqual([
      { file_upload: { id: uploads[0][0] } },
    ]);
    expect(blocksOf(page).map(({ image }) => image)).toMatchObject([
      {
        file_upload: { id: uploads[1][0] },
        caption: [{ text: { content: "Alt" } }],
      },
      { file_upload: { id: uploads[0][0] } },
      { external: { url: "https://img.example/web.png" } },
    ]);
    expect(report.images).toBe(3);
    expect(report.warnings.map(({ message }) => message)).toEqual([
      expect.stringContaining("gone.png was left out: the file does not exist"),
      expect.stringContaining("v.svg was left out: NotCMS cannot serve"),
    ]);
  });

  it("points links between files to the new URLs", async () => {
    const files = {
      "posts/2024-01-02-a.md":
        "[b](./b.md#top) [about](/about) [top](#top) [mail](mailto:a@b.example)",
      "posts/b.md": "---\nslug: ja/日本\n---\nB",
    };
    const links = () =>
      blocksOf(pageOf("2024-01-02-a.md"))[0].paragraph.rich_text.flatMap(
        (item: { text: { link?: { url: string } } }) =>
          item.text.link ? [item.text.link.url] : []
      );
    await run(files, { siteUrl: "https://example.com" });
    expect(links()).toEqual([
      "https://example.com/blog/ja/%E6%97%A5%E6%9C%AC#top",
      "https://example.com/about",
      "mailto:a@b.example",
    ]);

    notion.state.pages = [];
    const report = await run(files);
    expect(links()).toEqual(["mailto:a@b.example"]);
    expect(report.warnings).toHaveLength(2);
    expect(report.warnings[0].message).toContain("--site-url");
  });

  it("retries failed files and leaves pages added by hand alone", async () => {
    const files = {
      "posts/a.md": "One",
      "posts/b.md": "Two",
      "posts/broken.md": "---\na: [\n---\n",
    };
    notion.state.intercept = (_method, url, body) =>
      url.endsWith("/children") &&
      body.children[0].paragraph.rich_text[0].text.content === "Two"
        ? { status: 400, code: "validation_error", message: "Nope" }
        : undefined;
    const report = await run(files);
    expect(report).toMatchObject({
      files: 3,
      imported: 1,
      failed: [{ file: "broken.md" }, { file: "b.md", message: "Nope" }],
    });
    expect(livePages()).toHaveLength(1);

    notion.state.intercept = undefined;
    const page = (id: string, source: string) => ({
      id,
      in_trash: false,
      properties: {
        source_path: {
          type: "rich_text",
          rich_text: source
            ? [{ plain_text: source, text: { content: source } }]
            : [],
        },
      },
    });
    notion.state.pages.push(
      page("interrupted", "importing: b.md"),
      page("by-hand", "")
    );
    const again = await run(
      { ...files, "posts/broken.md": "Fixed" },
      { database: report.databaseId ?? "" }
    );
    expect(again).toMatchObject({
      imported: 2,
      alreadyImported: 1,
      failed: [],
    });
    expect(notion.state.databases).toHaveLength(1);
    expect(livePages().map((entry) => plain(entry, "source_path"))).toEqual([
      "a.md",
      "",
      "b.md",
      "broken.md",
    ]);
  });

  it("fails a page when its image cannot be uploaded", async () => {
    notion.state.intercept = (_method, url) =>
      url === "/v1/file_uploads"
        ? { status: 400, code: "validation_error", message: "Too large" }
        : undefined;
    const report = await run({
      "posts/a.md": "![A](a.png)",
      "posts/a.png": "png",
    });
    expect(report.failed).toEqual([
      { file: "a.md", message: expect.stringContaining("Too large") },
    ]);
    expect(notion.state.pages).toHaveLength(0);
  });

  it("checks the files without contacting Notion in a dry run", async () => {
    vi.stubEnv("NOTION_TOKEN", undefined);
    const report = await run(
      {
        "posts/en/a.md": "A[^1]\n\n[^1]: Some note",
        "posts/ja/a.md": "A",
        "posts/c.mdx": "<Chart />",
        "posts/node_modules/x/readme.md": "x",
        "posts/.obsidian/x.md": "x",
      },
      { dryRun: true }
    );
    expect(report).toMatchObject({
      files: 2,
      published: 2,
      databaseId: null,
      warnings: [
        { file: "en/a.md", message: expect.stringContaining("Footnotes") },
        {
          file: "ja/a.md",
          message: 'The slug "a" is also used by en/a.md',
        },
      ],
      notImported: { mdxFiles: ["c.mdx"] },
    });
    expect(notion.state.requests).toEqual([]);
  });

  it("explains missing input", async () => {
    await expect(
      run({ "posts/a.md": "A" }, { parent: undefined })
    ).rejects.toThrow("Pass --parent");
    await expect(
      run({}, { dryRun: true, siteUrl: "example.com" })
    ).rejects.toThrow("--site-url must be");
    await rm(path.join(directory, "posts"), { recursive: true });
    await expect(run({ "posts/a.mdx": "A" }, { dryRun: true })).rejects.toThrow(
      "MDX files are not supported"
    );
  });
});
