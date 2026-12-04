---
"notcms": patch
---

`notcms pull` now tells Notion property types that NotCMS does not deliver values for (`button`, `place` and `verification`) apart from types this notcms version does not know. Both are still left out of the generated schema, and other databases and properties stay available. Only unknown types suggest updating notcms, because no notcms version delivers values for the first group yet.
