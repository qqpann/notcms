// `npx notcms pull` rewrites this file with your own database IDs.
import type { Schema } from "notcms";
import { Client } from "notcms";

export const schema = {
  pages: {
    id: "demo_pages",
    properties: {
      title: "title",
      slug: "rich_text",
      description: "rich_text",
      image: "files",
      order: "number",
      show_in_menu: "checkbox",
      published: "checkbox",
    },
  },
  services: {
    id: "demo_services",
    properties: {
      title: "title",
      slug: "rich_text",
      description: "rich_text",
      image: "files",
      order: "number",
      published: "checkbox",
    },
  },
  news: {
    id: "demo_news",
    properties: {
      title: "title",
      slug: "rich_text",
      category: "select",
      published: "checkbox",
      published_at: "date",
    },
  },
} as const satisfies Schema;

export const nc = new Client({ schema });
