import { existsSync } from "node:fs";
import { defineConfig } from "astro/config";
import { freshContent } from "./src/lib/fresh-content.mjs";

// The NotCMS CLI saves credentials in .env.local. Load them before the
// generated client is imported. Values set by the deployment take precedence.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Your public URL. The feed, the sitemap, and social images need it.
// Include the path if the site does not live at the root of its domain.
const siteUrl = new URL(process.env.SITE_URL ?? "https://example.com");

export default defineConfig({
  site: siteUrl.origin,
  base: siteUrl.pathname,
  trailingSlash: "always",
  integrations: [freshContent()],
  image: {
    // Lets Astro resize files uploaded to Notion. See components/Picture.astro.
    domains: ["api.notcms.com"],
  },
});
