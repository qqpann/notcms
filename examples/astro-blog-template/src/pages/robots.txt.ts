import type { APIRoute } from "astro";
import { absoluteUrl } from "../lib/url";

export const GET: APIRoute = (context) =>
  new Response(
    `User-agent: *\nAllow: /\n\nSitemap: ${absoluteUrl("/sitemap.xml", context.site)}\n`
  );
