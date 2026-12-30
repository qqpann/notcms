import type { WordPressPost } from "./wxr.js";

/** The object that `redirects()` in next.config accepts. */
export type Redirect = {
  source: string;
  has?: { type: "query"; key: string; value: string }[];
  destination: string;
  permanent: true;
};

export type PathPatterns = { post: string; page: string };

/** Fill `{slug}`, `{id}`, and `{type}`, or return null if a value is missing. */
function fillPattern(
  pattern: string,
  values: Record<string, string | undefined>
): string | null {
  let missing = false;
  const path = pattern.replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!values[name]) missing = true;
    return encodeURIComponent(values[name] ?? "");
  });
  return missing ? null : path;
}

/** Map the old permalink of a published post to its URL on the new site. */
export function createRedirect(
  post: WordPressPost,
  patterns: PathPatterns,
  pageId: string | undefined
): Redirect | null {
  const destination = fillPattern(
    post.type === "page" ? patterns.page : patterns.post,
    { slug: post.slug, id: pageId, type: post.type }
  );
  if (!destination || !URL.canParse(post.link)) return null;

  const link = new URL(post.link);
  const path = link.pathname.replace(/\/+$/, "") || "/";
  // Sites with plain permalinks identify a post only by its query.
  const has = [...link.searchParams].map(([key, value]) => ({
    type: "query" as const,
    key,
    value,
  }));
  if (path === destination) return null;
  // The front page keeps its URL.
  if (path === "/" && has.length === 0) return null;
  return {
    source: path.replace(/[(){}:*+?\\]/g, "\\$&"),
    ...(has.length > 0 ? { has } : {}),
    destination,
    permanent: true,
  };
}
