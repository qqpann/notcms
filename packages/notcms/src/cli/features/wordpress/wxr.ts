import { type AnyNode, type Element, isTag, isText } from "domhandler";
import { parseDocument } from "htmlparser2";

export type WordPressAttachment = {
  id: number;
  parentId: number;
  url: string;
  title: string;
  alt: string;
};

export type WordPressPost = {
  id: number;
  type: string;
  status: string;
  title: string;
  /** Decoded slug. Empty for drafts that never had one. */
  slug: string;
  link: string;
  author: string;
  /** ISO 8601, or null for drafts without a publication date. */
  publishedAt: string | null;
  modifiedAt: string | null;
  passwordProtected: boolean;
  content: string;
  excerpt: string;
  categories: string[];
  tags: string[];
  /** Taxonomies other than categories and tags, which are not imported. */
  otherTaxonomies: string[];
  meta: Map<string, string>;
  commentCount: number;
};

export type WordPressExport = {
  siteUrl: string;
  posts: WordPressPost[];
  attachments: Map<number, WordPressAttachment>;
  /** Contents of synced patterns ("reusable blocks") by ID. */
  reusableBlocks: Map<number, string>;
};

function textOf(node: AnyNode): string {
  if (isText(node)) return node.data;
  return "children" in node ? node.children.map(textOf).join("") : "";
}

function childrenNamed(element: Element, name: string): Element[] {
  return element.children.filter(
    (child): child is Element => isTag(child) && child.name === name
  );
}

function value(element: Element, name: string): string {
  const child = childrenNamed(element, name)[0];
  return child ? textOf(child).trim() : "";
}

function gmtToIso(date: string): string | null {
  // Drafts carry the MySQL zero date.
  if (!date || date.startsWith("0000")) return null;
  const time = Date.parse(`${date.replace(" ", "T")}Z`);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function decodeSlug(slug: string): string {
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}

function parseItem(item: Element, authors: Map<string, string>): WordPressPost {
  const terms = childrenNamed(item, "category").map((term) => ({
    domain: term.attribs.domain ?? "",
    name: textOf(term).trim(),
  }));
  const namesIn = (domain: string) =>
    terms
      .filter((term) => term.domain === domain && term.name !== "")
      .map((term) => term.name);
  const meta = new Map(
    childrenNamed(item, "wp:postmeta").map((entry) => [
      value(entry, "wp:meta_key"),
      value(entry, "wp:meta_value"),
    ])
  );
  const login = value(item, "dc:creator");
  const pubDate = Date.parse(value(item, "pubDate"));

  return {
    id: Number(value(item, "wp:post_id")),
    type: value(item, "wp:post_type"),
    status: value(item, "wp:status"),
    title: value(item, "title"),
    slug: decodeSlug(value(item, "wp:post_name")),
    link: value(item, "link"),
    author: authors.get(login) ?? login,
    publishedAt:
      gmtToIso(value(item, "wp:post_date_gmt")) ??
      // Out-of-range years come from the zero date of a draft.
      (pubDate > 0 ? new Date(pubDate).toISOString() : null),
    modifiedAt: gmtToIso(value(item, "wp:post_modified_gmt")),
    passwordProtected: value(item, "wp:post_password") !== "",
    content: value(item, "content:encoded"),
    excerpt: value(item, "excerpt:encoded"),
    categories: namesIn("category"),
    tags: namesIn("post_tag"),
    otherTaxonomies: [
      ...new Set(
        terms
          .map((term) => term.domain)
          .filter((domain) => !["", "category", "post_tag"].includes(domain))
      ),
    ],
    meta,
    commentCount: childrenNamed(item, "wp:comment").length,
  };
}

/**
 * Parse WordPress export files (WXR, from Tools > Export). A large site can be
 * split into several files, so attachments and posts are merged by ID.
 */
export function parseWordPressExport(files: string[]): WordPressExport {
  const posts = new Map<number, WordPressPost>();
  const attachments: WordPressExport["attachments"] = new Map();
  const reusableBlocks: WordPressExport["reusableBlocks"] = new Map();
  let siteUrl = "";

  for (const xml of files) {
    const document = parseDocument(xml, { xmlMode: true });
    const rss = document.children.find(
      (node): node is Element => isTag(node) && node.name === "rss"
    );
    const channel = rss && childrenNamed(rss, "channel")[0];
    if (!channel || !value(channel, "wp:wxr_version")) {
      throw new Error(
        "This is not a WordPress export file. Create one in the WordPress admin under Tools > Export and choose All content."
      );
    }
    siteUrl ||= value(channel, "wp:base_blog_url") || value(channel, "link");
    const authors = new Map(
      childrenNamed(channel, "wp:author").map((author) => [
        value(author, "wp:author_login"),
        value(author, "wp:author_display_name") ||
          value(author, "wp:author_login"),
      ])
    );

    for (const item of childrenNamed(channel, "item")) {
      const post = parseItem(item, authors);
      if (!Number.isInteger(post.id) || post.id <= 0) continue;
      if (post.type === "attachment") {
        const url = value(item, "wp:attachment_url");
        if (url) {
          attachments.set(post.id, {
            id: post.id,
            parentId: Number(value(item, "wp:post_parent")),
            url,
            title: post.title,
            alt: post.meta.get("_wp_attachment_image_alt") ?? "",
          });
        }
      } else if (post.type === "wp_block") {
        reusableBlocks.set(post.id, post.content);
      } else {
        posts.set(post.id, post);
      }
    }
  }
  return { siteUrl, posts: [...posts.values()], attachments, reusableBlocks };
}
