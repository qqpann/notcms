// `npx notcms pull` rewrites this file with your own database IDs.
import type { Schema } from "notcms";
import { Client } from "notcms";

export const schema = {
  blog: {
    id: "demo_blog",
    properties: {
      title: "title",
      slug: "rich_text",
      description: "rich_text",
      category: "select",
      tags: "multi_select",
      author: "select",
      cover: "files",
      published: "checkbox",
      published_at: "date",
    },
  },
} as const satisfies Schema;

export const nc = new Client({ schema });
