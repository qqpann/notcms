import type { APIRoute } from "astro";
import { escapeHtml } from "../lib/markdown";
import { getPosts } from "../lib/posts";
import { absoluteUrl } from "../lib/url";
import { site } from "../site";

export const GET: APIRoute = async (context) => {
  const posts = await getPosts();
  const items = posts.map((post) => {
    const url = absoluteUrl(post.path, context.site);
    const date = post.publishedAt
      ? `<pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>`
      : "";
    return `<item><title>${escapeHtml(post.title)}</title><link>${url}</link><guid>${url}</guid><description>${escapeHtml(post.description)}</description>${date}</item>`;
  });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${escapeHtml(site.name)}</title><link>${absoluteUrl("/", context.site)}</link><description>${escapeHtml(site.description)}</description><language>${site.lang}</language>${items.join("")}</channel></rss>`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } }
  );
};
