import { Client, type Schema } from "notcms";

// Compile-time fixture for the illustrative blog schema in the core guides.
// The documentation checker never executes this module or its API calls.
export const schema = {
  blog: {
    id: "example-blog",
    properties: {
      title: "title",
      published: "checkbox",
      slug: "rich_text",
      writers: "relation",
    },
    relations: { writers: "example-writers" },
  },
  writers: {
    id: "example-writers",
    properties: {
      name: "title",
      avatar: "files",
    },
  },
} as const satisfies Schema;

export const nc = new Client({ schema });
