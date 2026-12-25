import type { APIRoute } from "astro";
import { getCategories } from "../lib/articles";
import { absoluteUrl } from "../lib/url";

export const GET: APIRoute = async (context) => {
  const categories = await getCategories();
  const paths = [
    "/",
    ...categories.map(({ path }) => path),
    ...categories.flatMap(({ articles }) => articles.map(({ path }) => path)),
  ];
  const urls = paths.map(
    (path) => `<url><loc>${absoluteUrl(path, context.site)}</loc></url>`
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } }
  );
};
