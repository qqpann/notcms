---
"notcms": patch
---

Require Node.js 22.13 or later. The CLI bundles `commander` and `@inquirer/prompts`, which need Node.js 22.12+ and 22.13+, so `engines` now says `>=22.13` instead of `>=22`.
