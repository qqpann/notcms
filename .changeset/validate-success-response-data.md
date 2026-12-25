---
"notcms": patch
---

`list()`, `getFirst()` and `get()` now return an error tuple (with the `Response`) when a successful API response has no `data` field or `data` has the wrong shape, instead of returning `undefined` as a success or throwing a `TypeError` from `getFirst()`.
