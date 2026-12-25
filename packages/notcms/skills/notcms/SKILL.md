---
name: notcms
description: Fetch Notion content with the notcms SDK and keep its generated schema up to date. Use when a project depends on notcms or has a notcms.config.json, or when building a blog, docs, or other pages from Notion databases with NotCMS.
---

# NotCMS

NotCMS copies Notion databases into its own storage and serves them through the
typed `notcms` SDK. People write in Notion; the SDK only reads.

## Before writing code

1. Read `notcms.config.json`. `schema` is the path of the generated schema
   (`src/notcms/schema.ts` by default).
2. Read that schema file. Its keys are the database and property names to use in
   queries. Never guess them, and never edit the file by hand.
3. If there is no schema file, set the project up first.

## Set up a project

`npx notcms init` asks questions and opens a browser, so ask the user to run it.
Without a terminal, use this instead:

1. Install the `notcms` package with the project's package manager.
2. Check that `NOTCMS_SECRET_KEY` and `NOTCMS_WORKSPACE_ID` are set in the
   environment, `.env`, `.env.local`, or `.dev.vars`. If not, ask the user to run
   `npx notcms login`, or to copy both from https://dash.notcms.com. Do not ask
   for the key in the chat, print it, or commit it.
3. Run `npx notcms pull`, and commit the generated schema.

## Update the schema

- Run `npx notcms pull` after databases or properties change in Notion, then
  typecheck the project. It reads what NotCMS has synchronized, so a change made
  just now can take a moment to appear.
- `npx notcms pull --check` exits with code 1 when the schema file is out of
  date. Use it in CI.
- `databases` in `notcms.config.json` lists the IDs of the databases to
  generate. If a database is missing from the schema, check this list.

## Query content

```ts
import { nc } from "./notcms/schema";

const [posts, error] = await nc.query.blog.list({
  where: { published: true },
  sort: { title: "asc" },
});
if (error) throw error;

const [post, postError] = await nc.query.blog.getFirst({
  where: { slug: "hello-world", published: true },
});
if (postError) throw postError;
console.log(posts.length, post?.properties.slug, post?.content);
```

- Queries do not throw. They return `[data, error, response]`; check `error`
  before using the data.
- Pages have `id`, `title`, `properties`, and `content`. `content` is Markdown.
  `list()` omits it unless you pass `include: ["content"]`.
- `getFirst()` returns `null` when nothing matches: respond with a 404. An
  `error` is a failed request: do not turn it into a 404 or an empty list.
- `get(pageId)` takes a Notion page ID, not a slug, and applies no filter.
- Property values can be `null`. A relation is a list of page IDs; fetch those
  pages with `where: { id: { in: ids } }`, at most 100 IDs per request.

## Rules

- **Keep queries on the server.** The secret key reads the whole workspace. Never
  import the generated schema module into browser code, and never put the key in
  a `NEXT_PUBLIC_`, `VITE_`, or `PUBLIC_` variable.
- **Filter unpublished pages yourself.** Queries return every synchronized page,
  drafts included. Apply the site's publication rule to lists, detail pages,
  feeds, and sitemaps alike.
- **Sanitize HTML** rendered from `content`.
- **Refresh the site after content changes.** A static build needs a rebuild, and
  a cached page needs revalidation.
- **Retry only 429 and 503**, after the seconds in the `Retry-After` header. The
  SDK does not retry.

## Documentation

Read the page for the task at hand. https://docs.notcms.com/llms.txt lists all
pages.

- Filters, sorting, relations: https://docs.notcms.com/en/usage/list.md
- Single pages, images, files: https://docs.notcms.com/en/usage/get.md
- Loading environment variables: https://docs.notcms.com/en/usage/initializing-client.md
- Errors and rate limits: https://docs.notcms.com/en/usage/errors-and-rate-limits.md
- Next.js: https://docs.notcms.com/en/examples/nextjs.md
- Astro: https://docs.notcms.com/en/examples/astro.md
- Schema checks in CI: https://docs.notcms.com/en/cli-commands/schema-ci.md
