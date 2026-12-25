import { nc } from "../notcms/schema";
import { site } from "../site";
import { hasArrived, toStartDate } from "./date";
import { toSlug } from "./url";

type Entry = {
  slug: string;
  path: string;
  title: string;
  content: string;
};
export type SitePage = Entry & {
  description: string | null;
  image: string | null;
  inMenu: boolean;
};
export type Service = Entry & {
  description: string | null;
  image: string | null;
};
export type NewsItem = Entry & {
  category: string | null;
  publishedAt: string | null;
};
export type Content = {
  /** The page with the slug "home". Its title is the headline. */
  home: SitePage | undefined;
  pages: SitePage[];
  services: Service[];
  news: NewsItem[];
};

/** Paths that this template uses for its own lists. */
const RESERVED_SLUGS = new Set(["news", "services", "404"]);

/** A build reads Notion content once and uses it for every page. */
let cached: Promise<Content> | undefined;

export function getContent(): Promise<Content> {
  cached ??= loadContent();
  return cached;
}

async function loadContent(): Promise<Content> {
  const [pages, services, news] = await Promise.all([
    nc.query.pages.list({
      where: { published: true },
      sort: { order: "asc" },
      include: ["content"],
    }),
    nc.query.services.list({
      where: { published: true },
      sort: { order: "asc" },
      include: ["content"],
    }),
    nc.query.news.list({
      where: { published: true },
      sort: { published_at: "desc" },
      include: ["content"],
    }),
  ]);
  // Stop the build instead of publishing a site with missing pages.
  const error = pages[1] ?? services[1] ?? news[1];
  if (error) throw error;

  const sitePages = (pages[0] ?? []).map(
    (page): SitePage => ({
      ...toEntry(page, ""),
      description: page.properties.description,
      image: page.properties.image?.[0] ?? null,
      inMenu: page.properties.show_in_menu === true,
    })
  );
  for (const { slug, title } of sitePages) {
    if (RESERVED_SLUGS.has(slug)) {
      throw new Error(`The page "${title}" cannot use the slug "${slug}".`);
    }
  }

  return {
    home: sitePages.find(({ slug }) => slug === "home"),
    pages: withUniqueSlugs(sitePages.filter(({ slug }) => slug !== "home")),
    services: withUniqueSlugs(
      (services[0] ?? []).map((page) => ({
        ...toEntry(page, "/services"),
        description: page.properties.description,
        image: page.properties.image?.[0] ?? null,
      }))
    ),
    news: withUniqueSlugs(
      (news[0] ?? [])
        .map((page) => ({
          ...toEntry(page, "/news"),
          category: page.properties.category,
          publishedAt: toStartDate(page.properties.published_at),
        }))
        .filter(({ publishedAt }) =>
          publishedAt ? hasArrived(publishedAt, site.timeZone) : true
        )
    ),
  };
}

function toEntry(
  page: {
    id: string;
    title: string;
    content: string;
    properties: { slug: string | null };
  },
  directory: string
): Entry {
  const slug = toSlug(page.properties.slug, page.id);
  return {
    slug,
    path: `${directory}/${encodeURIComponent(slug)}/`,
    title: page.title,
    content: page.content,
  };
}

function withUniqueSlugs<T extends Entry>(entries: T[]): T[] {
  const paths = new Set<string>();
  for (const { path, slug, title } of entries) {
    if (paths.has(path)) {
      throw new Error(`Two pages use the slug "${slug}". Rename "${title}".`);
    }
    paths.add(path);
  }
  return entries;
}
