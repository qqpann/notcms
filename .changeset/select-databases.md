---
"notcms": minor
---

Choose which databases the generated schema includes:

- `notcms init` asks which databases to include when the workspace has more than one, and saves their IDs as `databases` in `notcms.config.json`. `pull` and `pull --check` then use only those databases.
- Configs without `databases` still include every database in the workspace. Keep every database selected in `init` to stay on this setting.
- `pull` and `pull --check` stop with an error, without changing the schema file, when a selected database is no longer available.
- Running `init` again starts from the current `notcms.config.json` instead of the default schema path.

```json
{
  "schema": "src/notcms/schema.ts",
  "databases": ["nids_0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b"]
}
```
