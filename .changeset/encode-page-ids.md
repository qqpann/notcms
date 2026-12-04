---
"notcms": patch
---

`get()`, `list()` and `getFirst()` now encode the workspace, database and page IDs in the request URL. An ID taken from user input, such as a route parameter, can no longer request a different API path or add query parameters when it contains `/`, `?` or `#`; such an ID is sent as one ID. IDs made of letters, digits and hyphens, such as Notion IDs, are sent unchanged.
