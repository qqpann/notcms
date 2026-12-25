/** Adds the `base` from astro.config.mjs to a path on this site. */
export function withBase(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  return import.meta.env.BASE_URL.replace(/\/$/, "") + path;
}

/** The absolute URL that feeds, sitemaps, and social images need. */
export function absoluteUrl(path: string, site: URL | undefined): string {
  return new URL(withBase(path), site ?? "http://localhost:4321").href;
}
