import type { APIRoute } from "astro";
import { getCategories, getPosts } from "../lib/posts";
import { absoluteUrl } from "../lib/url";

export const GET: APIRoute = async (context) => {
  const paths = [
    "/",
    ...(await getPosts()).map(({ path }) => path),
    ...(await getCategories()).map(({ path }) => path),
  ];
  const urls = paths.map(
    (path) => `<url><loc>${absoluteUrl(path, context.site)}</loc></url>`
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } }
  );
};
