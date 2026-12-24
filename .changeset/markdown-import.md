---
"notcms": minor
---

- Add `notcms import markdown`, which imports a folder of Markdown files into a new Notion database. YAML front matter becomes typed properties, and local images are uploaded.
- `--dry-run` shows the resulting properties and what needs manual work, without a Notion account.

```bash
npx notcms import markdown content/posts --dry-run
npx notcms import markdown content/posts --parent "https://www.notion.so/..."
```
