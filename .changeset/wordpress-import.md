---
"notcms": minor
---

- Add `notcms import wordpress`, which imports the posts, pages and images of a WordPress export file into a new Notion database.
- `--dry-run` reports what needs manual work, and `redirects.json` maps the old URLs to the new site.

```bash
npx notcms import wordpress export.xml --dry-run
npx notcms import wordpress export.xml --parent "https://www.notion.so/..."
```
