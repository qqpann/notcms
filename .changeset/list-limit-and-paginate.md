---
"notcms": minor
---

Limit a list, and read large lists in several requests:

- `list({ limit })` returns at most `limit` pages.
- `list({ batchSize })` returns the same pages as before, but fetches them in requests of at most `batchSize` pages. Use it when the pages and their content are too large for one response.
- `paginate({ limit, cursor })` returns one batch as `{ pages, nextCursor }`, for example for a "load more" button.

```ts
const [latest] = await nc.query.blog.list({
  sort: { publishedAt: "desc" },
  limit: 5,
});

const [posts] = await nc.query.blog.list({
  include: ["content"],
  batchSize: 100,
});

const [batch] = await nc.query.blog.paginate({ limit: 20, cursor });
// batch.pages, batch.nextCursor
```

Without these options, `list()` behaves as before and returns every page in one request.
