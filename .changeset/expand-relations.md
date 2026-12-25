---
"notcms": minor
---

Return related pages instead of page IDs with `expand`:

```ts
const [posts] = await nc.query.blog.list({ expand: ["writers"] });
posts?.[0]?.properties.writers?.[0]?.properties.name;
```

- `list`, `getFirst`, `get` and `paginate` accept the relation properties to expand. The related pages come back in the same request, in the order of the relation, and are typed with the schema of their own database.
- `notcms pull` now writes `relations` to the generated schema, which tells the SDK the database each relation points to. Run it once after updating: until then `expand` accepts no properties, and `notcms pull --check` reports the schema as stale when a relation points to another database in the workspace.

Without `expand`, relations are still arrays of page IDs.
