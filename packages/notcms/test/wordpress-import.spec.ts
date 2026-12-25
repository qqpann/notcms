import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  type ImportWordPressOptions,
  importWordPress,
} from "../src/cli/features/wordpress/index.js";
import { type FakePage, startFakeNotion } from "./fake-notion.js";

const PARENT = "https://www.notion.so/Site-0123456789abcdef0123456789abcdef";

type Item = {
  id: number;
  type?: string;
  status?: string;
  title?: string;
  slug?: string;
  link?: string;
  date?: string;
  content?: string;
  extra?: string;
};

function wxr(items: Item[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Old</title><link>https://old.example</link>
<wp:wxr_version>1.2</wp:wxr_version><wp:base_blog_url>https://old.example</wp:base_blog_url>
<wp:author><wp:author_login>me</wp:author_login><wp:author_display_name><![CDATA[Me & Co]]></wp:author_display_name></wp:author>
${items
  .map(
    (
      item
    ) => `<item><title><![CDATA[${item.title ?? `Post ${item.id}`}]]></title>
<link>${item.link ?? `https://old.example/${item.slug ?? `post-${item.id}`}/`}</link>
<dc:creator>me</dc:creator>
<content:encoded><![CDATA[${item.content ?? ""}]]></content:encoded>
<excerpt:encoded><![CDATA[]]></excerpt:encoded>
<wp:post_id>${item.id}</wp:post_id>
<wp:post_date_gmt>${item.date ?? "2024-01-02 03:04:05"}</wp:post_date_gmt>
<wp:post_modified_gmt>${item.date ?? "2024-01-02 03:04:05"}</wp:post_modified_gmt>
<wp:post_name>${item.slug ?? `post-${item.id}`}</wp:post_name>
<wp:status>${item.status ?? "publish"}</wp:status>
<wp:post_type>${item.type ?? "post"}</wp:post_type>
${item.extra ?? ""}</item>`
  )
  .join("\n")}
</channel></rss>`;
}

const plain = (page: FakePage | undefined, name: string) =>
  page?.properties[name].rich_text
    .map((item: { text: { content: string } }) => item.text.content)
    .join("");

describe("importWordPress", () => {
  let directory: string;
  let notion: Awaited<ReturnType<typeof startFakeNotion>>;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "notcms-wordpress-"));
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
    items: Item[],
    options: Partial<ImportWordPressOptions> = {}
  ) {
    const file = path.join(directory, "export.xml");
    await writeFile(file, wxr(items));
    const out = path.join(directory, "out");
    const report = await importWordPress({
      files: [file],
      postTypes: ["post", "page"],
      images: true,
      path: "/blog/{slug}",
      pagePath: "/{slug}",
      out,
      ...(options.database || options.dryRun ? {} : { parent: PARENT }),
      ...options,
    });
    const redirects = JSON.parse(
      await readFile(path.join(out, "redirects.json"), "utf-8")
    );
    return { report, redirects };
  }

  const livePages = () => notion.state.pages.filter((page) => !page.in_trash);
  const texts = (parentId: string) =>
    (notion.state.children.get(parentId) ?? []).map(
      (block) => block[block.type].rich_text?.[0]?.text.content
    );

  it("maps the WordPress fields to Notion properties", async () => {
    const { report } = await run([
      {
        id: 1,
        title: "Hello & bye",
        slug: "%e6%97%a5%e6%9c%ac",
        content: "Body",
        extra: `<category domain="category" nicename="food"><![CDATA[Food, Drink]]></category>
<category domain="post_tag" nicename="a"><![CDATA[a]]></category>
<category domain="genre" nicename="x"><![CDATA[x]]></category>
<wp:postmeta><wp:meta_key>_yoast_wpseo_title</wp:meta_key><wp:meta_value><![CDATA[%%title%% %%sep%%]]></wp:meta_value></wp:postmeta>
<wp:postmeta><wp:meta_key>_yoast_wpseo_metadesc</wp:meta_key><wp:meta_value><![CDATA[Summary]]></wp:meta_value></wp:postmeta>
<wp:comment><wp:comment_id>1</wp:comment_id></wp:comment>`,
      },
    ]);

    const [page] = notion.state.pages;
    expect(page.properties).toMatchObject({
      title: { title: [{ text: { content: "Hello & bye" } }] },
      published: { checkbox: true },
      published_at: { date: { start: "2024-01-02T03:04:05.000Z" } },
      type: { select: { name: "post" } },
      author: { select: { name: "Me & Co" } },
      categories: { multi_select: [{ name: "Food Drink" }] },
      tags: { multi_select: [{ name: "a" }] },
      wordpress_id: { number: 1 },
    });
    expect(plain(page, "slug")).toBe("日本");
    expect(plain(page, "seo_title")).toBe("");
    expect(plain(page, "seo_description")).toBe("Summary");
    expect(report.notImported).toEqual({
      postTypes: {},
      taxonomies: ["genre"],
      comments: 1,
    });
    expect(notion.state.databases[0].body.parent.page_id).toBe(
      "0123456789abcdef0123456789abcdef"
    );
    expect(notion.state.tokens).toEqual(new Set(["Bearer secret-token"]));
  });

  it("never publishes drafts, scheduled, private or protected posts", async () => {
    await run([
      { id: 1, status: "draft", date: "0000-00-00 00:00:00", slug: "" },
      { id: 2, status: "future", date: "2999-01-01 00:00:00" },
      { id: 3, status: "private" },
      {
        id: 4,
        extra: "<wp:post_password><![CDATA[pw]]></wp:post_password>",
      },
      { id: 5, status: "trash" },
      { id: 6, type: "nav_menu_item" },
    ]);

    expect(
      Object.fromEntries(
        livePages().map((page) => [
          page.properties.wordpress_id.number,
          page.properties.published.checkbox,
        ])
      )
    ).toEqual({ 1: false, 2: false, 3: false, 4: false });
  });

  it("splits long and deeply nested content into valid requests in order", async () => {
    const paragraphs = Array.from({ length: 230 }, (_, i) => `P${i}`);
    await run([
      {
        id: 1,
        content: `${paragraphs.join("\n\n")}\n\n<ul><li>A<ul><li>B<ul><li>C</li></ul></li></ul></li></ul>\n\nEnd`,
      },
    ]);

    const [page] = notion.state.pages;
    expect(texts(page.id)).toEqual([...paragraphs, "A", "End"]);
    const children = notion.state.children.get(page.id) ?? [];
    const [b] = notion.state.children.get(children[230].id) ?? [];
    expect(b.bulleted_list_item.rich_text[0].text.content).toBe("B");
    expect(texts(b.id)).toEqual(["C"]);
  });

  it("copies images once and falls back to the WordPress URL", async () => {
    let downloads = 0;
    const site = createServer((request, response) => {
      downloads++;
      if (request.url === "/photo.png") {
        response.setHeader("Content-Type", "image/png");
        response.end("png-bytes");
      } else {
        response.statusCode = 404;
        response.end();
      }
    });
    await new Promise<void>((resolve) =>
      site.listen(0, "127.0.0.1", () => resolve())
    );
    const base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
    try {
      const { report } = await run([
        {
          id: 1,
          content: `<img src="${base}/photo.png"><img src="${base}/gone.png">`,
          extra:
            "<wp:postmeta><wp:meta_key>_thumbnail_id</wp:meta_key><wp:meta_value>9</wp:meta_value></wp:postmeta>",
        },
        { id: 2, content: `<img src="${base}/photo.png">` },
        {
          id: 9,
          type: "attachment",
          status: "inherit",
          extra: `<wp:attachment_url>${base}/photo.png</wp:attachment_url>`,
        },
      ]);

      const [[uploadId, upload]] = notion.state.uploads;
      expect(notion.state.uploads.size).toBe(1);
      expect(downloads).toBe(2);
      expect(upload.filename).toBe("photo.png");
      expect(upload.body).toContain("png-bytes");
      const [first] = notion.state.pages;
      expect(first.properties.thumbnail.files).toEqual([
        { file_upload: { id: uploadId } },
      ]);
      const images = (notion.state.children.get(first.id) ?? []).map(
        (block) => block.image
      );
      expect(images).toMatchObject([
        { type: "file_upload", file_upload: { id: uploadId } },
        { type: "external", external: { url: `${base}/gone.png` } },
      ]);
      expect(report.warnings).toEqual([
        {
          wordpressId: 1,
          title: "Post 1",
          message: `${base}/gone.png still points to WordPress: the server responded with 404`,
        },
      ]);
    } finally {
      await new Promise((resolve) => site.close(resolve));
    }
  });

  it("trashes a post that fails midway and retries only that post", async () => {
    const items = [
      { id: 1, content: "One" },
      { id: 2, content: "Two" },
    ];
    notion.state.intercept = (_method, url, body) =>
      url.endsWith("/children") &&
      body.children[0].paragraph.rich_text[0].text.content === "Two"
        ? { status: 400, code: "validation_error", message: "Nope" }
        : undefined;
    const { report } = await run(items);
    expect(report).toMatchObject({
      imported: 1,
      failed: [{ wordpressId: 2, title: "Post 2", message: "Nope" }],
    });
    expect(livePages()).toHaveLength(1);

    notion.state.intercept = undefined;
    const again = await run(items, { database: report.databaseId ?? "" });
    expect(again.report).toMatchObject({
      imported: 1,
      alreadyImported: 1,
      failed: [],
    });
    expect(notion.state.databases).toHaveLength(1);
    expect(livePages()).toHaveLength(2);
  });

  it("removes the page of an interrupted run but not pages added by hand", async () => {
    const { report } = await run([{ id: 1 }]);
    const [finished] = notion.state.pages;
    const page = (id: string, url: string | null) => ({
      id,
      in_trash: false,
      properties: {
        wordpress_id: { type: "number", number: null },
        wordpress_url: { type: "url", url },
      },
    });
    notion.state.pages.push(
      page("interrupted", "https://old.example/post-2/"),
      page("by-hand", null)
    );

    await run([{ id: 1 }, { id: 2 }], { database: report.databaseId ?? "" });

    expect(livePages().map((entry) => entry.id)).toEqual([
      finished.id,
      "by-hand",
      expect.any(String),
    ]);
  });

  it("waits for the rate limit and stops at once on a rejected token", async () => {
    let limited = 0;
    notion.state.intercept = (_, url) =>
      url === "/v1/pages" && limited++ < 2
        ? { status: 429, code: "rate_limited", message: "Slow down" }
        : undefined;
    const { report } = await run([{ id: 1 }]);
    expect(report.imported).toBe(1);

    notion.state.requests = [];
    notion.state.intercept = (_, url) =>
      url === "/v1/pages"
        ? { status: 401, code: "unauthorized", message: "Token is invalid" }
        : undefined;
    await expect(run([{ id: 1 }, { id: 2 }])).rejects.toThrow(
      "Token is invalid"
    );
    expect(
      notion.state.requests.filter((entry) => entry === "POST /v1/pages")
    ).toHaveLength(1);
  });

  it("writes redirects for published posts whose URL changes", async () => {
    const { redirects } = await run(
      [
        { id: 1, slug: "a", link: "https://old.example/2024/01/a/" },
        { id: 2, slug: "b", link: "https://old.example/?p=2" },
        { id: 3, slug: "c", link: "https://old.example/blog/c/" },
        { id: 4, slug: "about", type: "page" },
        {
          id: 5,
          slug: "team",
          type: "page",
          link: "https://old.example/x(1)/team/",
        },
        { id: 6, slug: "d", status: "draft" },
        { id: 7, slug: "home", type: "page", link: "https://old.example/" },
      ],
      { dryRun: true }
    );
    expect(redirects).toEqual([
      { source: "/2024/01/a", destination: "/blog/a", permanent: true },
      {
        source: "/",
        has: [{ type: "query", key: "p", value: "2" }],
        destination: "/blog/b",
        permanent: true,
      },
      { source: "/x\\(1\\)/team", destination: "/team", permanent: true },
    ]);
  });

  it("uses the Notion page ID in redirects when the pattern asks for it", async () => {
    const { redirects } = await run([{ id: 1, slug: "a" }], {
      path: "/posts/{id}",
    });
    expect(redirects).toEqual([
      {
        source: "/a",
        destination: `/posts/${notion.state.pages[0].id}`,
        permanent: true,
      },
    ]);
  });

  it("does not contact Notion in a dry run and needs no token", async () => {
    vi.stubEnv("NOTION_TOKEN", undefined);
    const { report } = await run(
      [{ id: 1 }, { id: 2, slug: "post-1" }, { id: 3, type: "product" }],
      { dryRun: true }
    );
    expect(report).toMatchObject({
      posts: 2,
      databaseId: null,
      notImported: { postTypes: { product: 1 } },
      warnings: [
        {
          wordpressId: 2,
          message: expect.stringContaining('The slug "post-1"'),
        },
      ],
    });
    expect(notion.state.requests).toEqual([]);
  });

  it("explains missing input", async () => {
    await expect(run([{ id: 1 }], { parent: undefined })).rejects.toThrow(
      "Pass --parent"
    );
    const file = path.join(directory, "page.xml");
    await writeFile(file, "<html></html>");
    await expect(run([], { files: [file], dryRun: true })).rejects.toThrow(
      "not a WordPress export file"
    );
    vi.stubEnv("NOTION_TOKEN", undefined);
    await expect(run([{ id: 1 }])).rejects.toThrow("NOTION_TOKEN is required");
  });
});
