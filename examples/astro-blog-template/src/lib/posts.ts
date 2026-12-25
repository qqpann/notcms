import { nc } from "../notcms/schema";
import { site } from "../site";
import { hasArrived, toStartDate } from "./date";
import { markdownToText } from "./markdown";
import { toSlug } from "./url";

export type Post = {
  slug: string;
  path: string;
  title: string;
  description: string;
  category: string | null;
  tags: string[];
  author: string | null;
  cover: string | null;
  publishedAt: string | null;
  content: string;
  minutes: number;
};

/** A build reads Notion content once and uses it for every page. */
let cached: Promise<Post[]> | undefined;

/** Published posts, newest first. */
export function getPosts(): Promise<Post[]> {
  cached ??= loadPosts();
  return cached;
}

async function loadPosts(): Promise<Post[]> {
  const [pages, error] = await nc.query.blog.list({
    where: { published: true },
    sort: { published_at: "desc" },
    include: ["content"],
  });
  // Stop the build instead of publishing a site without its posts.
  if (error) throw error;

  const posts = pages
    .map(({ id, title, properties, content }): Post => {
      const slug = toSlug(properties.slug, id);
      const text = markdownToText(content);
      return {
        slug,
        path: `/posts/${encodeURIComponent(slug)}/`,
        title,
        description: properties.description || `${text.slice(0, 110)}…`,
        category: properties.category,
        tags: properties.tags ?? [],
        author: properties.author,
        cover: properties.cover?.[0] ?? null,
        publishedAt: toStartDate(properties.published_at),
        content,
        minutes: readingMinutes(text),
      };
    })
    .filter(({ publishedAt }) =>
      publishedAt ? hasArrived(publishedAt, site.timeZone) : true
    );

  const slugs = new Set<string>();
  for (const { slug, title } of posts) {
    if (slugs.has(slug)) {
      throw new Error(`Two posts use the slug "${slug}". Rename "${title}".`);
    }
    slugs.add(slug);
  }
  return posts;
}

export type Category = { name: string; path: string; posts: Post[] };

/** Categories in order of their newest post. */
export async function getCategories(): Promise<Category[]> {
  const byName = Map.groupBy(await getPosts(), ({ category }) => category);
  return [...byName].flatMap(([name, posts]) =>
    name ? [{ name, path: categoryPath(name), posts }] : []
  );
}

export function categorySlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s/?#]+/g, "-");
}

export function categoryPath(name: string): string {
  return `/category/${encodeURIComponent(categorySlug(name))}/`;
}

/** Counts characters for Japanese and Chinese, and words for the rest. */
function readingMinutes(text: string): number {
  const characters =
    text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)
      ?.length ?? 0;
  const words = text.match(/[\p{Script=Latin}\p{Number}'’]+/gu)?.length ?? 0;
  return Math.max(1, Math.round(characters / 500 + words / 220));
}
