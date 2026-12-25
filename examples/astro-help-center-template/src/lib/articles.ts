import { nc } from "../notcms/schema";
import { markdownToText } from "./markdown";
import { toSlug } from "./url";

export type Article = {
  slug: string;
  path: string;
  title: string;
  description: string | null;
  category: string;
  keywords: string;
  featured: boolean;
  updatedAt: string | null;
  content: string;
  text: string;
};

export type Category = {
  name: string;
  slug: string;
  path: string;
  /** Picks one of the ticket colors in styles/global.css. */
  color: number;
  articles: Article[];
};

const COLORS = 5;
/** A build reads Notion content once and uses it for every page. */
let cached: Promise<Category[]> | undefined;

/**
 * Categories with their articles. Both follow the `order` property: a category
 * takes the place of its first article, so a new option in Notion's `category`
 * property needs no change here.
 */
export function getCategories(): Promise<Category[]> {
  cached ??= loadCategories();
  return cached;
}

export async function getArticles(): Promise<Article[]> {
  return (await getCategories()).flatMap(({ articles }) => articles);
}

async function loadCategories(): Promise<Category[]> {
  const [pages, error] = await nc.query.articles.list({
    where: { published: true },
    sort: { order: "asc" },
    include: ["content"],
  });
  // Stop the build instead of publishing a help center without its articles.
  if (error) throw error;

  const slugs = new Set<string>();
  const articles = pages.flatMap(({ id, title, properties, content }) => {
    // An article without a category would not be reachable from any list.
    if (!properties.category) {
      throw new Error(`Choose a category for the article "${title}".`);
    }
    const slug = toSlug(properties.slug, id);
    if (slugs.has(slug)) {
      throw new Error(
        `Two articles use the slug "${slug}". Rename "${title}".`
      );
    }
    slugs.add(slug);
    return {
      slug,
      path: `/articles/${encodeURIComponent(slug)}/`,
      title,
      description: properties.description,
      category: properties.category,
      keywords: properties.keywords ?? "",
      featured: properties.featured === true,
      updatedAt: properties.updated_at,
      content,
      text: markdownToText(content),
    };
  });

  return [...Map.groupBy(articles, ({ category }) => category)].map(
    ([name, categoryArticles], index) => {
      const slug = name
        .trim()
        .toLowerCase()
        .replace(/[\s/?#]+/g, "-");
      return {
        name,
        slug,
        path: `/category/${encodeURIComponent(slug)}/`,
        color: (index % COLORS) + 1,
        articles: categoryArticles,
      };
    }
  );
}
