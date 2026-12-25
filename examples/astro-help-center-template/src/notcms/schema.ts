// `npx notcms pull` rewrites this file with your own database IDs.
import type { Schema } from "notcms";
import { Client } from "notcms";

export const schema = {
  articles: {
    id: "demo_articles",
    properties: {
      title: "title",
      slug: "rich_text",
      description: "rich_text",
      category: "select",
      keywords: "rich_text",
      order: "number",
      featured: "checkbox",
      published: "checkbox",
      updated_at: "last_edited_time",
    },
  },
} as const satisfies Schema;

export const nc = new Client({ schema });
